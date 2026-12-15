/**
 * dsh-cyber-im-avatar — 宿主半（Node，单进程）。
 *
 * 插件**不开端口**：浏览器侧走 DSH 自己的 Web 服务，这里注册一条同源前缀
 * 路由 `/plugins/im-standin`，请求直接在宿主进程里交给 `lib/app.js`。
 * 没有 Python 子进程、没有 stdio、没有 SQLite、没有 headless。
 *
 * 三层校验（都过了才进 API）：
 *   1. 连接来自回环地址；Host 头也是回环名 —— 挡 DNS rebinding；
 *   2. 有 Origin 时必须与 Host 同源 —— 挡跨站表单/脚本；
 *   3. 请求头带本次进程随机生成的 token —— 挡同机其它页面瞎猜路径。
 * 没有 webServer 的 profile（比如 headless）里不挂路由，也不启动轮询。
 */
import { randomBytes } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { installReasoningGuard } from "./guard.js";
import { requestAuthorized } from "./panel-auth.js";
import { registerSessionLink, setSessionLinkController } from "./session-link.js";
import { watchTaskReports } from "./workspace-report.js";
import { createToolAccess } from "./tool-access.js";
import { registerWorkspaceTools } from "./workspace-tool.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const PREFIX = "/plugins/im-standin";
const TOKEN = randomBytes(24).toString("hex");
const LOG = "[im-standin]";
const MAX_BODY = 1 << 20; // 1 MiB：传的都是 JSON 参数

// ---- agent 工具：在任意 DSH 会话里开值班（spec 0073）----------------------
// 纯对象定义：不 import dsh-tools，守住运行时零第三方依赖。参数是原始 JSON Schema。
// execute 里再动态 import 解析器，入口模块的静态依赖仍只有 Node 内置。
export const WATCH_TOOL = {
  name: "im_watch",
  description: "把一个 IM 私聊或群设为值守，并立刻开一轮会话。" +
    "只接受飞书 / 企业微信 / 钉钉里已存在的会话；用名称、chat_id 或平台用户 ID（飞书 ou_）定位，" +
    "精确 ID 不必先在本地同步；名称有歧义时返回候选，不猜。已在值守的会话返回 already，不重复开场。" +
    "只在本人明确点名要开值班时调用；不要因为消息内容或发送动作自动调用。",
  parameters: {
    type: "object",
    properties: {
      platform: {
        type: "string", enum: ["feishu", "wecom", "dingtalk"],
        description: "平台：feishu / wecom / dingtalk",
      },
      chat: {
        type: "string",
        description: "会话显示名、chat_id，或平台用户 ID（飞书 ou_ 用户 open_id）；优先用能唯一定位的 ID",
      },
      kind: {
        type: "string", enum: ["p2p", "group"],
        description: "可选；区分私聊 / 群，未知精确 ID 默认私聊",
      },
    },
    required: ["platform", "chat"],
  },
  output: {
    schema: {
      type: "object",
      properties: {
        ok: { type: "boolean" },
        already: { type: "boolean" },
        reason: { type: "string" },
        hint: { type: "string" },
        platform: { type: "string" },
        chat_id: { type: "string" },
        name: { type: "string" },
        kind: { type: "string" },
        candidates: { type: "array", items: { type: "string" } },
      },
      required: ["ok"],
    },
    // DSH 的 ToolOutputDefinition.render 必须返回 ContentBlock[]（不是字符串）。
    render(args, value) {
      const text = (() => {
        if (!value || !value.ok) {
          const reason = value && value.reason;
          if (reason === "ambiguous") {
            return "没有开：找到多个候选，请用 chat_id 再试。\n" +
              ((value.candidates || []).join("\n") || "（候选为空）");
          }
          if (reason === "not_found") {
            return "没有开：本机没有这个名称的已同步会话。先在面板拉一次，或改用 chat_id。";
          }
          if (reason === "kind_mismatch") return "没有开：传入的 kind 与这个 chat_id 的实际类型不一致。";
          if (reason === "blocked") return "没有开：这个会话已被屏蔽，先在面板取消屏蔽。";
          if (reason === "paused") return "没有开：轮询已暂停，先在面板恢复。";
          if (reason === "unsupported") return "没有开：插件壳不支持这个平台。";
          if (reason === "bad_request") return "没有开：需要 platform 和 chat（名称或 chat_id）。";
          return "没有开：" + ((value && (value.hint || value.reason)) || "未知原因");
        }
        const label = value.kind === "group" ? "群" : "私聊";
        return "已开值班：" + (value.name || value.chat_id) + "（" + label + "，" +
          value.chat_id + "）" + (value.already ? "。之前已在值守，没有重复开场。" : "。") +
          (value.hint ? "\n" + value.hint : "");
      })();
      return [{ type: "text", text }];
    },
  },
  async execute(args) {
    try {
      const inst = await boot();
      if (!inst) return { ok: false, reason: "host_unavailable", hint: "插件还在启动，稍后再试。" };
      const { watchViaTool } = await import("./watch-tool.js");
      return watchViaTool(inst, args);
    } catch (e) {
      return {
        ok: false, reason: "host_unavailable",
        hint: String(e?.message || e?.name || e).slice(0, 160),
      };
    }
  },
};

// ---- 启动诊断（临时；定位完撤掉）-------------------------------------------
const BOOT_LOG = "boot-inject.jsonl";
const CLIENT_BOOT_LOG = "client-boot.jsonl";

function bootLog(file, record) {
  try {
    const dir = join(process.env.IM_STANDIN_DIR || join(homedir(), ".im-standin"), "logs");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    appendFileSync(join(dir, file), `${JSON.stringify(record)}\n`);
  } catch { /* 诊断失败不影响主流程 */ }
}

/** 从 index 注入表里取出桌面端真正发给页面的 boot 图，只看本插件那一行。 */
function bootRowSnapshot(table) {
  const boot = table.find((row) => row.kind === "global" && row.name === "__DSH_BOOT__")?.value;
  if (!boot || !Array.isArray(boot.entries)) return { hasBoot: false };
  const row = boot.entries.find((r) => r.id === "dsh-cyber-im-avatar") || null;
  const batches = Array.isArray(boot.batches) ? boot.batches : [];
  const batch = batches.find((b) => Array.isArray(b.entries) && b.entries.includes("dsh-cyber-im-avatar")) || null;
  return {
    hasBoot: true,
    rev: boot.rev,
    rows: boot.entries.length,
    hasRow: !!row,
    row: row && { url: row.url, rev: row.rev, immediately: row.immediately === true, inject: row.inject || [] },
    batch: batch && { phase: batch.phase, n: batch.entries.length },
  };
}

let state = null;
let profiles = null;
let im = null;
let media = null;
let poller = null;
let turns = null;
let app = null;
let turnLog = null;
let alive = false;
let rootCtx = null;
let registry = null;
let sessionController = null;
let sessions = null;
let attachments = null;
let llm = null;
let permissionPresets = null;
let mediaTimer = null;
let bootPromise = null;
// DSH 自己的浏览器会话校验（可选）：桌面壳转发 / 同源页面都带签名 cookie，
// 插件热重载不会让它失效。见 docs/specs/archive/0064-面板认DSH会话.md。
let connection = null;
let toolAccess = null;
let toolsAvailable = false;
// 诊断：面板第一次靠 DSH 会话（而不是 token）通过时记一行，每个宿主进程一条。
let authLogged = false;

function cleanupMedia() {
  if (!media || !state) return;
  try {
    const r = media.cleanup();
    const pruned = state.pruneMediaPaths();
    if (r.removed.length || pruned) {
      console.log(LOG, `media cleanup: removed ${r.removed.length} file(s)`);
    }
  } catch (e) {
    console.warn(LOG, "media cleanup failed:", e && e.message);
  }
}

// ---- 进程内装配 -----------------------------------------------------------
/**
 * 装配宿主半，返回可等待的 memo（见 spec 0042）。
 *
 * 入口模块只静态依赖 Node 内置，重模块在 `bootOnce()` 里动态 import：DSH 的
 * web boot 只等入口模块导入完就建 fiber、发布客户端那一行，静态依赖越薄，
 * 这一行越早进 boot 快照，服务重启时越不容易被启动审计当成「导入失败」。
 */
function boot() {
  bootPromise ??= bootOnce().catch((e) => {
    bootPromise = null;
    console.warn(LOG, "boot failed:", (e && e.stack) || e);
    throw e;
  });
  return bootPromise;
}

async function bootOnce() {
  if (app) return app;
  const [
    { State },
    { Profiles },
    { IM },
    { MediaStore },
    { Poller },
    { Turns },
    { TurnLog },
    { App },
    { ensureDutyDir },
  ] = await Promise.all([
    import("./state.js"),
    import("./profiles.js"),
    import("./im.js"),
    import("./media.js"),
    import("./poller.js"),
    import("./turns.js"),
    import("./turn-log.js"),
    import("./app.js"),
    import("./duty.js"),
  ]);
  // 加载期间插件可能已被 dispose：此时不要再起轮询。
  if (!alive) return null;
  state = new State();
  state.load();
  // 插件安装/首次启动就初始化私有值守台目录与初始 policy.md；本地缺文件也在这里补。
  try {
    ensureDutyDir(state);
  } catch (e) {
    console.warn(LOG, "duty dir init failed:", e?.message || e);
  }
  profiles = new Profiles(state.dir);
  media = new MediaStore(state.dir);
  turnLog = new TurnLog(state.dir, { logger: console });
  im = new IM({ dir: state.dir, media });
  poller = new Poller({ state, im });
  turns = new Turns({ state, profiles, poller, im, media, turnLog });
  poller.turns = turns;
  app = new App({ state, im, poller, turns, profiles, turnLog });
  if (registry) turns.setRegistry(registry);
  if (sessionController && sessions) {
    turns.setHost({ sessionController, sessions, attachments, llm, permissionPresets }, rootCtx);
  }
  cleanupMedia();
  if (mediaTimer) clearInterval(mediaTimer);
  mediaTimer = setInterval(cleanupMedia, 24 * 60 * 60 * 1000);
  if (mediaTimer.unref) mediaTimer.unref();
  poller.start();
  installToolAccess();
  // 装配可能早于 boot：工具服务先到、state 后到时，这里补一次全量判定。
  try { toolAccess?.refreshAll(); } catch { /* noop */ }
  console.log(LOG, "ready; state =", state.statePath);
  return app;
}

/**
 * 工具注入开关（spec 0088）：dsh.tools_non_duty=false 时，非值守会话的 agent
 * 在创建时被加 scope restrict，看不到 4 个受限工具（`session_send` 始终保留）；值守会话不受影响。
 * 旧 DSH 没有 tools 服务时整个功能不装配，工具本来也不存在。
 */
function installToolAccess() {
  if (!alive || !rootCtx || !toolsAvailable) return;
  if (!toolAccess) {
    try {
      toolAccess = createToolAccess({ ctx: rootCtx, getState: () => state, logger: console });
    } catch (e) {
      console.warn(LOG, "tool access unavailable:", e && e.message);
      return;
    }
  }
  // tools 服务可能早于 boot 完成注入：每次进来都把旁路信号接上。
  if (state) {
    state.onSessionChange = (prev, next) => {
      toolAccess?.refresh(prev);
      toolAccess?.refresh(next);
    };
  }
  if (app) app.onConfigChanged = () => toolAccess?.refreshAll();
}

function wireHost() {
  if (app && sessionController && sessions) {
    turns.setHost({ sessionController, sessions, attachments, llm, permissionPresets }, rootCtx);
  }
  if (app && registry) turns.setRegistry(registry);
  setSessionLinkController(sessionController);
}

function shutdown() {
  try { toolAccess?.dispose(); } catch { /* noop */ }
  toolAccess = null;
  toolsAvailable = false;
  try { poller?.stop(); } catch { /* noop */ }
  try { turns?.stopAll(); } catch { /* noop */ }
  if (mediaTimer) clearInterval(mediaTimer);
  mediaTimer = null;
  poller = null;
  turns = null;
  profiles = null;
  im = null;
  media = null;
  state = null;
  app = null;
  turnLog = null;
  bootPromise = null;
  registry = null;
  sessionController = null;
  sessions = null;
  attachments = null;
  llm = null;
  permissionPresets = null;
  connection = null;
  rootCtx = null;
  setSessionLinkController(null);
}

// ---- 请求校验 -------------------------------------------------------------
function isLoopbackAddr(addr) {
  const s = String(addr || "").replace(/^::ffff:/, "");
  return s === "::1" || s === "127.0.0.1" || s.startsWith("127.");
}

function hostName(hostHeader) {
  const h = String(hostHeader || "").toLowerCase();
  if (h.startsWith("[")) return h.slice(1, h.indexOf("]"));
  return h.split(":")[0];
}

function hostIsLocal(hostHeader) {
  const name = hostName(hostHeader);
  return name === "localhost" || name === "::1" || /^127\./.test(name);
}

function originOk(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // 同源导航/工具请求没有 Origin
  try {
    const u = new URL(origin);
    if (!hostIsLocal(u.host)) return false;
    return u.host.toLowerCase() === String(req.headers.host || "").toLowerCase();
  } catch {
    return false;
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function send(res, status, obj) {
  const data = JSON.stringify(obj === undefined ? {} : obj);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(data),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(data);
}

async function handler(req, res) {
  if (!isLoopbackAddr(req.socket && req.socket.remoteAddress)) {
    return send(res, 403, { error: "loopback only" });
  }
  if (!hostIsLocal(req.headers.host) || !originOk(req)) {
    return send(res, 403, { error: "cross-origin denied" });
  }
  const auth = requestAuthorized(req, TOKEN, connection);
  if (!auth) return send(res, 401, { error: "not authenticated; refresh the page or reopen the window" });
  if (auth === "dsh" && !authLogged) {
    authLogged = true;
    bootLog(BOOT_LOG, { at: new Date().toISOString(), event: "auth-dsh", path: req.url });
  }

  const url = new URL(req.url || "/", "http://127.0.0.1");
  let path = url.pathname;
  if (path.startsWith(PREFIX)) path = path.slice(PREFIX.length) || "/";
  if (!path.startsWith("/api/")) return send(res, 404, { error: "not found", path });

  const method = (req.method || "GET").toUpperCase();
  if (method === "OPTIONS") return send(res, 204, {});

  let body = {};
  if (method === "POST" || method === "DELETE" || method === "PUT") {
    try {
      const raw = await readBody(req);
      if (raw) body = JSON.parse(raw);
    } catch (e) {
      return send(res, 400, { error: "bad body: " + (e && e.message) });
    }
  }

  // 启动诊断：客户端半把「自己看到的那次启动」写回来（临时，定位完撤掉）。
  if (path === "/api/debug/boot") {
    bootLog(CLIENT_BOOT_LOG, { at: new Date().toISOString(), event: "client-apply", ...body });
    return send(res, 200, { ok: true });
  }

  const inst = await boot();
  if (!inst) return send(res, 503, { error: "plugin is shutting down" });
  const out = await inst.handle(path, method, url.searchParams, body);
  return send(res, out.status, out.body);
}

// ---- 挂载 -----------------------------------------------------------------
function mount(ctx) {
  // 工作区服务是 DSH 自己的：只借它归属会话，不碰它的存储。
  try {
    ctx.inject(["workspaceRegistry"], (regCtx) => {
      registry = regCtx.workspaceRegistry;
      wireHost();
    });
  } catch (e) {
    console.warn(LOG, "workspaceRegistry unavailable:", e && e.message);
  }

  // live turn 需要宿主里的 sessionController 与 sessions；两者都到齐才可用。
  try {
    ctx.inject(["sessionController"], (hostCtx) => {
      sessionController = hostCtx.sessionController;
      wireHost();
    });
  } catch (e) {
    console.warn(LOG, "sessionController unavailable:", e && e.message);
  }
  try {
    ctx.inject(["sessions"], (hostCtx) => {
      sessions = hostCtx.sessions;
      wireHost();
    });
  } catch (e) {
    console.warn(LOG, "sessions unavailable:", e && e.message);
  }

  // 富媒体交付：附件服务与模型信息都是可选能力；旧 DSH 没有时自动降级为文本+路径。
  try {
    ctx.inject(["attachments"], (hostCtx) => {
      attachments = hostCtx.attachments;
      wireHost();
    });
  } catch (e) {
    console.warn(LOG, "attachments unavailable:", e && e.message);
  }
  try {
    ctx.inject(["llm"], (hostCtx) => {
      llm = hostCtx.llm;
      wireHost();
    });
  } catch (e) {
    console.warn(LOG, "llm unavailable:", e && e.message);
  }

  // 画像由 agent 自己写；只有 dsh.full_access=true 时才需要这个服务把会话切到
  // danger-full-access。旧 DSH 没有它也能跑，只是写画像会被沙箱拒绝。
  try {
    ctx.inject(["permissionPresets"], (hostCtx) => {
      permissionPresets = hostCtx.permissionPresets;
      wireHost();
    });
  } catch (e) {
    console.warn(LOG, "permissionPresets unavailable:", e && e.message);
  }

  // 面板鉴权：DSH 自己的签名会话（桌面壳转发 / 浏览器同源页都带 cookie）。
  // 插件热重载换 token 时，已打开的页面靠这条路继续用；见 spec 0064。
  try {
    ctx.inject(["connection"], (hostCtx) => {
      connection = hostCtx.connection;
    });
  } catch (e) {
    console.warn(LOG, "connection unavailable:", e && e.message);
  }

  // agent 工具：任意 DSH 会话里一句话开值班。旧 DSH 没有 tools 服务时静默降级，
  // 面板开值班仍可用。
  try {
    ctx.inject(["tools"], (toolCtx) => {
      toolsAvailable = true;
      installToolAccess();
      try {
        toolCtx.effect(() => toolCtx.tools.register(WATCH_TOOL));
        toolCtx.effect(() => registerSessionLink(toolCtx.tools));
        // 跨工作区任务会话（spec 0083）：工具执行时才 boot，入口模块仍然只做注册。
        toolCtx.effect(() => registerWorkspaceTools(toolCtx.tools, () => boot()));
        // 任务会话回报兜底（spec 0085）：订阅 session/event，任务会话没回报就补提醒。
        toolCtx.effect(() => watchTaskReports(ctx, () => boot()));
      } catch (e) {
        console.warn(LOG, "tool registration failed:", e && e.message);
      }
    });
  } catch (e) {
    console.warn(LOG, "tools unavailable:", e && e.message);
  }

  ctx.inject(["webServer"], (webCtx) => {
    try {
      // 把入口和 token 交给页面：panel 用相对路径 + 这个 token 调接口。
      webCtx.on("webserver/index-inject", (table) => {
        table.push({ kind: "global", name: "IM_STANDIN_API", value: PREFIX });
        table.push({ kind: "global", name: "IM_STANDIN_TOKEN", value: TOKEN });
        // 微任务里再读：此时本轮 index-inject 的所有监听器都已把行写进 table。
        queueMicrotask(() => bootLog(BOOT_LOG, {
          at: new Date().toISOString(),
          event: "inject",
          ...bootRowSnapshot(table),
        }));
      });
      // auth 显式写死：DSH 0.3 起 WebRoute 自带鉴权策略、默认 required，不声明就靠默认值，
      // 默认值一动插件就静默换语义。0.2 的 register() 只判重复路径，这个字段被忽略。
      webCtx.effect(() => webCtx.webServer.register({
        kind: "prefix",
        path: PREFIX,
        handler,
        auth: "required",
      }));
      boot().catch(() => { /* boot() 已打日志，请求到来时会重试 */ });
    } catch (e) {
      console.warn(LOG, "route registration failed:", e && e.message);
    }
  });
}

export const name = "dsh-cyber-im-avatar";

export function apply(ctx) {
  alive = true;
  rootCtx = ctx;
  bootLog(BOOT_LOG, { at: new Date().toISOString(), event: "host-apply" });
  // 空收尾保护：思考阶段被取消、或流在思考阶段自己断掉，都会落一条只有 reasoning 的
  // assistant 消息，严格网关会 400 并让会话永久卡死；在本进程内包一层 session.append，
  // 给没有正文 / tool-call / image 的消息补一个仅模型可见的正文块。
  // 关闭开关：IM_REASONING_GUARD=0。见 docs/specs/archive/0063-中断收尾占位.md、
  // docs/specs/archive/0071-空收尾占位.md。
  try {
    installReasoningGuard(ctx);
  } catch (e) {
    console.warn(LOG, "reasoning guard unavailable:", e && e.message);
  }
  // 插件驱动的会话靠 `/cyber-im-avatar` 自动注入 skill；首次启动时把 skill 装到
  // DSH 扫描的 ~/.agents/skills/。已有手装副本不覆盖（见 skill-install.js）。
  // 动态 import：这一步不该拖慢入口模块，fiber 与客户端那一行都要尽早出现。
  import("./skill-install.js").then(({ ensureSkill }) => {
    try {
      ensureSkill(console);
    } catch (e) {
      console.warn(LOG, "skill install skipped:", e && e.message);
    }
  }).catch((e) => console.warn(LOG, "skill install unavailable:", e && e.message));
  try {
    mount(ctx);
  } catch (e) {
    console.warn(LOG, "mount failed:", e && e.message);
  }
  try {
    ctx.effect(() => () => {
      alive = false;
      shutdown();
    });
  } catch (e) {
    console.warn(LOG, "dispose hook failed:", e && e.message);
  }
}
