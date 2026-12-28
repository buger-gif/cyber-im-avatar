/**
 * workspace-tool.js — 跨工作区任务会话（spec 0083）。
 *
 * 两个 agent 工具：
 *   - workspace_list：DSH 已登记工作区 + 当前会话所在工作区（只读）。
 *   - workspace_open：让**任意 DSH 会话**在目标工作区新开一个普通 DSH 会话，把自包含
 *     简报发过去；发起会话不打断、不改绑。
 *
 * 边界（AGENTS.md 铁律 8）：插件不判断该不该跨、去哪个项目、本人同不同意；
 * 只做事实（列表）、能力（建会话 + 投递）、审计（不记正文）。「跨工作区须本人同意」
 * 是 SKILL 行为门；插件不再限制调用方身份（spec 0087）。
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { homedir } from "node:os";
import path, { join } from "node:path";

import * as workspaces from "./workspaces.js";
import { watchTask } from "./workspace-report.js";

const LOG = "[im-standin:workspace]";
const MAX_LIST = 50;
const MAX_TASK = 4000;
const RATE_WINDOW_MS = 10 * 60_000;
const RATE_MAX = 5;

let appProvider = null;
const rate = new Map();

function short(value) {
  return String(value?.message || value?.name || value || "").slice(0, 160);
}

function oneLine(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

/** 规范化路径：能 realpath 就 realpath，不能就 resolve（只用于比较，不要求存在）。 */
function canon(raw) {
  const s = String(raw || "");
  if (!s) return "";
  try {
    return fs.realpathSync.native ? fs.realpathSync.native(s) : fs.realpathSync(s);
  } catch {
    return path.resolve(s);
  }
}

function samePath(a, b) {
  const x = canon(a);
  return !!x && x === canon(b);
}

function senderIdOf(agent) {
  return String(agent?.id || agent?.session?.id || "");
}

function cwdOf(agent) {
  return String(agent?.session?.header?.cwd || agent?.session?.cwd || agent?.cwd || "");
}

/** 这通调用来自哪个 IM 值守会话；普通 DSH 会话返回 null（任务消息不写 IM 上下文）。 */
function chatForSession(app, sid) {
  if (!sid) return null;
  const chats = app?.state?.listChats?.() || [];
  return chats.find((c) => String(c.dsh_session || "") === sid) || null;
}

function audit(record) {
  try {
    const dir = join(process.env.IM_STANDIN_DIR || join(homedir(), ".im-standin"), "logs");
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.appendFileSync(join(dir, "workspace.jsonl"),
      JSON.stringify({ at: new Date().toISOString(), ...record }) + "\n", { mode: 0o600 });
  } catch {
    /* 审计失败不影响建会话 */
  }
}

function rateLimited(sid) {
  const now = Date.now();
  for (const [id, hits] of rate) {
    const fresh = (Array.isArray(hits) ? hits : []).filter((t) => now - t < RATE_WINDOW_MS);
    if (fresh.length) rate.set(id, fresh);
    else rate.delete(id);
  }
  const recent = rate.get(sid) || [];
  if (recent.length >= RATE_MAX) {
    rate.set(sid, recent);
    return true;
  }
  recent.push(now);
  rate.set(sid, recent);
  return false;
}

async function registryRows(app) {
  const registry = app?.turns?.registry;
  if (!registry || typeof registry.list !== "function") return null;
  const rows = [];
  for (const ws of registry.list()) {
    let dir = "";
    if (ws?.defaultEnvironmentId && typeof registry.environments?.mainDirectory === "function") {
      try { dir = String(registry.environments.mainDirectory(ws.defaultEnvironmentId) || ""); } catch { dir = ""; }
    }
    if (!dir) continue;
    let exists = false;
    try { exists = fs.statSync(dir).isDirectory(); } catch { exists = false; }
    rows.push({
      id: String(ws.id || ""),
      title: String(ws.title || ""),
      path: dir,
      exists,
      sessions: Array.isArray(ws.sessionIds) ? ws.sessionIds.length : 0,
    });
  }
  return rows;
}

function fileRows() {
  return workspaces.listWorkspaces().map((w) => ({
    id: String(w.id || ""),
    title: String(w.title || ""),
    path: String(w.path || ""),
    exists: w.exists !== false,
    sessions: Number(w.sessions) || 0,
  }));
}

/** 工作区表：宿主 registry 优先，拿不到退回 workspace.json（与面板同口径）。 */
async function collectRows(app) {
  try {
    const live = await registryRows(app);
    if (live) return live;
  } catch (e) {
    console.warn(LOG, "registry list failed:", e && e.message);
  }
  return fileRows();
}

function decorateRows(rows) {
  const def = workspaces.defaultPath();
  const out = rows.map((w) => ({ ...w, is_default: !!def && samePath(w.path, def) }));
  out.sort((a, b) => (Number(!a.is_default) - Number(!b.is_default)) ||
    String(a.title).localeCompare(String(b.title)));
  return { rows: out, defaultPath: def };
}

function ambiguous(rows) {
  return {
    ok: false,
    reason: "ambiguous",
    candidates: rows.slice(0, 5).map((w) => `${oneLine(w.title)} · ${w.path}`),
  };
}

/**
 * 把「标题 / 路径 / id」解析成一条工作区记录。顺序：规范路径 → id → 标题
 * （先区分大小写）→ 标题唯一子串；同层多个命中一律回候选，不猜。
 */
export function resolveWorkspaceRow(rows, query) {
  const q = String(query || "").trim();
  if (!q) return { ok: false, reason: "bad_request" };
  const norm = workspaces.normalize(q);
  if (norm) {
    const hit = rows.find((w) => samePath(w.path, norm));
    if (hit) return { ok: true, workspace: hit };
  }
  // 绝对路径按路径处理，不退回标题 / 子串匹配：目录暂时不在也能对上登记记录
  // （之后由调用方按 exists=false 回 missing），避免和同名工作区撞车。
  if (path.isAbsolute(q)) {
    const raw = path.resolve(q);
    const hit = rows.find((w) => samePath(w.path, raw));
    return hit ? { ok: true, workspace: hit } : { ok: false, reason: "not_registered" };
  }
  const byId = rows.filter((w) => w.id && w.id === q);
  if (byId.length === 1) return { ok: true, workspace: byId[0] };
  if (byId.length > 1) return ambiguous(byId);
  const exact = rows.filter((w) => oneLine(w.title) === q);
  if (exact.length === 1) return { ok: true, workspace: exact[0] };
  if (exact.length > 1) return ambiguous(exact);
  const lower = q.toLowerCase();
  const insensitive = rows.filter((w) => oneLine(w.title).toLowerCase() === lower);
  if (insensitive.length === 1) return { ok: true, workspace: insensitive[0] };
  if (insensitive.length > 1) return ambiguous(insensitive);
  if (q.length < 2) return { ok: false, reason: "not_registered" };
  const sub = rows.filter((w) => oneLine(w.title).toLowerCase().includes(lower) ||
    String(w.path || "").toLowerCase().includes(lower));
  if (sub.length === 1) return { ok: true, workspace: sub[0] };
  if (sub.length > 1) return ambiguous(sub);
  return { ok: false, reason: "not_registered" };
}

function buildTaskMessage({ senderId, chat, workspace, task }) {
  const lines = [chat
    ? `【跨工作区任务】来自 IM 值守会话 ${senderId}（由该会话按本人指令或确认流程发起）`
    : `【跨工作区任务】来自 DSH 会话 ${senderId}（由该会话发起）`];
  if (chat) {
    const name = oneLine(chat.name) || String(chat.chat_id || "");
    lines.push(`值守会话：${chat.platform} · ${name}（${chat.chat_id}）`);
  }
  lines.push(`工作区：${workspace.title}（${workspace.path}）`);
  lines.push(`只改这个工作区。要动别的目录、对外发布或需要凭据，` +
    `停下，用 session_send 回报 ${senderId}。`);
  lines.push("");
  lines.push(task);
  lines.push("");
  lines.push(`完成后用 session_send 把结论发回 ${senderId}：改了什么、怎么验证的、还没做什么、` +
    `要不要本人拍板。` + (chat ? "不要直接给 IM 里的人发消息。" : ""));
  return lines.join("\n");
}

/** workspace_list 的执行体。 */
export async function listWorkspacesForTool(app, agent) {
  if (!app) return { ok: false, reason: "host_unavailable" };
  const rows = await collectRows(app);
  const { rows: decorated, defaultPath } = decorateRows(rows);
  const cwd = cwdOf(agent);
  const current = { cwd, id: "", title: "", registered: false };
  if (cwd) {
    const hit = decorated.find((w) => samePath(w.path, cwd));
    if (hit) {
      current.id = hit.id;
      current.title = hit.title;
      current.registered = true;
    }
  }
  return {
    ok: true,
    current,
    default_path: defaultPath,
    workspaces: decorated.slice(0, MAX_LIST),
    truncated: decorated.length > MAX_LIST,
  };
}

/** workspace_open 的执行体：校验 → 解析 → 建会话 → 投递 → 审计。永不抛错。 */
export async function openWorkspaceTask(app, args, agent) {
  const sid = senderIdOf(agent);
  const query = String(args?.workspace ?? "").trim();
  const task = String(args?.task ?? "").trim();
  const base = { sender_session_id: sid, workspace_query: query, chars: task.length };
  const fail = (reason, extra = {}) => {
    audit({ ...base, ...extra, ok: false, reason });
    return { ok: false, reason, ...extra };
  };

  if (!app) return { ok: false, reason: "host_unavailable" };
  if (!sid) return fail("no_sender");
  // 任何 DSH 会话都能调（spec 0087）；只有 IM 值守会话才有 chat 上下文，普通会话为 null。
  const chat = chatForSession(app, sid);
  if (!query || !task) return fail("bad_request");
  if (task.length > MAX_TASK) return fail("too_long");
  if (rateLimited(sid)) return fail("rate_limited");

  const rows = await collectRows(app);
  const hit = resolveWorkspaceRow(rows, query);
  if (!hit.ok) {
    return fail(hit.reason, hit.candidates ? { candidates: hit.candidates } : {});
  }
  const ws = hit.workspace;
  if (!ws.exists) return fail("missing", { workspace_id: ws.id, workspace_path: ws.path });

  const sc = app?.turns?.sessionController;
  if (!sc || typeof sc.create !== "function") return fail("host_unavailable");

  let entity = null;
  const registry = app?.turns?.registry;
  const liveRegistry = !!(registry && typeof registry.resolveByPath === "function");
  if (liveRegistry) {
    try { entity = await registry.resolveByPath(ws.path); } catch { entity = null; }
    // 登记表里查不到就不建：用 cwd 硬建会得到一个侧边栏看不见的会话。
    if (!entity?.id) return fail("not_registered", { workspace_path: ws.path });
  }
  let created;
  try {
    created = entity?.id
      ? await sc.create({ workspaceId: entity.id })
      : await sc.create({ cwd: ws.path });
  } catch (e) {
    return fail("create_failed", { detail: short(e) });
  }
  const newSid = String(created?.sessionId || created?.agent?.id ||
    created?.agent?.session?.id || "");
  let newAgent = created?.agent || null;
  if (!newAgent && newSid && typeof sc.resolveAgent === "function") {
    try {
      const found = await sc.resolveAgent(newSid);
      if (found && !found.error) newAgent = found.agent || null;
    } catch { newAgent = null; }
  }
  if (!newSid || !newAgent) return fail("create_failed", { target_session_id: newSid });
  if (entity && typeof entity.attachSession === "function") {
    try { await entity.attachSession(newSid); } catch { /* cwd mismatch or already gone */ }
  }

  const cross = !!cwdOf(agent) && !samePath(cwdOf(agent), ws.path);
  const message = {
    id: randomUUID(),
    role: "user",
    content: [{
      type: "text",
      text: buildTaskMessage({ senderId: sid, chat, workspace: ws, task }),
    }],
    source: { kind: "agent-message", form: "relay", senderSessionId: sid },
  };
  const delivery = newAgent.status === "running" ? "steer" : "wake";
  try {
    newAgent.steer(message);
  } catch (e) {
    return fail("deliver_failed", {
      target_session_id: newSid, workspace_id: ws.id, workspace_path: ws.path,
      cross_workspace: cross, detail: short(e),
    });
  }
  // 登记「待回报」：任务会话一轮结束还没 session_send 回来时，插件补一条提醒（spec 0085）。
  watchTask({
    taskSessionId: newSid,
    agentId: newAgent.id,
    dutySessionId: sid,
    workspace: { id: ws.id, title: ws.title, path: ws.path },
  });
  audit({
    ...base, target_session_id: newSid, workspace_id: ws.id, workspace_path: ws.path,
    cross_workspace: cross, delivery, ok: true, reason: "",
  });
  return {
    ok: true,
    session_id: newSid,
    workspace: { id: ws.id, title: ws.title, path: ws.path },
    cross_workspace: cross,
    delivery,
    chars: task.length,
  };
}

// ---- 工具定义 -------------------------------------------------------------

export const WORKSPACE_LIST_TOOL = {
  name: "workspace_list",
  description:
    "列出本机 DSH 已登记的工作区（标题 / 绝对路径 / 是否默认 / 会话数），并给出当前会话" +
    "所在的工作区。跨工作区改代码前用它确认真实路径，不按印象猜。只读；任何会话都能调。",
  parameters: {
    type: "object",
    properties: {},
  },
  output: {
    schema: {
      type: "object",
      properties: {
        ok: { type: "boolean" },
        reason: { type: "string" },
        detail: { type: "string" },
        current: {
          type: "object",
          properties: {
            cwd: { type: "string" },
            id: { type: "string" },
            title: { type: "string" },
            registered: { type: "boolean" },
          },
        },
        default_path: { type: "string" },
        workspaces: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              path: { type: "string" },
              is_default: { type: "boolean" },
              exists: { type: "boolean" },
              sessions: { type: "number" },
            },
          },
        },
        truncated: { type: "boolean" },
      },
      required: ["ok"],
    },
    // DSH 的 ToolOutputDefinition.render 必须返回 ContentBlock[]（不是字符串）。
    render(_args, value) {
      if (!value || !value.ok) {
        return [{ type: "text", text: "没查到工作区：" + ((value && (value.detail || value.reason)) || "未知原因") }];
      }
      const cur = value.current || {};
      const lines = [
        cur.registered
          ? `当前会话工作区：${cur.title}（${cur.cwd}）`
          : `当前会话工作区：${cur.cwd || "未知"}（未登记）`,
        `默认工作区：${value.default_path || "跟随 DSH"}`,
      ];
      const rows = value.workspaces || [];
      if (!rows.length) lines.push("没有已登记的工作区。");
      for (const w of rows) {
        lines.push(`- ${w.title} · ${w.path}` + (w.is_default ? " · 默认" : "") +
          (w.exists ? "" : " · 目录不存在") + (w.sessions ? ` · ${w.sessions} 个会话` : ""));
      }
      if (value.truncated) lines.push(`（只列前 ${rows.length} 个）`);
      return [{ type: "text", text: lines.join("\n") }];
    },
  },
  async execute(_args, exec) {
    try {
      const app = appProvider ? await appProvider() : null;
      return await listWorkspacesForTool(app, exec?.agent);
    } catch (e) {
      console.warn(LOG, "workspace_list failed:", e && e.message);
      return { ok: false, reason: "unavailable", detail: short(e) };
    }
  },
};

export const WORKSPACE_OPEN_TOOL = {
  name: "workspace_open",
  description:
    "在指定 DSH 工作区新开一个任务会话，并把自包含的任务简报发给它（它空闲时会直接起一轮）。" +
    "本人当轮明确点名「去这个工作区、做什么」时可直接调用；自己判断要跨区、本人没点名时，先按" +
    "skill 的跨区确认流程问本人。任何 DSH 会话都能调；目标必须是已登记的工作区，名称有歧义就" +
    "返回候选、不猜。任务会话默认只改目标工作区，要动别的目录就回报发起会话。",
  parameters: {
    type: "object",
    properties: {
      workspace: {
        type: "string",
        description: "工作区标题、绝对路径或 id（workspace_list 返回）",
      },
      task: {
        type: "string",
        minLength: 1,
        maxLength: MAX_TASK,
        description: "自包含任务简报：背景、要改什么、验收标准、不要做什么",
      },
    },
    required: ["workspace", "task"],
  },
  output: {
    schema: {
      type: "object",
      properties: {
        ok: { type: "boolean" },
        reason: { type: "string" },
        detail: { type: "string" },
        candidates: { type: "array", items: { type: "string" } },
        session_id: { type: "string" },
        workspace: {
          type: "object",
          properties: {
            id: { type: "string" },
            title: { type: "string" },
            path: { type: "string" },
          },
        },
        cross_workspace: { type: "boolean" },
        delivery: { type: "string" },
        chars: { type: "number" },
      },
      required: ["ok"],
    },
    // DSH 的 ToolOutputDefinition.render 必须返回 ContentBlock[]（不是字符串）。
    render(_args, value) {
      if (!value || !value.ok) {
        const reason = value && value.reason;
        let text;
        if (reason === "ambiguous") {
          text = "没开：找到多个工作区，用完整标题或绝对路径再试。\n" +
            ((value.candidates || []).join("\n") || "（候选为空）");
        } else if (reason === "not_registered") {
          text = "没开：本机没有登记这个工作区；先在 DSH 里打开或添加这个目录。";
        } else if (reason === "missing") {
          text = "没开：工作区目录当前不存在。";
        } else if (reason === "too_long") {
          text = "没开：任务简报超过 4000 字，拆短一点。";
        } else if (reason === "rate_limited") {
          text = "没开：10 分钟内开得太频繁，过一会再试。";
        } else {
          text = "没开：" + ((value && (value.detail || reason)) || "未知原因");
        }
        return [{ type: "text", text }];
      }
      return [{
        type: "text",
        text: `已开任务会话 ${value.session_id}：${value.workspace.title}（${value.workspace.path}）；` +
          `${value.chars} 字简报，${value.delivery === "wake" ? "已起一轮" : "已插到下一步前"}。`,
      }];
    },
  },
  async execute(args, exec) {
    try {
      const app = appProvider ? await appProvider() : null;
      return await openWorkspaceTask(app, args, exec?.agent);
    } catch (e) {
      console.warn(LOG, "workspace_open failed:", e && e.message);
      return { ok: false, reason: "unavailable", detail: short(e) };
    }
  },
};

/** 在 tools 服务可用时注册两个工具；返回注销函数，交给 ctx.effect。 */
export function registerWorkspaceTools(tools, provider) {
  const mine = typeof provider === "function" ? provider : null;
  appProvider = mine;
  const disposers = [];
  try {
    disposers.push(tools.register(WORKSPACE_LIST_TOOL));
    disposers.push(tools.register(WORKSPACE_OPEN_TOOL));
  } catch (e) {
    for (const dispose of disposers) {
      try { dispose?.(); } catch { /* noop */ }
    }
    throw e;
  }
  return () => {
    // 热重载时旧 effect 可能晚于新注册被销毁：只清自己设的 provider。
    if (appProvider === mine) appProvider = null;
    for (const dispose of disposers.reverse()) {
      try { dispose?.(); } catch { /* noop */ }
    }
  };
}
