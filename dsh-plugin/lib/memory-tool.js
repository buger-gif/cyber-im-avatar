/**
 * memory-tool.js — `im_memory`：绑定会话内、无路径参数的记忆读写（spec 0095）。
 *
 * 资源路径只由 exec.agent 的 session 绑定和 Profiles 方法推导；调用者只给资源类别、
 * 已见人物 ID、完整正文与精确版本。写前同步重读、比较哈希、校验权限与上限后原子替换，
 * 不打开文件系统沙箱，也不发任何 IM 消息。
 */
import fs from "node:fs";
import path from "node:path";

import {
  boundChatsForSession, latestContextSections, noteMemoryWritten, peekLedger,
  memorySectionHash, resourceKey, sessionIdOfAgent, sha256Hex,
} from "./memory-context.js";
import { chatKey } from "./state.js";
import { MAX_PROFILE, personRefs, rightsSection } from "./profiles.js";

export const MEMORY_TOOL_NAME = "im_memory";

function fail(code, extra = {}) {
  return { ok: false, code, ...extra };
}

function readCurrent(file) {
  try {
    const buf = fs.readFileSync(file);
    const text = buf.toString("utf8");
    return {
      exists: true, text, bytes: buf.length,
      version: `sha256:${sha256Hex(text)}`,
    };
  } catch (e) {
    if (e?.code === "ENOENT") return { exists: false, text: "", bytes: 0, version: "absent" };
    throw e;
  }
}

function selfIdOf(app, platform) {
  return String(app?.poller?.identity?.[platform]?.self_id
    || app?.im?.identity?.[platform]?.self_id || "");
}

function allowedPeople({ state, agent, chat, platform, selfId, sid }) {
  const out = new Set();
  for (const p of personRefs(chat?.recent, { selfId, cap: 50 })) if (p.id) out.add(p.id);
  const chartKey = chatKey(platform, chat.chat_id);
  const ledger = peekLedger(state, sid, chartKey);
  for (const id of (Array.isArray(ledger?.people) ? ledger.people : [])) out.add(String(id));
  // 已提交并留在上下文的快照，只认来源匹配的 section；不解析聊天全文。
  const actual = latestContextSections(agent?.session);
  if (actual) {
    const prefix = `person:${platform}:`;
    for (const key of Object.keys(actual)) {
      if (key.startsWith(prefix) && key.length > prefix.length) out.add(key.slice(prefix.length));
    }
  }
  return out;
}

function targetOf(args, ctx) {
  const { state, profiles, agent, app } = ctx;
  const sid = sessionIdOfAgent(agent);
  if (!sid) return { error: fail("not_bound") };
  const bound = boundChatsForSession(state, sid);
  if (!bound.length) return { error: fail("not_bound") };
  if (bound.length !== 1) return { error: fail("not_bound") };
  const { key: chatK, chat } = bound[0];
  const platform = String(chat.platform || "");
  const selfId = selfIdOf(app, platform);
  const memory = profiles.memoryFor(platform, chat, selfId);
  if (!memory?.path) return { error: fail("not_available") };
  if (args?.target === "book") {
    if (memory.single) return { error: fail("not_available") };
    return { chatK, chat, platform, memory, selfId, sid, target: "book", id: String(chat.chat_id), path: memory.path };
  }
  if (args?.target !== "person") return { error: fail("bad_target") };
  const id = typeof args?.person_id === "string" ? args.person_id : "";
  if (!id || id !== id.trim()) return { error: fail("bad_target") };
  if (chat.kind === "p2p") {
    if (!memory.single || id !== memory.person_id) return { error: fail("not_authorized") };
  } else if (chat.kind === "group") {
    if (!allowedPeople({ state, agent, chat, platform, selfId, sid }).has(id)) {
      return { error: fail("not_authorized") };
    }
  } else {
    return { error: fail("not_available") };
  }
  const path = profiles.personPathFor(platform, id);
  if (!path) return { error: fail("bad_target") };
  return { chatK, chat, platform, memory, selfId, sid, target: "person", id, path };
}

function withTarget(ctx, action, args) {
  const scope = targetOf(args, ctx);
  if (scope.error) return scope.error;
  let current;
  try {
    current = readCurrent(scope.path);
  } catch (e) {
    return fail("read_failed", { detail: String(e?.code || e?.name || "read failed") });
  }
  const common = {
    target: scope.target, ...(scope.target === "person" ? { person_id: scope.id } : {}),
    max_bytes: MAX_PROFILE,
  };
  if (action === "read") {
    return {
      ok: true, action: "read", ...common,
      version: current.version, exists: current.exists, bytes: current.bytes, text: current.text,
    };
  }
  const text = args?.text;
  if (typeof text !== "string" || text.length === 0) return fail("empty_text", common);
  if (typeof args?.base_version !== "string" || !args.base_version) {
    return fail("bad_base_version", common);
  }
  const inputBytes = Buffer.byteLength(text, "utf8");
  if (inputBytes > MAX_PROFILE) {
    return fail("too_large", { ...common, bytes: inputBytes, max_bytes: MAX_PROFILE });
  }
  const normalized = text.endsWith("\n") ? text : `${text}\n`;
  const bytes = Buffer.byteLength(normalized, "utf8");
  const wantedHash = sha256Hex(normalized);
  const wantedVersion = `sha256:${wantedHash}`;
  if (current.version !== args.base_version) {
    if (current.exists && wantedVersion === current.version) {
      // 响应丢了以后同内容重试：已经落盘，无需再写，也不能被误报成冲突。
      return {
        ok: true, action: "write", ...common, version: current.version,
        bytes: current.bytes, unchanged: true, created: false,
      };
    }
    return fail("version_conflict", {
      ...common, current_version: current.version, current_exists: current.exists,
    });
  }
  if (scope.target === "book") {
    const before = rightsSection(current.text);
    const after = rightsSection(normalized);
    const changed = current.exists
      ? (before.found !== after.found || before.body !== after.body)
      : after.defined;
    if (changed) return fail("rights_protected", common);
  }
  const root = path.resolve(String(ctx.profiles.dir || ""));
  if (!scope.path.startsWith(root + path.sep)) {
    return fail("not_available", common);
  }
  try {
    ctx.profiles.writeRaw(scope.path, normalized);
  } catch (e) {
    return fail("write_failed", { ...common, detail: String(e?.code || e?.name || "write failed") });
  }
  // 本会话写成的哈希记入抑制表，下一次唤醒不把刚写的全文原样回注。
  noteMemoryWritten({
    state: ctx.state, sessionId: scope.sid, chatKey: scope.chatK,
    key: resourceKey(scope.target, scope.platform, scope.id),
    hash: memorySectionHash(scope.target, normalized, scope.id),
  });
  try { ctx.state.save?.(); } catch { /* 保存失败不把已落盘的写说成失败 */ }
  return {
    ok: true, action: "write", ...common, version: wantedVersion, bytes,
    unchanged: false, created: !current.exists,
  };
}

export const MEMORY_TOOL = {
  name: MEMORY_TOOL_NAME,
  description: "在当前已绑定值守的 IM 会话里读取或整份写回人物档案/群工作本。" +
    "没有路径参数：只能访问调用会话自身绑定的资源，人物档案还要是对方或本会话出现过的人。" +
    "写前先 read 取得 version；write 必须给完整全文和 base_version，冲突时重新 read。" +
    "不改发言权小节（那只能在面板改）；本工具只改持久记忆，不发消息。",
  parameters: {
    type: "object",
    additionalProperties: false,
    properties: {
      action: { type: "string", enum: ["read", "write"], description: "read=取当前全文与版本；write=按版本整份写回" },
      target: { type: "string", enum: ["book", "person"], description: "book=本群工作本（单聊无可靠人物 ID 时的兜底工作本）；person=人物档案" },
      person_id: { type: "string", description: "target=person 时必填；必须是本会话里真实出现或已注入的稳定 ID" },
      text: { type: "string", description: "action=write 时必填；完整替换正文，非空，≤12 KiB；缺末尾换行会补一个" },
      base_version: { type: "string", description: "action=write 时必填；来自 read 的 version，或不存在时的 absent" },
    },
    required: ["action", "target"],
  },
  output: {
    schema: {
      type: "object",
      properties: {
        ok: { type: "boolean" },
        action: { type: "string" },
        target: { type: "string" },
        person_id: { type: "string" },
        code: { type: "string" },
        version: { type: "string" },
        current_version: { type: "string" },
        current_exists: { type: "boolean" },
        exists: { type: "boolean" },
        text: { type: "string" },
        bytes: { type: "number" },
        max_bytes: { type: "number" },
        unchanged: { type: "boolean" },
        created: { type: "boolean" },
        detail: { type: "string" },
      },
      required: ["ok"],
    },
    render(_args, value) {
      if (!value || !value.ok) {
        const code = value?.code || "";
        const messages = {
          not_bound: "未执行：当前会话没有绑定值守，不能读写记忆。",
          ambiguous_binding: "未执行：当前会话绑定了多个值守会话，不能判断该读哪一份。",
          not_available: "未执行：当前会话没有这类记忆。",
          not_authorized: "未执行：只能维护本会话绑定的人，这个 ID 不在范围内。",
          bad_target: "未执行：缺少或不合法的资源标识。",
          empty_text: "未写入：正文不能为空。",
          bad_base_version: "未写入：write 必须带 base_version；先 read。",
          too_large: "未写入：超过单份 12 KiB 上限，请整理后再整份写。",
          version_conflict: "未写入：文件已被更新。先 read 重新取全文与 version，再合并写回。",
          rights_protected: "未写入：不能改发言权小节；要改请在面板的发言权入口操作。",
          read_failed: "读取失败，未改动任何文件。",
          write_failed: "写入失败，未改动受限记忆；稍后重试。",
        };
        return [{ type: "text", text: messages[code] || "未执行：记忆工具调用失败。" }];
      }
      if (value.action === "read") {
        const label = value.target === "book" ? "会话工作本" : `人物档案（${value.person_id}）`;
        return [{ type: "text", text:
          value.exists
            ? `${label}完整原文（version: ${value.version}，${value.bytes} 字节）：\n${value.text}`
            : `${label}还不存在（version: absent）。需要时用 write 并带 base_version: "absent" 创建。`,
        }];
      }
      const label = value.target === "book" ? "会话工作本" : `人物档案（${value.person_id}）`;
      return [{ type: "text", text: value.unchanged
        ? `${label}已是这份内容，未重复写（version: ${value.version}）。`
        : `${label}已完整写回${value.created ? "（新建）" : ""}（${value.bytes} 字节，version: ${value.version}）。` +
          "只保存为持久记忆，没有发送 IM 消息。" }];
    },
  },
  async execute(args, exec) {
    try {
    const app = await appProvider?.();
    return runMemoryTool(args, exec, app);
  } catch (e) {
    return fail("unavailable", { detail: String(e?.code || e?.name || "unavailable") });
    }
  },
};

let appProvider = null;

/** 直接执行入口（测试与宿主共用）；app 显式传入，不依赖注册时的惰性 provider。 */
export function runMemoryTool(args, exec, app) {
  if (args?.action !== "read" && args?.action !== "write") return fail("bad_action");
  if (!app?.state || !app?.profiles) return fail("not_bound");
  const scope = { state: app.state, profiles: app.profiles, agent: exec?.agent, app };
  const action = args.action;
  try {
    return withTarget(scope, action, args);
  } catch (e) {
    return fail("unavailable", { detail: String(e?.code || e?.name || "unavailable") });
  }
}

/** 注册在 tools 服务可用时调用；provider 与其它工具一样惰性 boot，入口不拉运行时。 */
export function registerMemoryTool(tools, provider) {
  appProvider = typeof provider === "function" ? provider : null;
  let dispose = null;
  try {
    dispose = tools.register(MEMORY_TOOL);
  } catch (e) {
    appProvider = null;
    try { dispose?.(); } catch { /* noop */ }
    throw e;
  }
  return () => {
    try { dispose?.(); } catch { /* noop */ }
    if (appProvider === provider) appProvider = null;
  };
}
