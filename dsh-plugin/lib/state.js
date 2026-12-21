/**
 * state.js — 插件唯一的本地状态：~/.im-standin/state.json。
 *
 * 这是一个 skill 壳，不是 IM 客户端：
 *   · 值守名单、工作区、DSH 会话、最近一次 turn 结果放在这里；
 *   · 每个会话只缓存最近 10 条消息（面板预览 + 唤醒 prompt 用），
 *     更早的正文/历史去找平台在线查；
 *   · 不建 SQLite，不保存发送历史。
 *
 * 一个 DSH 宿主进程写这个文件；写入走临时文件 + rename，保留 .bak。
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { COMMAND_RESULTS, normalizeKeyword, normalizeReplyText } from "./command.js";

export const MIN_INTERVAL_MIN = 10;
export const MAX_INTERVAL_MIN = 240;
export const RECENT_LIMIT = 10;
/** recent 的硬上限：未投递的命中要保住，突发时允许超过上下文窗口（spec 0065）。 */
export const RECENT_MAX = 50;
/** 每会话的「见过」环长度：流与对账都会重读重叠区间，靠它避免重复投递。
 *  快车道重读窗 15 分钟（spec 0093），50 个不够去重。 */
export const SEEN_LIMIT = 200;
/** 备份节流：state 体积大时每次 save 全量拷贝 .bak 没必要，10 分钟一次足够回滚。 */
const BAK_MIN_INTERVAL_MS = 10 * 60 * 1000;
/** 非值守会话的壳：30 天没动静就删掉，下次被发现在线时按默认值重建（spec 0075）。 */
export const PRUNE_IDLE_DAYS = 30;
/** chats 总数上限，超过按最近活跃删非值守会话（spec 0075）。 */
export const PRUNE_MAX_CHATS = 2000;

/** 飞书消息的会话跳转链接前缀：写盘只存 position，读回时按 chat_id 重建（spec 0076）。 */
const FEISHU_LINK_PREFIX = "https://applink.feishu.cn/client/chat/open?openChatId=";

export function feishuMessageLink(chatId, position) {
  return `${FEISHU_LINK_PREFIX}${chatId}&position=${position}`;
}

/** 基线群 ID 的 64 位指纹（sha256 前 8 字节、base64）：只用于「是不是老群」的成员判定。 */
export function groupHash(id) {
  return crypto.createHash("sha256").update(String(id)).digest().subarray(0, 8).toString("base64");
}

/** 读端还原基线指纹：新文件是一段拼接 blob，旧文件是字符串数组。 */
function normalizeGroupHashes(b) {
  if (Array.isArray(b.group_hashes)) {
    return b.group_hashes.map(String).filter(Boolean).slice(0, 20000);
  }
  if (typeof b.group_hash_blob === "string" && b.group_hash_blob) {
    const buf = Buffer.from(b.group_hash_blob, "base64");
    const out = [];
    for (let i = 0; i + 8 <= buf.length; i += 8) out.push(buf.subarray(i, i + 8).toString("base64"));
    return out.slice(0, 20000);
  }
  return [];
}

// 裁剪只看「会话里真正读过东西」的时间；added_at 是建壳时间，不能拿它把老会话续命。
function lastActivityOf(c) {
  const read = Math.max(Number(c.last_sync) || 0, Number(c.last_epoch) || 0);
  return read || Number(c.added_at) || 0;
}
/** 缺口来源码；当前只有「停机太久、只回看 2 小时」这一种。 */
const GAP_SOURCES = ["backlog"];
/** 插件壳支持的平台；config.platforms 是启用开关，缺省只开飞书 / 企微。 */
export const SUPPORTED_PLATFORMS = ["feishu", "wecom", "dingtalk"];
const DM_SCOPES = ["recent", "all", "watched"];
/** 关注程度：mention=只有 @ 我唤醒；all=全部消息都唤醒（群里是只看不回）。 */
export const WAKE_MODES = ["mention", "all"];
/** 发送方式：draft=草稿审批（默认）；auto=全自动以本人身份发出。 */
export const SEND_MODES = ["draft", "auto"];
/**
 * state.json 格式版本。1 → 2：私聊开始读 wake_mode；老 state 里私聊的 mention
 * 只是当年「群策略」的默认值，加载时按当时的真实行为迁到 all（见 load()）。
 */
export const STATE_VERSION = 2;

export const DEFAULT_CONFIG = {
  poll: {
    interval_min: MIN_INTERVAL_MIN,
    fast_sec: 60,
    dm_scope: "recent",
    dm_recent: 20,
    per_chat_limit: 10,
    backfill_hours: 72,
    refresh_chatlist: true,
    cooldown_sec: 20,
    group_wake_sec: 60,
  },
  platforms: ["feishu", "wecom"],
  send_mode_default: "draft",
  // 面板「加入值守时绑定工作区」的持久化选择；空 = 未显式选择，分诊按最近在用→DSH 默认推断。
  join_workspace: "",
  // 本人 @ 自己 + 关键词 = 在当前会话启动值班（spec 0046）；真正拉起值班后回一句话（0048）。
  command: {
    enabled: true,
    start_keyword: "启动",
    reply_enabled: true,
    reply_text: "24 小时agent值班上线， @ 我即可触发服务",
  },
  dsh: {
    timeout: 600, turn_cap_sec: 3600, full_access: false, warm_min: 55,
    ack_reaction: true, progress_card: false, progress_card_group: false,
    tools_non_duty: true,
  },
  duty: {
    enabled: true,
    trial_hours: 0,
    max_groups: 20,
    max_per_day: 20,
    session_max_turns: 20,
    record_keep_days: 30,
    retire_after_days: 7,
    close_after_days: 2,
    sweep_min: 10,
    sweep_lookback_hours: 24,
    max_group_members: 10,
  },
};

/** 退役配置键：旧 panel.json 里有，也不许混进运行配置。 */
export const RETIRED_KEYS = ["llm", "reply", "reply_guard", "ui", "seed_targets"];

const MEMORY_LEDGER_MAX = 64;
const MEMORY_LEDGER_HEX = /^[0-9a-f]{64}$/;
const UNSAFE_OBJ_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function cleanHashMap(input, max = 256) {
  const out = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  for (const [key, value] of Object.entries(input)) {
    if (Object.keys(out).length >= max) break;
    if (!key || key.length > 512 || UNSAFE_OBJ_KEYS.has(key)) continue;
    if (!MEMORY_LEDGER_HEX.test(String(value || ""))) continue;
    out[key] = String(value);
  }
  return out;
}

/** 只保留白名单形状与非正文元数据；坏条目丢，不让旧/脏状态带进任意字段。 */
export function normalizeMemoryInjection(input) {
  const out = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  const rows = Object.entries(input).filter(([sid, rec]) => sid && sid.length <= 512
    && !UNSAFE_OBJ_KEYS.has(sid) && rec && typeof rec === "object" && !Array.isArray(rec)
    && rec.v === 1 && typeof rec.chat === "string" && rec.chat);
  for (const [sid, rec] of rows.slice(-MEMORY_LEDGER_MAX)) {
    const keys = [];
    for (const key of (Array.isArray(rec.keys) ? rec.keys : [])) {
      if (typeof key !== "string" || !key || key.length > 512 || keys.includes(key)) continue;
      if (keys.length >= 64) break;
      keys.push(key);
    }
    const people = [];
    for (const id of (Array.isArray(rec.people) ? rec.people : [])) {
      if (typeof id !== "string" || !id || id.length > 512 || people.includes(id)) continue;
      if (people.length >= 50) break;
      people.push(id);
    }
    out[sid] = {
      v: 1, chat: rec.chat, keys,
      delivered: cleanHashMap(rec.delivered),
      written: cleanHashMap(rec.written),
      people,
    };
  }
  return out;
}

export function defaultState() {
  return {
    version: STATE_VERSION,
    config: clone(DEFAULT_CONFIG),
    paused: false,
    runtime: {
      cycles: 0, last_cycle_at: 0, last_cycle_ms: 0, last_result: {},
      // 账号级消息流（spec 0065）：丢了最多重读 2 分钟，慢车道会对账。
      stream: { since: 0, at: 0, ok: null, error: "", scanned: 0, matched: 0, truncated_at: 0 },
    },
    desk: {
      workspace: "", dsh_session: "", session_bound_at: 0, session_turns: 0,
      prompt_session: "", last_turn: { ok: null, reason: "", at: 0 },
      last_error: "", baseline_at: 0, full_baseline_at: 0, baseline_group_ids: [], last_sweep_at: 0,
      // 0078 一次性存量修复标记：写完即不再动 ignore/failed 群的水位。
      cursor_v2_at: 0,
      // 分平台完整基线：飞书旧字段保留兼容，钉钉/企微各记各的，避免互相冒充。
      baselines: {},
    },
    chats: {},
    // 只记哪些会话的哪些记忆资源已确认/刚写入（哈希与相关人 ID），不存档案正文。
    memory_injection: {},
  };
}

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

function int(v, lo, hi, fallback) {
  const n = Number.parseInt(v, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
}

export function normalizeConfig(input) {
  const cfg = clone(DEFAULT_CONFIG);
  if (input && typeof input === "object") {
    const src = clone(input);
    const poll = src.poll && typeof src.poll === "object" ? src.poll : {};
    // 0.3.0 之前的秒级配置：只翻译，不把老键带进运行配置。
    if (poll.interval_min == null && src.poll_interval != null) {
      poll.interval_min = Math.ceil((Number(src.poll_interval) || 0) / 60);
    }
    if (poll.dm_recent == null && src.recent_chats != null) poll.dm_recent = src.recent_chats;
    if (poll.per_chat_limit == null && src.per_chat_limit != null) poll.per_chat_limit = src.per_chat_limit;
    if (poll.backfill_hours == null && src.backfill_hours != null) poll.backfill_hours = src.backfill_hours;
    if (poll.dm_scope == null && src.poll_watched_only === true) poll.dm_scope = "watched";
    src.poll = poll;
    // 未发布时的临时全局键 send_mode：迁成新建值守的默认值，旧键不留在运行配置里。
    if (src.send_mode_default == null && SEND_MODES.includes(src.send_mode)) {
      src.send_mode_default = src.send_mode;
    }
    delete src.send_mode;
    for (const k of ["poll_interval", "recent_chats", "per_chat_limit", "backfill_hours",
      "poll_watched_only", "chatlist_interval", "port"]) delete src[k];
    for (const [k, v] of Object.entries(src)) {
      if (v && typeof v === "object" && !Array.isArray(v) && cfg[k] && typeof cfg[k] === "object") {
        cfg[k] = { ...cfg[k], ...v };
      } else {
        cfg[k] = v;
      }
    }
  }
  const p = cfg.poll || (cfg.poll = {});
  p.interval_min = int(p.interval_min, MIN_INTERVAL_MIN, MAX_INTERVAL_MIN, MIN_INTERVAL_MIN);
  // 快车道：0=关闭；非 0 时抬到 ≥20，且不超过慢车道间隔。
  p.fast_sec = int(p.fast_sec, 0, 600, 60);
  if (p.fast_sec > 0) {
    p.fast_sec = Math.max(20, Math.min(p.fast_sec, p.interval_min * 60));
  }
  p.dm_recent = int(p.dm_recent, 1, 200, 20);
  p.per_chat_limit = int(p.per_chat_limit, 1, 50, 10);
  p.backfill_hours = int(p.backfill_hours, 0, 24 * 30, 72);
  p.cooldown_sec = int(p.cooldown_sec, 0, 600, 20);
  p.group_wake_sec = int(p.group_wake_sec, 0, 3600, 60);
  if (!DM_SCOPES.includes(p.dm_scope)) p.dm_scope = "recent";
  p.refresh_chatlist = p.refresh_chatlist !== false;
  const d = cfg.dsh || (cfg.dsh = {});
  d.timeout = int(d.timeout, 120, 3600, 600);
  d.turn_cap_sec = int(d.turn_cap_sec, 0, 24 * 3600, 3600);
  d.full_access = d.full_access === true || d.full_access === "true" || d.full_access === 1;
  d.warm_min = int(d.warm_min, 0, 24 * 60, 55);
  // 命中回执：默认开；只有显式关闭值才当 false，老 state 缺键时保持开。
  d.ack_reaction = d.ack_reaction == null ? true
    : !(d.ack_reaction === false || d.ack_reaction === 0 ||
        ["false", "no", "off", "0", ""].includes(String(d.ack_reaction).trim().toLowerCase()));
  // 非值守会话的工具注入：默认开；只有显式关闭值才当 false，老 state 缺键时保持开。
  d.tools_non_duty = d.tools_non_duty == null ? true
    : !(d.tools_non_duty === false || d.tools_non_duty === 0 ||
        ["false", "no", "off", "0", ""].includes(String(d.tools_non_duty).trim().toLowerCase()));
  // 进度卡：私聊 / 群聊分别默认关；只有显式 true 才开。会话 progress_card 三态覆盖。
  d.progress_card = d.progress_card === true || d.progress_card === "true" ||
    d.progress_card === 1 || d.progress_card === "1";
  d.progress_card_group = d.progress_card_group === true || d.progress_card_group === "true" ||
    d.progress_card_group === 1 || d.progress_card_group === "1";
  const du = cfg.duty || (cfg.duty = {});
  du.enabled = du.enabled !== false && du.enabled !== 0 && du.enabled !== "0" &&
    du.enabled !== "false" && du.enabled !== "off";
  du.trial_hours = int(du.trial_hours, 0, 168, 0);
  du.max_groups = int(du.max_groups, 0, 200, 20);
  du.max_per_day = int(du.max_per_day, 0, 200, 20);
  du.session_max_turns = int(du.session_max_turns, 0, 200, 20);
  du.record_keep_days = int(du.record_keep_days, 0, 365, 30);
  du.retire_after_days = int(du.retire_after_days, 0, 365, 7);
  du.close_after_days = int(du.close_after_days, 0, 30, 2);
  du.sweep_min = int(du.sweep_min, 0, 1440, 10);
  if (du.sweep_min > 0 && du.sweep_min < 10) du.sweep_min = 10;
  du.sweep_lookback_hours = int(du.sweep_lookback_hours, 1, 168, 24);
  du.max_group_members = int(du.max_group_members, 0, 1000, 10);
  // 退役键：0.15 起会话寿命只由 warm_min 推导，老配置里的 idle_reset_min 直接丢弃。
  delete d.idle_reset_min;
  if (!Array.isArray(cfg.platforms) || cfg.platforms.length === 0) cfg.platforms = ["feishu", "wecom"];
  cfg.platforms = cfg.platforms
    .filter((x) => typeof x === "string" && x)
    .filter((x) => SUPPORTED_PLATFORMS.includes(x));
  // 新建值守的默认发送方式只有两档；缺省/非法/老 state 一律回草稿审批。
  cfg.send_mode_default = SEND_MODES.includes(cfg.send_mode_default)
    ? cfg.send_mode_default : "draft";
  // 加入值守默认工作区只做类型归一；路径是否真实存在由 setConfig / 分诊使用时校验。
  cfg.join_workspace = typeof cfg.join_workspace === "string" ? cfg.join_workspace.trim() : "";
  // 启动指令：关键词空 = 关闭；开关只认真实 false/0/"false" 一类显式关闭值。
  const rawCmd = cfg.command || {};
  const cmd = {
    enabled: rawCmd.enabled,
    start_keyword: rawCmd.start_keyword,
    reply_enabled: rawCmd.reply_enabled,
    reply_text: rawCmd.reply_text,
  };
  cmd.enabled = !(cmd.enabled === false || cmd.enabled === 0 ||
    ["false", "no", "off", "0", ""].includes(String(cmd.enabled).trim().toLowerCase()));
  cmd.start_keyword = normalizeKeyword(cmd.start_keyword);
  // 启动回执（spec 0048）：默认开；文案空 = 不发。
  cmd.reply_enabled = !(cmd.reply_enabled === false || cmd.reply_enabled === 0 ||
    ["false", "no", "off", "0", ""].includes(String(cmd.reply_enabled).trim().toLowerCase()));
  cmd.reply_text = normalizeReplyText(cmd.reply_text);
  cfg.command = cmd;
  // 退役键：不让它们从旧 panel.json 混进运行配置。
  for (const k of RETIRED_KEYS) delete cfg[k];
  if (cfg.dsh) {
    delete cfg.dsh.profile;
    delete cfg.dsh.pre_draft;
  }
  return cfg;
}

export function publicConfig(cfg, hostReady = false) {
  const out = clone(normalizeConfig(cfg));
  out.poll.interval_sec = out.poll.interval_min * 60;
  out.poll.min_interval_min = MIN_INTERVAL_MIN;
  out.poll.max_interval_min = MAX_INTERVAL_MIN;
  out.poll.min_fast_sec = 20;
  out.poll.max_fast_sec = 600;
  out.resolved = {
    dsh_ready: !!hostReady,
    label: hostReady ? "跟随 DSH 配置" : "DSH 宿主未就绪",
  };
  return out;
}

/** 启动回执的落盘形状（spec 0048）；at=0 表示还没发过。 */
export function emptyCommandReply() {
  return { at: 0, ok: false, msg_id: "", error: "" };
}

function normalizeCommandReply(input) {
  if (!input || typeof input !== "object") return emptyCommandReply();
  return {
    at: Number(input.at) || 0,
    ok: input.ok === true,
    msg_id: String(input.msg_id || ""),
    error: String(input.error || "").slice(0, 160),
  };
}

function safeReadJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

const RECENT_KINDS = ["dm", "mention", "service", "fyi", "out", "cmd"];
const RECENT_STATES = ["new", "opened", "replied", "ignored"];
const PROGRESS_STATES = ["", "running", "replied", "done", "failed", "cancelled"];

/** 进度卡落盘形状（spec 0061）；ids 只留最近 5 个卡片消息 ID。 */
function normalizeProgress(input) {
  const p = input && typeof input === "object" ? input : {};
  const ids = (Array.isArray(p.ids) ? p.ids : []).map((x) => String(x || "")).filter(Boolean);
  return {
    msg_id: String(p.msg_id || ""),
    turn_id: String(p.turn_id || ""),
    state: PROGRESS_STATES.includes(p.state) ? p.state : "",
    created_at: Number(p.created_at) || 0,
    updated_at: Number(p.updated_at) || 0,
    last_error: String(p.last_error || "").slice(0, 160),
    counts: {
      research: Math.max(0, Number(p.counts?.research) || 0),
      files: Math.max(0, Number(p.counts?.files) || 0),
      ops: Math.max(0, Number(p.counts?.ops) || 0),
      parallel: Math.max(0, Number(p.counts?.parallel) || 0),
    },
    ids: [...new Set(ids)].slice(-5),
  };
}
/**
 * 一条消息没进唤醒批次的原因。只留可枚举的三种，面板按它聚合成一句话；
 * 进批次的行 skip 为空串。老数据没有这个键，读出来就是空串，不需要迁移。
 */
export const SKIP_REASONS = ["baseline", "no-mention", "you-replied", "out-of-window"];

/**
 * 被引用消息的归一化（spec 0053）：只留载荷要用的六个字段与 800 字正文，
 * 不恢复整条原始 JSON；空对象/空正文也保留（媒体引用只有类型）。
 */
function normalizeQuote(q) {
  if (!q || typeof q !== "object") return null;
  const msgId = String(q.msg_id || "");
  const content = String(q.content || "").slice(0, 800);
  const msgType = String(q.msg_type || "");
  if (!msgId && !content && !msgType) return null;
  return {
    msg_id: msgId,
    sender_id: String(q.sender_id || ""),
    sender_name: String(q.sender_name || ""),
    content,
    ts: String(q.ts || ""),
    msg_type: msgType,
  };
}

function normalizeGap(g) {
  if (!g || typeof g !== "object") return null;
  const at = Number(g.at) || 0;
  if (!at) return null;
  return {
    at,
    from: Number(g.from) || 0,
    to: Number(g.to) || 0,
    source: GAP_SOURCES.includes(g.source) ? g.source : "",
  };
}

/** 写盘精简：null/""/空数组/空对象不落盘；对象里的空字段递归清掉（spec 0075）。 */
function compactForWrite(input) {
  if (Array.isArray(input)) return input.filter((x) => !isEmptyForWrite(x)).map((x) => (
    x && typeof x === "object" ? compactForWrite(x) : x
  ));
  if (!input || typeof input !== "object") return input;
  const out = {};
  for (const [k, v] of Object.entries(input)) {
    if (isEmptyForWrite(v)) continue;
    out[k] = v && typeof v === "object" ? compactForWrite(v) : v;
  }
  return out;
}

function isEmptyForWrite(v) {
  return v === null || v === "" || v === undefined
    || (Array.isArray(v) && v.length === 0)
    || (v && typeof v === "object" && Object.keys(v).length === 0);
}

/** 与读端缺省值逐字段比较：等于缺省值的子字段不落盘（duty/command/wake 等固定形状）。 */
function slimAgainstTemplate(v, def) {
  if (Array.isArray(v)) return v.filter((x) => !isEmptyForWrite(x));
  if (!v || typeof v !== "object") return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    const d = def && typeof def === "object" ? def[k] : undefined;
    if (x === d) continue;
    if (x && typeof x === "object" && !Array.isArray(x)) {
      const sub = slimAgainstTemplate(x, d);
      if (Object.keys(sub).length) out[k] = sub;
      continue;
    }
    if (isEmptyForWrite(x)) continue;
    out[k] = x;
  }
  return out;
}

/**
 * 单个会话的写盘形态：与 normalizeChat 的缺省值相等的字段省略，非值守会话不留
 * recent/seen（10 条预览 + 50 个去重 ID 是体积大头），读回时由 normalizeChat 补默认。
 * 值守会话的最近消息也只写非空字段，飞书链接只存 position（spec 0076）。
 */
function slimChatForWrite(chat, tpl) {
  const watching = !!chat.watching;
  const out = {};
  for (const [k, v] of Object.entries(chat)) {
    // 身份键必须落盘：normalizeChat 靠 platform/chat_id 识别会话，kind/name 是面板显示。
    if (k === "platform" || k === "chat_id" || k === "name" || k === "kind") { out[k] = v; continue; }
    const def = tpl[k];
    if (v === def && !(v && typeof v === "object" && !Array.isArray(v))) continue;
    if (k === "recent") {
      if (!watching || !Array.isArray(v) || !v.length) continue;
      out.recent = v.map((m) => slimMessageForWrite(m, chat.platform, chat.chat_id));
      continue;
    }
    if (k === "seen") {
      if (watching && Array.isArray(v) && v.length) out.seen = v;
      continue;
    }
    if (Array.isArray(v)) { if (v.length) out[k] = v; continue; }
    if (v && typeof v === "object") {
      // duty/command/progress 这类空壳：与模板逐字段相等就整个省掉。
      if (def && typeof def === "object" && JSON.stringify(v) === JSON.stringify(def)) continue;
      const sub = slimAgainstTemplate(v, def);
      if (Object.keys(sub).length) out[k] = sub;
      continue;
    }
    out[k] = v;
  }
  return out;
}

/** 一条最近消息的写盘形态：空字段不写；飞书链接折成 position（spec 0076）。 */
function slimMessageForWrite(m, platform, chatId) {
  if (!m || typeof m !== "object") return m;
  const out = {};
  for (const [k, v] of Object.entries(m)) {
    if (k === "app_link") continue;
    if (k === "delivered_at" && !Number(v)) continue;
    if (isEmptyForWrite(v)) continue;
    out[k] = v && typeof v === "object" ? compactForWrite(v) : v;
  }
  const link = String(m.app_link || "");
  if (platform === "feishu" && link) {
    const prefix = `${FEISHU_LINK_PREFIX}${chatId}&position=`;
    const pos = link.startsWith(prefix) ? Number(link.slice(prefix.length)) : 0;
    if (Number.isFinite(pos) && pos > 0) { out.app_pos = pos; return out; }
  }
  if (link) out.app_link = link;
  return out;
}

/** desk 瘦身：baseline_group_ids 与 baselines.<平台>.group_ids 是同一份数据，只留后者；
 * 基线群 ID 只用于成员判定，写盘改存 64 位指纹（spec 0076）。 */
function slimDeskForWrite(desk) {
  const out = { ...desk };
  delete out.baseline_group_ids;
  if (out.baselines && typeof out.baselines === "object") {
    const base = {};
    for (const [p, b] of Object.entries(out.baselines)) {
      if (!b || typeof b !== "object") continue;
      const next = { ...b };
      if (Array.isArray(b.group_ids) && b.group_ids.length) {
        next.group_hashes = [...new Set(b.group_ids.map(groupHash))].sort();
        next.group_count = b.group_ids.length;
        delete next.group_ids;
      }
      if (Array.isArray(next.group_hashes) && next.group_hashes.length) {
        // 3,733 个 12 字符的字符串逐条写太占地方：拼成一段 blob（spec 0076）。
        next.group_hash_blob = Buffer.concat(next.group_hashes.map((h) => Buffer.from(h, "base64")))
          .toString("base64");
        delete next.group_hashes;
      }
      base[p] = next;
    }
    out.baselines = base;
  }
  return compactForWrite(out);
}

/**
 * recent 的保留规则：上下文只留最新 10 条，但**未投递的命中**一直保住（硬上限 50）。
 * 旧的「一律 10 条」会在突发时把还没交给 agent 的 @ 挤掉（spec 0065）。
 */
function trimRecent(rows) {
  const sorted = rows.slice().sort((a, b) => (b.ts_epoch - a.ts_epoch) ||
    String(b.msg_id).localeCompare(String(a.msg_id)));
  const pending = [];
  const rest = [];
  for (const m of sorted) {
    if (!m.delivered_at && (m.state === "new" || m.state === "opened") && m.kind !== "out") {
      pending.push(m);
    } else if (rest.length < RECENT_LIMIT) {
      rest.push(m);
    }
  }
  return [...pending, ...rest]
    .sort((a, b) => (b.ts_epoch - a.ts_epoch) || String(b.msg_id).localeCompare(String(a.msg_id)))
    .slice(0, RECENT_MAX);
}

/**
 * 一条消息指针的归一化。字段顺序就是契约 02 的顺序：新字段只能往后追加。
 * media_paths 只存插件下载后的本地绝对路径，不存二进制。
 */
function normalizeMessage(m) {
  const kind = RECENT_KINDS.includes(m.kind) ? m.kind : "fyi";
  const state = RECENT_STATES.includes(m.state) ? m.state : "new";
  // 正文只在「还没处理」时保留；全量模式的 fyi 也要能带给 agent，
  // 所以按 state 收口而不是按 kind。mention 模式下 fyi 恒为 ignored，不会多存。
  // 例外：out-of-window 的过期行保留正文（spec 0094），否则重载 state 时又被清空，
  // 面板就永远看不见漏了什么。
  const keepBody = ((state === "new" || state === "opened") && kind !== "out")
    || m.skip === "out-of-window";
  return {
    msg_id: String(m.msg_id),
    sender_id: String(m.sender_id || ""),
    sender_name: String(m.sender_name || ""),
    content: keepBody ? String(m.content || "") : "",
    ts: String(m.ts || ""),
    ts_epoch: Number(m.ts_epoch) || 0,
    kind,
    state,
    skip: SKIP_REASONS.includes(m.skip) ? m.skip : "",
    msg_type: String(m.msg_type || ""),
    app_link: String(m.app_link || ""),
    media_id: String(m.media_id || ""),
    media_paths: (Array.isArray(m.media_paths) ? m.media_paths : [])
      .filter((p) => typeof p === "string" && p && path.isAbsolute(p)),
    // 引用与被引用正文跟正文同生命周期：正文清了，引用也清（spec 0053）。
    reply_to: keepBody ? String(m.reply_to || "") : "",
    quote: keepBody ? normalizeQuote(m.quote) : null,
    // 0 = 还没交给 agent；成功写进 DSH 会话后落时间（spec 0065）。
    delivered_at: Number(m.delivered_at) || 0,
    // 被判定过期的时刻（spec 0094）；0 = 没被判过期。
    missed_at: Number(m.missed_at) || 0,
  };
}

export class State {
  constructor(dir = process.env.IM_STANDIN_DIR || path.join(os.homedir(), ".im-standin")) {
    this.dir = String(dir).replace(/^~(?=$|\/)/, os.homedir());
    this.statePath = path.join(this.dir, "state.json");
    this.bakPath = path.join(this.dir, "state.json.bak");
    this.data = defaultState();
    this.loaded = false;
    // 会话绑定变化的旁路通知：index.js 用它释放 / 收紧 agent 的工具限制。
    this.onSessionChange = null;
  }

  ensureDir() {
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    try { fs.chmodSync(this.dir, 0o700); } catch { /* best effort */ }
  }

  load() {
    this.ensureDir();
    let raw = safeReadJson(this.statePath);
    if (!raw) raw = safeReadJson(this.bakPath);
    const base = defaultState();
    if (raw && typeof raw === "object") {
      const legacySendMode = raw.config && raw.config.send_mode;
      base.config = normalizeConfig(raw.config);
      base.paused = !!raw.paused;
      base.runtime = { ...base.runtime, ...(raw.runtime || {}) };
      base.desk = { ...base.desk, ...(raw.desk && typeof raw.desk === "object" ? raw.desk : {}) };
      if (!base.desk.last_turn || typeof base.desk.last_turn !== "object") {
        base.desk.last_turn = { ok: null, reason: "", at: 0 };
      }
      base.desk.full_baseline_at = Math.max(0, Number(base.desk.full_baseline_at) || 0);
      base.desk.cursor_v2_at = Math.max(0, Number(base.desk.cursor_v2_at) || 0);
      base.desk.baseline_group_ids = Array.isArray(base.desk.baseline_group_ids)
        ? base.desk.baseline_group_ids.map(String).filter(Boolean).slice(0, 10000) : [];
      const rawBaselines = base.desk.baselines && typeof base.desk.baselines === "object"
        ? base.desk.baselines : {};
      base.desk.baselines = {};
      for (const p of SUPPORTED_PLATFORMS) {
        const b = rawBaselines[p] && typeof rawBaselines[p] === "object" ? rawBaselines[p] : {};
        base.desk.baselines[p] = {
          at: Math.max(0, Number(b.at) || 0),
          full_at: Math.max(0, Number(b.full_at) || 0),
          group_ids: Array.isArray(b.group_ids)
            ? b.group_ids.map(String).filter(Boolean).slice(0, 10000) : [],
          // 0076 起只写指纹：读端两种都认，旧文件（只有 group_ids）照常工作。
          group_hashes: normalizeGroupHashes(b),
        };
      }
      // 存量只记过飞书基线：先把它认成飞书的，避免升级后重跑完整基线。
      if (base.desk.baselines.feishu.at === 0 && base.desk.baseline_at > 0) {
        base.desk.baselines.feishu.at = base.desk.baseline_at;
      }
      if (base.desk.baselines.feishu.full_at === 0 && base.desk.full_baseline_at > 0) {
        base.desk.baselines.feishu.full_at = base.desk.full_baseline_at;
      }
      if (base.desk.baselines.feishu.group_ids.length === 0
        && base.desk.baseline_group_ids.length) {
        base.desk.baselines.feishu.group_ids = [...base.desk.baseline_group_ids];
      }
      base.chats = {};
      // 存量已值守会话没有 send_mode：按旧全局值（未发布时）/新默认值补成显式值，
      // 保证换默认不会改变它们；未值守会话留空，首次加入值守时再取当时默认。
      const fallbackSendMode = SEND_MODES.includes(legacySendMode)
        ? legacySendMode
        : (base.config.send_mode_default || "draft");
      for (const [key, chat] of Object.entries(raw.chats || {})) {
        const c = this.normalizeChat(chat, chat && chat.watching ? fallbackSendMode : "");
        if (c) base.chats[key] = c;
      }
      base.memory_injection = normalizeMemoryInjection(raw.memory_injection);
      base.version = STATE_VERSION;
      // version 1 的私聊 wake_mode 只是「群策略」的默认值（当年私聊恒记 dm，没人读它）。
      // 迁到 2 时按当时的真实行为落成 all，否则存量私聊会静默变成只认 @。
      if ((Number(raw.version) || 1) < 2) {
        for (const c of Object.values(base.chats)) {
          if (c.kind !== "group") c.wake_mode = "all";
        }
      }
    }
    this.data = base;
    // 上一次进程在 turn 中途退出：不能假装成功，也不能永远挂着。
    for (const chat of Object.values(this.data.chats)) {
      if (chat.wake?.active) {
        chat.wake.active = false;
        chat.wake.failed = true;
        chat.last_turn = { ok: false, reason: "restarted", at: Date.now() / 1000 };
        chat.last_error = "进程重启：上一轮 turn 未完成";
      }
      // 启动指令在打开会话途中进程退出：清掉这次尝试，下一轮扫描 / 新指令可重试。
      if (chat.command?.result === "starting") {
        chat.command.result = "";
        chat.command.msg_id = "";
        chat.command.reason = "进程重启：上次启动未完成";
      }
    }
    this.loaded = true;
    return this.data;
  }

  save() {
    if (!this.loaded) this.load();
    this.ensureDir();
    // 写端瘦身（spec 0075）：非值守会话不留 recent/seen、默认值不落盘、紧凑序列化。
    // 读端 normalizeChat 会把省略的字段按 kind 默认补回来，所以不需要升 STATE_VERSION。
    const text = JSON.stringify(this.slimForWrite()) + "\n";
    // 备份节流：每次全量拷贝一份 2MB+ 的旧文件没有意义，10 分钟一份足够回滚。
    const nowMs = Date.now();
    if (!this.bakAt || nowMs - this.bakAt >= BAK_MIN_INTERVAL_MS) {
      try {
        if (fs.existsSync(this.statePath)) {
          fs.copyFileSync(this.statePath, this.bakPath);
          try { fs.chmodSync(this.bakPath, 0o600); } catch { /* best effort */ }
          // 只有真的拷过才计时：进程首次启动时还没有 state.json，不该把节流窗口浪费掉。
          this.bakAt = nowMs;
        }
      } catch { /* backup is best effort */ }
    }
    const tmp = this.statePath + ".tmp." + process.pid + "." + Date.now();
    try {
      fs.writeFileSync(tmp, text, { mode: 0o600 });
      fs.renameSync(tmp, this.statePath);
    } finally {
      try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch { /* best effort */ }
    }
    try { fs.chmodSync(this.statePath, 0o600); } catch { /* best effort */ }
  }

  /** 写盘用的瘦身视图；不修改内存中的 this.data（面板读到的仍是完整对象）。 */
  slimForWrite() {
    const tpl = {
      p2p: this.normalizeChat({ platform: "feishu", chat_id: "__template__", kind: "p2p" }, ""),
      group: this.normalizeChat({ platform: "feishu", chat_id: "__template__", kind: "group" }, ""),
    };
    const chats = {};
    for (const [key, chat] of Object.entries(this.data.chats || {})) {
      chats[key] = slimChatForWrite(chat, tpl[chat.kind === "group" ? "group" : "p2p"]);
    }
    const out = { ...this.data, version: STATE_VERSION, chats };
    out.desk = slimDeskForWrite(this.data.desk || {});
    return out;
  }

  /** 修剪非值守会话壳（spec 0075）：30 天没动静 + 超过上限两步，返回删掉的个数。 */
  pruneInactive({ days = PRUNE_IDLE_DAYS, maxChats = PRUNE_MAX_CHATS } = {}) {
    if (!this.loaded) this.load();
    const chatList = Object.entries(this.data.chats || {});
    const now = Date.now() / 1000;
    const cutoff = now - days * 86400;
    let pruned = 0;
    const keep = (c) => c.watching || c.blocked || c.target || c.dsh_session;
    for (const [key, c] of chatList) {
      if (keep(c)) continue;
      const last = lastActivityOf(c);
      if (last > 0 && last < cutoff) { delete this.data.chats[key]; pruned += 1; }
    }
    const left = Object.keys(this.data.chats || {}).length;
    if (left > maxChats) {
      const idle = chatList
        .filter(([key, c]) => this.data.chats[key] && !keep(c))
        .sort(([, a], [, b]) => lastActivityOf(a) - lastActivityOf(b));
      for (const [key] of idle.slice(0, left - maxChats)) {
        delete this.data.chats[key];
        pruned += 1;
      }
    }
    return pruned;
  }

  normalizeChat(input, fallbackSendMode = "") {
    if (!input || !input.platform || !input.chat_id) return null;
    const platform = String(input.platform);
    const chatId = String(input.chat_id);
    const key = chatKey(platform, chatId);
    const isGroup = input.kind === "group";
    const chat = {
      platform,
      chat_id: chatId,
      name: String(input.name || chatId),
      kind: isGroup ? "group" : "p2p",
      target: !!input.target,
      watching: !!input.watching,
      blocked: !!input.blocked,
      blocked_at: Number(input.blocked_at) || 0,
      timer: Number.isFinite(Number(input.timer))
        ? Number(input.timer)
        : (isGroup ? -1 : 0),
      // 关注程度缺省按 kind：群 mention 是现状；私聊 all = 每条都唤醒，与升级前一致。
      wake_mode: WAKE_MODES.includes(input.wake_mode) ? input.wake_mode : (isGroup ? "mention" : "all"),
      // "" = 还没单独设过（首次加入值守时取 config.send_mode_default）；之后是显式选择。
      send_mode: SEND_MODES.includes(input.send_mode) ? input.send_mode : fallbackSendMode,
      // 进度卡：null=跟随对应全局键，true=这个会话开，false=这个会话关；私聊/群聊都适用。
      progress_card: input.progress_card === true ? true
        : input.progress_card === false ? false : null,
      progress: normalizeProgress(input.progress),
      last_wake_at: Number(input.last_wake_at) || 0,
      workspace: typeof input.workspace === "string" ? input.workspace : "",
      dsh_session: typeof input.dsh_session === "string" ? input.dsh_session : "",
      session_turns: Math.max(0, Number(input.session_turns) || 0),
      session_bound_at: Number(input.session_bound_at) || 0,
      last_epoch: Number(input.last_epoch) || 0,
      last_ts: typeof input.last_ts === "string" ? input.last_ts : "",
      last_msg_id: typeof input.last_msg_id === "string" ? input.last_msg_id : "",
      last_sync: Number(input.last_sync) || 0,
      last_error: typeof input.last_error === "string" ? input.last_error : "",
      last_turn: input.last_turn && typeof input.last_turn === "object"
        ? { ok: input.last_turn.ok ?? null, reason: input.last_turn.reason || "", at: Number(input.last_turn.at) || 0 }
        : { ok: null, reason: "", at: 0 },
      wake: input.wake && typeof input.wake === "object"
        ? { at: Number(input.wake.at) || 0, failed: !!input.wake.failed, turn_id: input.wake.turn_id || "", active: !!input.wake.active }
        : { at: 0, failed: false, turn_id: "", active: false },
      added_at: Number(input.added_at) || 0,
      duty: {
        state: ["none", "queued", "triaging", "watch", "trial", "reviewing", "ignore", "failed", "retired", "closing"]
          .includes(input.duty?.state) ? input.duty.state : "none",
        trigger: ["added", "mentioned", "manual", "review", "sweep", "warm"]
          .includes(input.duty?.trigger) ? input.duty.trigger : "",
        event_id: String(input.duty?.event_id || ""),
        event_at: Number(input.duty?.event_at) || 0,
        triaged_at: Number(input.duty?.triaged_at) || 0,
        decided_at: Number(input.duty?.decided_at) || 0,
        by: String(input.duty?.by || ""),
        reason: String(input.duty?.reason || "").slice(0, 160),
        confidence: Math.max(0, Math.min(1, Number(input.duty?.confidence) || 0)),
        review_at: Number(input.duty?.review_at) || 0,
        attempts: Math.max(0, Number(input.duty?.attempts) || 0),
        error: String(input.duty?.error || "").slice(0, 160),
        sweep_epoch: Number(input.duty?.sweep_epoch) || 0,
        // 0078 已判断候选 ID 环；最多 100 个，重叠窗去重用。
        seen_ids: Array.isArray(input.duty?.seen_ids)
          ? [...new Set(input.duty.seen_ids.map(String).filter(Boolean))].slice(-100) : [],
        member_count: Math.max(0, Number(input.duty?.member_count) || 0),
        last_hit_at: Number(input.duty?.last_hit_at) || 0,
        close_at: Number(input.duty?.close_at) || 0,
      },
      recent: [],
      prompt_session: typeof input.prompt_session === "string" ? input.prompt_session : "",
      last_warm_at: Number(input.last_warm_at) || 0,
      last_warm_ok: input.last_warm_ok === true ? true : (input.last_warm_ok === false ? false : null),
      last_reset: input.last_reset && typeof input.last_reset === "object"
        ? { at: Number(input.last_reset.at) || 0, reason: String(input.last_reset.reason || "") }
        : { at: 0, reason: "" },
      // 最近一次「本人 @ 自己 + 启动关键词」的处理结果（spec 0046）；空 = 没触发过。
      command: input.command && typeof input.command === "object"
        ? {
            at: Number(input.command.at) || 0,
            keyword: normalizeKeyword(input.command.keyword),
            msg_id: String(input.command.msg_id || ""),
            result: COMMAND_RESULTS.includes(input.command.result) ? input.command.result : "",
            reason: String(input.command.reason || "").slice(0, 160),
            reply: normalizeCommandReply(input.command.reply),
          }
        : { at: 0, keyword: "", msg_id: "", result: "", reason: "", reply: emptyCommandReply() },
      // ---- spec 0065 追加（老代码忽略未知字段）----
      // 读取游标：0 = 还没基线；只有成功读到才推进，失败不动。
      poll_since: Number(input.poll_since) || 0,
      verified_at: Number(input.verified_at) || 0,
      // 最近一次「成功读完一个窗口」的时刻（spec 0068）：判断缺口时用它，
      // 不用 poll_since——后者是消息时间，安静群会一直显得「落后」。
      // 老数据没有这个字段，用 last_sync 播种，升级后不额外记一轮假缺口。
      read_at: Number(input.read_at) || Number(input.last_sync) || 0,
      // 「见过」环：流与对账会重读重叠区间，按 msg_id 去重。
      seen: Array.isArray(input.seen)
        ? input.seen.map(String).filter(Boolean).slice(0, SEEN_LIMIT) : [],
      gap: normalizeGap(input.gap),
    };
    // 固定到已有 DSH 会话（spec 0099）：没有会话时不能处于固定态。
    chat.session_pinned = input.session_pinned === true && !!chat.dsh_session;
    const seenIds = new Set();
    for (const m of (Array.isArray(input.recent) ? input.recent : [])) {
      if (!m || !m.msg_id || seenIds.has(m.msg_id)) continue;
      seenIds.add(m.msg_id);
      const msg = normalizeMessage(m);
      // 写盘只存了飞书跳转位置（spec 0076）：读回时按会话重建完整链接。
      if (!msg.app_link && platform === "feishu" && Number(m.app_pos) > 0) {
        msg.app_link = feishuMessageLink(chatId, Number(m.app_pos));
      }
      chat.recent.push(msg);
    }
    chat.recent = trimRecent(chat.recent);
    // 旧 state 没有 seen 环：用 recent 里的消息 ID 播种，保证「触发过的消息」有记录。
    if (!chat.seen.length) {
      chat.seen = chat.recent.map((m) => String(m.msg_id)).filter(Boolean).slice(0, SEEN_LIMIT);
    }
    return chat;
  }

  get chatMap() {
    return this.data.chats;
  }

  getChat(platform, chatId) {
    return this.data.chats[chatKey(platform, chatId)] || null;
  }

  /** 值班单点发送方式："" 表示还没设过，首次加入值守时取默认；draft / auto 是显式值。 */
  setChatSendMode(platform, chatId, mode) {
    if (!SEND_MODES.includes(mode)) return { ok: false, reason: "bad_mode" };
    const chat = this.getChat(platform, chatId);
    if (!chat) return { ok: false, reason: "not_found" };
    chat.send_mode = mode;
    return { ok: true, chat };
  }

  ensureChat(platform, chatId, { name, kind, target = false } = {}) {
    const key = chatKey(platform, chatId);
    let chat = this.data.chats[key];
    if (!chat) {
      const nextKind = kind === "group" ? "group" : "p2p";
      chat = this.normalizeChat({
        platform, chat_id: chatId,
        name: target ? this.uniqueName(platform, name || chatId, chatId) : (name || chatId),
        kind: nextKind, target, watching: false,
        timer: nextKind === "group" ? -1 : 0,
        added_at: Date.now() / 1000,
      });
      this.data.chats[key] = chat;
      return chat;
    }
    if (name) {
      const desired = target ? this.uniqueName(platform, name, chatId) : String(name);
      if (desired && desired !== chat.name) chat.name = desired;
    }
    if (kind) {
      const nextKind = kind === "group" ? "group" : "p2p";
      // kind 是会话的根本属性，被平台元数据纠正时不动用户选的关注程度
      //（三态在两种 kind 下同名同义）；但要保证「已经盯上」的会话不会因为
      // 被认成群就停在 timer!=1——群只有 timer=1 才进轮询，否则会静默不再拉。
      if (nextKind !== chat.kind) {
        chat.kind = nextKind;
        if (nextKind === "group" && chat.watching && Number(chat.timer) !== 1) chat.timer = 1;
      }
    }
    if (target) chat.target = true;
    return chat;
  }

  uniqueName(platform, desired, chatId) {
    const base = String(desired || chatId || "服务对象").trim() || chatId;
    const taken = new Set(
      Object.values(this.data.chats)
        .filter((c) => c.platform === platform && c.chat_id !== chatId)
        .map((c) => c.name),
    );
    if (!taken.has(base)) return base;
    let i = 2;
    while (taken.has(`${base} (${i})`)) i += 1;
    return `${base} (${i})`;
  }

  listChats({ watchedOnly = false } = {}) {
    return Object.values(this.data.chats)
      .filter((c) => !watchedOnly || c.watching)
      .sort((a, b) => (Number(b.watching) - Number(a.watching)) ||
        ((b.last_epoch || 0) - (a.last_epoch || 0)));
  }

  serviceChats() {
    return this.listChats().filter((c) => c.watching && !c.blocked);
  }

  pendingMessages(chat, limit = RECENT_LIMIT) {
    return (chat?.recent || [])
      .filter((m) => isPendingMessage(m, chat))
      .sort((a, b) => (a.ts_epoch - b.ts_epoch))
      .slice(-Math.max(1, limit));
  }

  pendingCount(chat) {
    return (chat?.recent || []).filter((m) => isPendingMessage(m, chat)).length;
  }

  counts() {
    const out = { unread: 0, todo: 0, unread_dm: 0, unread_mention: 0 };
    for (const chat of Object.values(this.data.chats)) {
      if (chat.blocked) continue;
      for (const m of chat.recent) {
        if (!isPendingMessage(m, chat)) continue;
        if (m.state === "new") {
          out.unread += 1;
          if (m.kind === "dm") out.unread_dm += 1;
          if (m.kind === "mention") out.unread_mention += 1;
        }
        if (m.state === "new" || m.state === "opened") out.todo += 1;
      }
    }
    return out;
  }

  setMessageState(platform, msgId, state, chatId = "") {
    const wanted = chatId ? [this.getChat(platform, chatId)].filter(Boolean) : this.listChats();
    for (const chat of wanted) {
      const m = chat.recent.find((x) => x.msg_id === msgId);
      if (!m) continue;
      m.state = state;
      if (state === "replied" || state === "ignored") {
        m.content = "";
        m.reply_to = "";
        m.quote = null;
      }
      this.save();
      return { ok: true, chat, message: m };
    }
    return { ok: false, reason: "not_cached" };
  }

  markEarlierReplied(chat, epoch) {
    let n = 0;
    for (const m of chat.recent) {
      // 只收口已经给过 agent 的行：没投递过的命中必须先给一次（spec 0065）。
      if (!(Number(m.delivered_at) > 0)) continue;
      if (m.ts_epoch >= epoch) continue;
      if (!(m.kind === "dm" || m.kind === "mention" || m.kind === "service")) continue;
      if (!(m.state === "new" || m.state === "opened")) continue;
      m.state = "replied";
      m.skip = "you-replied";
      m.content = "";
      m.reply_to = "";
      m.quote = null;
      n += 1;
    }
    return n;
  }

  /**
   * 待投集合：命中类、还没给过 agent 的行。投递与「本轮扫到什么」彻底解耦，
   * 晚发现的命中 / 失败重试 / 对账补回都走这一个集合（spec 0065）。
   */
  pendingUndelivered(chat, limit = 30) {
    const kinds = new Set(["dm", "mention", "service", "cmd"]);
    if (chat && chat.kind === "group" && chat.wake_mode === "all") kinds.add("fyi");
    const rows = (chat?.recent || []).filter((m) => m && !m.delivered_at &&
      (m.state === "new" || m.state === "opened") && kinds.has(m.kind));
    // 新消息优先：别让窗口外的旧积压把刚到的命中挤出批次。limit=0 表示全部。
    rows.sort((a, b) => (b.ts_epoch - a.ts_epoch) ||
      String(b.msg_id).localeCompare(String(a.msg_id)));
    const n = Number(limit);
    return n > 0 ? rows.slice(0, n) : rows;
  }

  /**
   * 触发时间窗外还没投递的命中：不叫醒、不建会话，改成「超时间窗」留档（spec 0065）。
   * 只处理还没投递的行；已投递的按原状态等 agent 收口。
   */
  expireOutOfWindow(chat, at, windowSec) {
    const floor = Number(at) - Number(windowSec);
    let n = 0;
    for (const m of chat?.recent || []) {
      if (!m || m.delivered_at) continue;
      if (!(m.state === "new" || m.state === "opened")) continue;
      if ((Number(m.ts_epoch) || 0) >= floor) continue;
      // 正文保留（spec 0094）：过期只表示「不再自动叫醒」，不表示「当作没发生」。
      // 面板要能看见漏了什么、漏在哪个会话，人才能手动补。
      m.state = "ignored";
      m.skip = "out-of-window";
      m.missed_at = Number(at) || Date.now() / 1000;
      n += 1;
    }
    return n;
  }

  /** 投递成功才落标记：失败不写，下一轮自然重试。 */
  markDelivered(chat, ids, at = Date.now() / 1000) {
    const want = new Set((Array.isArray(ids) ? ids : []).map(String).filter(Boolean));
    if (!chat || !want.size) return 0;
    let n = 0;
    for (const m of chat.recent || []) {
      if (!want.has(String(m.msg_id)) || m.delivered_at) continue;
      m.delivered_at = Number(at) || Date.now() / 1000;
      n += 1;
    }
    return n;
  }

  /** 「见过」环：流 / 对账重读重叠区间时按 msg_id 去重，不重复投递。 */
  markSeen(chat, ids) {
    if (!chat) return 0;
    const next = (chat.seen || []).slice();
    const have = new Set(next);
    let n = 0;
    for (const id of (Array.isArray(ids) ? ids : [])) {
      const v = String(id || "");
      if (!v || have.has(v)) continue;
      have.add(v);
      next.unshift(v);
      n += 1;
    }
    chat.seen = next.slice(0, SEEN_LIMIT);
    return n;
  }

  hasSeen(chat, id) {
    const v = String(id || "");
    return !!v && (chat?.seen || []).includes(v);
  }

  mergeRecent(chat, messages) {
    const byId = new Map(chat.recent.map((m) => [m.msg_id, m]));
    for (const raw of messages) {
      if (!raw || !raw.msg_id) continue;
      const id = String(raw.msg_id);
      const next = normalizeMessage(raw);
      const cur = byId.get(id);
      if (!cur) {
        byId.set(id, next);
        continue;
      }
      // 已有指针只补空着的媒体元数据，不回退 state/content 的判定。
      if (!cur.msg_type && next.msg_type) cur.msg_type = next.msg_type;
      if (!cur.app_link && next.app_link) cur.app_link = next.app_link;
      if (!cur.media_id && next.media_id) cur.media_id = next.media_id;
      if (!cur.reply_to && next.reply_to) cur.reply_to = next.reply_to;
      if (!cur.quote && next.quote) cur.quote = next.quote;
      if ((!cur.media_paths || !cur.media_paths.length) && next.media_paths.length) {
        cur.media_paths = next.media_paths;
      }
    }
    chat.recent = trimRecent([...byId.values()]);
    return chat.recent;
  }

  /**
   * 清掉 recent.media_paths 里已经不存在的文件（媒体清理/用户手删之后）。
   * 不传 paths 就检查全部；返回是否有改动。
   */
  pruneMediaPaths(paths = null) {
    const wanted = paths ? new Set(paths) : null;
    let changed = false;
    for (const chat of Object.values(this.data.chats)) {
      for (const m of chat.recent) {
        const list = Array.isArray(m.media_paths) ? m.media_paths : [];
        if (!list.length) continue;
        const kept = list.filter((p) => {
          if (wanted && !wanted.has(p)) return true;
          try { return fs.existsSync(p); } catch { return false; }
        });
        if (kept.length !== list.length) {
          m.media_paths = kept;
          changed = true;
        }
      }
    }
    if (changed) this.save();
    return changed;
  }

  inboxGroups(kind = "todo", limit = 40, preview = 3) {
    const groups = [];
    for (const chat of Object.values(this.data.chats)) {
      if (chat.blocked) continue;
      const matches = (chat.recent || []).filter((m) => messageMatches(m, kind));
      if (!matches.length) continue;
      const latestFirst = matches.slice().sort((a, b) => (b.ts_epoch - a.ts_epoch));
      const last = latestFirst[0];
      groups.push({
        platform: chat.platform,
        chat_id: chat.chat_id,
        chat_name: chat.name || chat.chat_id,
        chat_kind: chat.kind,
        chat_mode: "monitor",
        count: matches.length,
        unread: matches.filter((m) => m.state === "new").length,
        last_epoch: last.ts_epoch || 0,
        ts: last.ts || "",
        msg_id: last.msg_id || "",
        sender_name: last.sender_name || "",
        content: last.content || "",
        msg_type: last.msg_type || "",
        app_link: last.app_link || "",
        kinds: [...new Set(matches.map((m) => m.kind))],
        preview: latestFirst.slice(0, preview).map((m) => ({ ...m })),
      });
    }
    groups.sort((a, b) => (b.last_epoch - a.last_epoch));
    return groups.slice(0, Math.max(1, Math.min(limit, 200)));
  }

  inboxRows(kind = "all", limit = 60) {
    const rows = [];
    for (const chat of Object.values(this.data.chats)) {
      if (chat.blocked) continue;
      for (const m of chat.recent) {
        if (!messageMatches(m, kind)) continue;
        rows.push({
          ...m,
          chat_name: chat.name || chat.chat_id,
          chat_kind: chat.kind,
          chat_mode: "monitor",
        });
      }
    }
    rows.sort((a, b) => (b.ts_epoch - a.ts_epoch));
    return rows.slice(0, Math.max(1, limit));
  }

  threadLocal(platform, chatId, limit = 30) {
    const chat = this.getChat(platform, chatId);
    if (!chat) return [];
    return chat.recent.slice().sort((a, b) => (a.ts_epoch - b.ts_epoch)).slice(-Math.max(1, limit));
  }

  ignoreUnwatched() {
    let n = 0;
    for (const chat of Object.values(this.data.chats)) {
      if (chat.watching) continue;
      for (const m of chat.recent) {
        if (!(m.kind === "dm" || m.kind === "mention" || m.kind === "service")) continue;
        if (!(m.state === "new" || m.state === "opened")) continue;
        m.state = "ignored";
        m.content = "";
        m.reply_to = "";
        m.quote = null;
        n += 1;
      }
    }
    if (n) this.save();
    return n;
  }

  deleteChat(platform, chatId) {
    const key = chatKey(platform, chatId);
    const chat = this.data.chats[key] || null;
    if (chat) delete this.data.chats[key];
    this.save();
    return chat;
  }

  /**
   * 换会话绑定。清空时可选记原因，供面板说明「为什么换了一个会话」：
   * idle / manual / workspace / missing。
   * 保温结果属于会话：换会话时一并归零，别让新会话显示上一个会话的「上次保温」。
   */
  setSession(chat, sessionId, resetReason = "") {
    const sid = String(sessionId || "");
    const prev = String(chat.dsh_session || "");
    if (sid !== prev) {
      if (!sid && resetReason) {
        chat.last_reset = { at: Date.now() / 1000, reason: String(resetReason) };
      }
      chat.dsh_session = sid;
      chat.session_bound_at = sid ? Date.now() / 1000 : 0;
      chat.session_turns = 0;
      chat.prompt_session = "";
      chat.last_warm_at = 0;
      chat.last_warm_ok = null;
      try { this.onSessionChange?.(prev, sid); } catch { /* noop */ }
    }
    this.save();
  }

  bumpTurn(chat, ok, reason = "") {
    chat.wake.active = false;
    chat.wake.failed = !ok;
    chat.wake.turn_id = "";
    chat.last_turn = { ok: !!ok, reason: ok ? "" : (reason || ""), at: Date.now() / 1000 };
    if (ok) chat.session_turns = (chat.session_turns || 0) + 1;
    if (!ok && reason) chat.last_error = reason;
    this.save();
  }
}

export function chatKey(platform, chatId) {
  return `${platform}:${chatId}`;
}

/**
 * 一条消息算不算「待回」。待回口径一处定义：
 * 私聊/点名/服务消息，以及全量模式群里的非点名消息。
 */
export function isPendingMessage(m, chat = null) {
  if (!m) return false;
  if (!(m.state === "new" || m.state === "opened")) return false;
  if (m.kind === "dm" || m.kind === "mention" || m.kind === "service") return true;
  return !!chat && chat.kind === "group" && chat.wake_mode === "all" && m.kind === "fyi";
}

export function messageMatches(m, kind) {
  if (kind === "dm") return m.kind === "dm";
  if (kind === "mention") return m.kind === "mention";
  if (kind === "service") return m.kind === "service";
  if (kind === "todo") return (m.kind === "dm" || m.kind === "mention" || m.kind === "service") &&
    (m.state === "new" || m.state === "opened");
  if (kind === "unread") return (m.kind === "dm" || m.kind === "mention" || m.kind === "service") &&
    m.state === "new";
  return true;
}
