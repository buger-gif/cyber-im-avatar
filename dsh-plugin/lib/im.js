/**
 * im.js — 平台 CLI 适配层（飞书 / 企业微信）。
 *
 * 只做四件事：拉消息、列会话、搜人/搜群、以本人身份发消息、查身份。
 * 平台差异只落在命令模板 + 字段候选路径；上层轮询不含平台分支。
 * 直接 spawn 平台 CLI，不经过 Python，也不读消息正文以外的任何密钥。
 */
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileP = promisify(execFile);

export const ENV_DIR = process.env.IM_STANDIN_DIR || path.join(os.homedir(), ".im-standin");
export const ENV_PATH = path.join(ENV_DIR, "env.json");

export const PLATFORM_META = {
  feishu: { label: "飞书", short: "飞", color: "#3370FF" },
  wecom: { label: "企业微信", short: "企", color: "#07C160" },
  dingtalk: { label: "钉钉", short: "钉", color: "#1890FF" },
};

/**
 * 插件壳主动取回的媒体类型。只有这里列出的类型才在唤醒时下载；
 * 其余类型在 prompt 里标“未适配，可用 CLI 取”。sticker 单独处理：不下载。
 */
export const MEDIA_ADAPTERS = {
  feishu: { types: ["image", "file", "audio", "media", "post"] },
  wecom: { types: ["image", "file", "voice", "video"] },
  dingtalk: { types: ["image", "file", "audio", "voice", "video"] },
};

const PLACEHOLDER = {
  sticker: "[表情]", image: "[图片]", file: "[文件]", audio: "[语音]", media: "[视频]",
  post: "[富文本]", interactive: "[卡片]", share_chat: "[群名片]", share_user: "[个人名片]",
  system: "[系统消息]", merge_forward: "[合并转发]", location: "[位置]",
};
export const MEDIA_LABELS = PLACEHOLDER;

/** 引用消息（spec 0053）：正文与结果都只在本机内存/state 里，截断只是防状态膨胀。 */
const QUOTE_BODY_MAX = 800;
const QUOTE_CACHE_OK_SEC = 30 * 60;
const QUOTE_CACHE_FAIL_SEC = 2 * 60;
const QUOTE_CACHE_MAX = 500;

/**
 * 命中回执的表情类型。飞书 emoji_type 区分大小写，`Get` 就是客户端里的
 * 「收到 / get」那个点击表情；不传时 Adapter/IM 都回落到它。
 */
export const ACK_EMOJI = "Get";

export const ADAPTERS = {
  feishu: {
    cli: "lark-cli",
    cmd_whoami: ["auth", "status"],
    f_self_id: [["identities", "user", "openId"]],
    f_self_name: [["identities", "user", "userName"]],
    f_token_status: [["identities", "user", "tokenStatus"]],
    cmd_list: ["im", "+chat-messages-list", "--chat-id", "{chat_id}",
      "--order", "desc", "--limit", "{limit}", "--as", "user"],
    cmd_list_user: ["im", "+chat-messages-list", "--user-id", "{chat_id}",
      "--order", "desc", "--limit", "{limit}", "--as", "user"],
    cmd_chats: ["im", "+chat-list", "--as", "user", "--types", "p2p,group",
      "--sort", "active_time", "--page-size", "{limit}"],
    cmd_send: ["im", "+messages-send", "--chat-id", "{chat_id}",
      "--msg-type", "text", "--text", "{text}", "--as", "user"],
    cmd_send_user: ["im", "+messages-send", "--user-id", "{chat_id}",
      "--msg-type", "text", "--text", "{text}", "--as", "user"],
    // 私聊进度卡（spec 0052）：本人身份发 Card 2.0，再用同一身份 patch。
    cmd_send_card: ["im", "+messages-send", "--chat-id", "{chat_id}",
      "--msg-type", "interactive", "--content", "{content}", "--as", "user"],
    cmd_send_card_user: ["im", "+messages-send", "--user-id", "{chat_id}",
      "--msg-type", "interactive", "--content", "{content}", "--as", "user"],
    cmd_patch_card: ["im", "messages", "patch", "--message-id", "{msg_id}",
      "--data", "{data}", "--as", "user"],
    // 进度卡发信后撤回；只对插件自己记录的卡片消息 ID 调用。
    cmd_recall_card: ["im", "messages", "delete", "--message-id", "{msg_id}", "--as", "user", "--yes"],
    // 表情回执走原生 API（没有 + 快捷命令）；--params/--data 是 lark-cli 的原始入参形状。
    cmd_reaction: ["im", "reactions", "create",
      "--params", "{\"message_id\":\"{msg_id}\"}",
      "--data", "{\"reaction_type\":{\"emoji_type\":\"{emoji}\"}}",
      "--as", "user"],
    cmd_media_download: ["im", "+messages-resources-download", "--message-id", "{msg_id}",
      "--file-key", "{key}", "--type", "{type}", "--output", "{output}", "--as", "user"],
    cmd_mget: ["im", "+messages-mget", "--message-ids", "{msg_id}",
      "--download-resources", "--as", "user"],
    cmd_search: ["contact", "+search-user", "--query", "{q}", "--as", "user"],
    // 按精确 ID 反查（spec 0091）：已知 open_id 拿真名与 p2p_chat_id；会话元数据用来校验 chat_mode。
    cmd_user_by_ids: ["contact", "+search-user", "--user-ids", "{ids}", "--as", "user"],
    cmd_chat_get: ["im", "chats", "get", "--chat-id", "{chat_id}", "--as", "user"],
    cmd_chat_search: ["im", "+chat-search", "--as", "user", "--query", "{q}",
      "--page-size", "{limit}"],
    // 账号级消息流（spec 0065）：不传 query，只给时间窗 + 会话列表，返回这些会话的全部新消息。
    cmd_search_messages: ["im", "+messages-search", "--as", "user",
      "--start", "{start}", "--end", "{end}",
      "--page-size", "50", "--page-limit", "{page_limit}",
      "--page-all", "--no-reactions", "--format", "json"],
    // 时间窗读（慢车道对账 / 流失败降级）：完整与否由 meta.pagination.complete 回答。
    cmd_list_since: ["im", "+chat-messages-list", "--chat-id", "{chat_id}",
      "--order", "desc", "--page-size", "50", "--page-all", "--page-limit", "{page_limit}",
      "--start", "{start}", "--end", "{end}", "--no-reactions", "--as", "user"],
    cmd_list_since_user: ["im", "+chat-messages-list", "--user-id", "{chat_id}",
      "--order", "desc", "--page-size", "50", "--page-all", "--page-limit", "{page_limit}",
      "--start", "{start}", "--end", "{end}", "--no-reactions", "--as", "user"],
    cmd_at_me: ["im", "+messages-search", "--is-at-me",
      "--start", "{start}", "--end", "{end}", "--page-all", "--page-limit", "20",
      "--no-reactions", "--format", "json"],
    // 本人 @ 自己的启动指令：跨群 / 私聊搜，只查本人发送且 @ 本人的消息。
    cmd_self_mentions: ["im", "+messages-search", "--as", "user",
      "--sender", "{sender}", "--at-chatter-ids", "{sender}",
      "--start", "{start}", "--end", "{end}", "--page-size", "50",
      "--no-reactions", "--format", "json"],
    cmd_chat_members: ["im", "+chat-members-list", "--chat-id", "{chat_id}",
      "--member-types", "user", "--page-all", "--format", "json"],
    // 引用消息（spec 0053）：列表只给被引用消息 ID，正文要单独 mget；
    // 不能复用带 --download-resources 的 cmd_mget，取引用不该顺带下载媒体。
    cmd_mget_quote: ["im", "+messages-mget", "--message-ids", "{msg_id}", "--as", "user"],
    f_at_messages: [["data", "messages"]],
    f_at_chat_name: [["chat_name"], ["chat", "name"]],
    f_at_chat_type: [["chat_type"], ["chat", "type"]],
    f_at_members: [["data", "users"], ["data", "items"], ["users"], ["items"]],
    f_at_truncations: [["data", "truncations"], ["truncations"]],
    f_items: [["data", "messages"], ["data", "items"], ["messages"], ["items"]],
    f_complete: [["meta", "pagination", "complete"]],
    f_search_has_more: [["data", "has_more"], ["has_more"]],
    f_total: [["data", "total"], ["total"]],
    f_chats: [["data", "chats"], ["chats"]],
    f_msg_id: [["message_id"]],
    f_sender: [["sender", "id"]],
    f_sender_name: [["sender", "name"]],
    f_content: [["content"], ["body", "content"]],
    f_time: [["create_time"], ["create_at"]],
    f_type: [["msg_type"]],
    f_mentions: [["mentions"]],
    f_app_link: [["message_app_link"], ["app_link"]],
    f_reply_to: [["reply_to"], ["parent_id"], ["root_id"]],
    f_media_id: [["media_id"]],
    f_chat_name: [["name"]],
    f_chat_mode: [["chat_mode"]],
    order: "desc",
  },
  wecom: {
    cli: "wecom-cli",
    min_version: "1.3.4",
    cmd_version: ["--version"],
    cmd_whoami: ["auth", "show"],
    self_id_regex: /Bot ID:\s*(\S+)/,
    cmd_list: ["chat", "messages", "list", "--chat-id", "{chat_id}",
      "--begin-time", "{begin_time}", "--end-time", "{end_time}"],
    // 消息媒体必须走 files get；media download 是上传后媒体，--output 写的是响应体。
    cmd_media: ["message", "files", "get", "--media-id", "{media_id}",
      "--output-dir", "{output_dir}"],
    cmd_send: ["message", "send", "--chat-id", "{chat_id}",
      "--msg-type", "text", "--text", "{text}"],
    cmd_chats: ["chat", "groups", "list", "--begin-time", "{begin_time}",
      "--end-time", "{end_time}"],
    f_chats: [["chats"], ["data", "chats"]],
    f_chat_id: [["chat_id"]],
    f_chat_name: [["chat_name"], ["name"]],
    cmd_search: ["contact", "users", "search", "--keywords", "{q}"],
    f_items: [["messages"], ["data", "messages"]],
    f_count: [["messages_count"], ["data", "messages_count"]],
    f_has_more: [["has_more"], ["data", "has_more"]],
    f_next_cursor: [["next_cursor"], ["data", "next_cursor"]],
    f_msg_id_compose: [["send_time"], ["userid"], ["text", "content"]],
    f_sender: [["userid"], ["sender"], ["from", "userid"]],
    f_sender_name: [["user_name"], ["sender_name"]],
    f_content: [["text", "content"], ["content"]],
    f_time: [["send_time"], ["create_time"]],
    f_type: [["msg_type"]],
    f_media_id: [["media_id"], ["image", "media_id"], ["file", "media_id"],
      ["voice", "media_id"], ["video", "media_id"]],
    f_media_file_path: [["media_item", "file_path"], ["file_path"]],
    f_media_file_name: [["media_item", "file_name"], ["file_name"]],
    f_media_type: [["media_item", "media_type"], ["media_type"]],
    f_media_content: [["media_item", "content"], ["content"]],
    f_chat_name: [["chat_name"]],
    f_chat_mode: [["chat_type"]],
    order: "asc",
    lookback_min: 120,
  },
  dingtalk: {
    cli: "dws",
    min_version: "1.0.70",
    cmd_version: ["version"],
    // profile list 未登录时返回空数组，必须把「拿不到 ID」当未登录，不能吃缓存。
    cmd_whoami: ["profile", "list"],
    // 本人 userId 与消息 senderId（openDingTalkId）可能是两个值；get-self 优先，
    // 拿不到再用通讯录搜索按 userId 匹配。两条都只读、不需要用户确认。
    cmd_self: ["contact", "user", "get-self"],
    cmd_self_get: ["contact", "user", "get", "--ids", "{self}"],
    f_self_id: [["profiles", 0, "userId"], ["data", "profiles", 0, "userId"],
      ["current", "userId"]],
    f_self_name: [["profiles", 0, "name"], ["profiles", 0, "nick"], ["current", "name"]],
    f_self_open_id: [["openDingTalkId"], ["openDingTalkID"], ["open_id"],
      ["data", "openDingTalkId"], ["result", "openDingTalkId"],
      ["result", 0, "openDingTalkId"], ["data", 0, "openDingTalkId"],
      ["profile", "openDingTalkId"], ["user", "openDingTalkId"]],
    require_fresh_self: true,
    // 钉钉消息 senderId 可能是 openDingTalkId；拿不到就无法安全判定本人，宁可暂停。
    require_dual_id: true,
    cmd_list: ["chat", "+chat-messages", "--group", "{chat_id}", "--limit", "{limit}"],
    cmd_list_user: ["chat", "+chat-messages", "--user", "{chat_id}", "--limit", "{limit}"],
    cmd_list_open: ["chat", "+chat-messages", "--open-dingtalk-id", "{chat_id}",
      "--limit", "{limit}"],
    cmd_list_since: ["chat", "+chat-messages", "--group", "{chat_id}",
      "--start", "{start}", "--end", "{end}", "--order", "desc",
      "--page-all", "--page-limit", "{page_limit}"],
    cmd_list_since_user: ["chat", "+chat-messages", "--user", "{chat_id}",
      "--start", "{start}", "--end", "{end}", "--order", "desc",
      "--page-all", "--page-limit", "{page_limit}"],
    cmd_list_since_open: ["chat", "+chat-messages", "--open-dingtalk-id", "{chat_id}",
      "--start", "{start}", "--end", "{end}", "--order", "desc",
      "--page-all", "--page-limit", "{page_limit}"],
    cmd_chats: ["chat", "+chat-list", "--types", "group,p2p", "--page-size", "{limit}"],
    f_chats: [["chats"], ["data", "chats"], ["data", "conversations"], ["conversations"],
      ["items"]],
    f_chat_id: [["openConversationId"], ["conversationId"], ["chat_id"]],
    f_chat_name: [["name"], ["title"], ["conversationTitle"]],
    f_chat_mode: [["conversationType"], ["type"], ["chat_type"]],
    cmd_chat_members: ["chat", "+chat-members-list", "--conversation-id", "{chat_id}",
      "--member-types", "user", "--format", "json"],
    cmd_at_me: ["chat", "+at-me", "--days", "{days}", "--page-all",
      "--limit", "50", "--page-limit", "20", "--format", "json"],
    // 本人 @ 自己的启动指令：服务端先收窄，调用方仍按关键词与 mention 复核。
    cmd_self_mentions: ["chat", "+search-msg", "--senders", "{sender}",
      "--at-ids", "{sender}", "--start", "{start}", "--end", "{end}",
      "--page-all", "--page-size", "50", "--no-reactions", "--format", "json"],
    // 账号级流：按值守会话收窄，不能直接用 message list-all 拉全部可见会话。
    cmd_search_messages: ["chat", "+search-msg", "--start", "{start}", "--end", "{end}",
      "--page-all", "--page-size", "50", "--page-limit", "{page_limit}",
      "--no-reactions", "--format", "json"],
    cmd_mget: ["chat", "+messages-mget", "--msg-ids", "{msg_id}",
      "--download-resources", "--no-threads", "--output-dir", ".", "--format", "json"],
    cmd_reaction: ["chat", "+messages-add-emoji", "--conversation-id", "{chat_id}",
      "--msg-id", "{msg_id}", "--emoji", "{emoji}", "--format", "json"],
    cmd_search: ["contact", "user", "search", "--query", "{q}"],
    f_search_items: [["result"], ["users"], ["data", "result"], ["data", "users"]],
    f_search_id: [["userId"], ["userid"], ["openDingTalkId"]],
    f_search_open_id: [["openDingTalkId"], ["openId"], ["open_id"]],
    f_search_name: [["name"], ["nick"], ["displayName"]],
    // 钉钉单聊按 userId 读，会话列表里拿到的 conversationId 才走 --group。
    f_search_chat: [["userId"], ["userid"]],
    cmd_chat_search: ["chat", "+chat-search", "--query", "{q}"],
    f_search_chats: [["chats"], ["conversations"], ["data", "conversations"],
      ["result"], ["items"]],
    cmd_send: ["chat", "+messages-send", "--as", "user", "--chat-id", "{chat_id}",
      "--text", "{text}"],
    cmd_send_user: ["chat", "+messages-send", "--as", "user", "--user", "{chat_id}",
      "--text", "{text}"],
    cmd_send_open: ["chat", "+messages-send", "--as", "user",
      "--open-dingtalk-id", "{chat_id}", "--text", "{text}"],
    f_items: [["messages"], ["data", "messages"], ["result", "messages"]],
    f_complete: [["complete"], ["data", "complete"]],
    f_msg_id: [["messageId"], ["openMessageId"], ["msgId"], ["message_id"], ["id"]],
    f_sender: [["senderId"], ["sender", "userId"], ["sender", "id"], ["sender"]],
    f_sender_name: [["senderName"], ["sender", "name"], ["sender"]],
    f_content: [["text", "content"], ["text"], ["content"]],
    f_time: [["createTime"], ["sendTime"], ["create_time"]],
    f_type: [["messageType"], ["msgType"], ["msgtype"], ["type"]],
    f_mentions: [["mentions"], ["atUsers"]],
    f_quote: [["quotedMessage"], ["quote"]],
    f_at_messages: [["messages"], ["data", "messages"], ["result", "messages"]],
    f_at_chat_id: [["conversationId"], ["openConversationId"], ["chatId"], ["chat_id"]],
    f_at_chat_name: [["conversationTitle"], ["chatName"], ["conversationName"],
      ["chat_name"]],
    f_at_chat_type: [["conversationType"], ["chatType"], ["chat_type"]],
    f_member_count: [["counts", "users"], ["data", "counts", "users"]],
    f_member_complete: [["buckets", "users", "complete"],
      ["data", "buckets", "users", "complete"]],
    f_stream_complete: [["complete"], ["data", "complete"]],
    f_search_has_more: [["hasMore"], ["data", "hasMore"]],
    f_total: [["total"], ["data", "total"]],
    f_resources: [["resourceRefs"], ["resources"]],
    order: "desc",
  },
};

export function loadEnv() {
  try { return JSON.parse(fs.readFileSync(ENV_PATH, "utf8")); } catch { return {}; }
}

export function dig(obj, paths) {
  if (!paths) return undefined;
  const list = Array.isArray(paths) && (Array.isArray(paths[0]) || typeof paths[0] === "string")
    ? paths : [paths];
  for (const p of list) {
    const keys = Array.isArray(p) ? p : [p];
    let cur = obj;
    let ok = true;
    for (const k of keys) {
      if (cur && typeof cur === "object" && !Array.isArray(cur) && k in cur) cur = cur[k];
      else if (Array.isArray(cur) && Number.isInteger(k) && k >= -cur.length && k < cur.length) cur = cur[k];
      else { ok = false; break; }
    }
    if (ok && cur !== undefined) return cur;
  }
  return undefined;
}

/** 名称字段只接受字符串；对象型 sender 不能变成 "[object Object]"。 */
function textOf(value) {
  return typeof value === "string" ? value : (typeof value === "number" ? String(value) : "");
}

export function redact(value, limit = 600) {
  let s = value == null ? "" : String(value);
  s = s.replace(/(token|secret|api[_-]?key|password)["']?\s*[:=]\s*["']?[\w\-./+]{8,}/gi, "$1=***");
  s = s.replace(/sk-[A-Za-z0-9_\-]{8,}/g, "sk-***");
  // 错误原文里的会话 / 用户 ID 打码：面板与日志只留定位用的头尾。
  s = s.replace(/\b(oc|ou|om)_([0-9a-z]{6})[0-9a-z]+([0-9a-z]{4})\b/gi, "$1_$2…$3");
  s = s.replace(/\b(aib[A-Za-z0-9_-]{6})[A-Za-z0-9_-]+/g, "$1…");
  s = s.replace(/\b(cidr[A-Za-z0-9_+/=-]{4})[A-Za-z0-9_+/=-]{12,}/g, "$1…");
  s = s.replace(/\b(wo[A-Za-z0-9_-]{4})[A-Za-z0-9_-]{8,}\b/g, "$1…");
  return s.slice(0, limit);
}

const NET_ERROR_RE = /timeout|timed out|dial tcp|connection reset|connection refused|no such host|tls handshake|context deadline exceeded|\btransport\b|network is unreachable|i\/o timeout/i;
const AUTH_ERROR_CODES = new Set([99991663, 99991664, 99991668]);
const PERM_ERROR_RE = /permission|scope|forbidden|权限|not authorized to/i;

function cleanCause(text, limit = 120) {
  let s = String(text || "");
  s = s.replace(/https?:\/\/[^\s<>"')\]\\]+/gi, "<URL>");
  s = s.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
  return redact(s, 1000).slice(0, limit);
}

/**
 * CLI 错误输出 → { kind, summary }。kind: network / auth / permission / schema / api / other。
 * 只认结构化 error.type 与明确的超时关键字；判断用于重试与面板展示，不猜。
 */
export function describeCliError(raw) {
  const s = String(raw || "");
  if (s.includes("SCHEMA_MISMATCH")) {
    return { kind: "schema", summary: `字段漂移：${cleanCause(s.replace("SCHEMA_MISMATCH", ""))}` };
  }
  const json = firstJson(s);
  const err = json && typeof json === "object" && json.error && typeof json.error === "object"
    ? json.error : {};
  const type = String(err.type || "").toLowerCase();
  const subtype = String(err.subtype || "").toLowerCase();
  const msg = String(err.message || "");
  const code = Number(err.code) || 0;
  const low = `${type} ${subtype} ${msg || s}`;
  let kind = "other";
  let head = "拉取失败";
  if (type === "network" || NET_ERROR_RE.test(low)) {
    kind = "network";
    head = "网络传输失败";
  } else if (type === "auth" || AUTH_ERROR_CODES.has(code)
    || /token invalid|token expired|unauthorized|未登录/i.test(low)) {
    kind = "auth";
    head = "授权已失效";
  } else if (PERM_ERROR_RE.test(low)) {
    kind = "permission";
    head = "缺少权限";
  } else if (code) {
    kind = "api";
    head = `接口报错 ${code}`;
  }
  const cause = cleanCause(msg || s);
  return { kind, summary: cause ? `${head}：${cause}` : head };
}

/** 只重试传输层抖动；授权 / 权限 / 字段漂移重试无意义。 */
export function isTransientError(kind) {
  return kind === "network";
}

function sleepMs(ms) {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

export function parseTs(value) {
  const s = String(value == null ? "" : value).trim();
  if (!s) return 0;
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(s);
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]),
      Number(m[4]), Number(m[5]), Number(m[6] || 0));
    return d.getTime() / 1000;
  }
  const n = Number(s);
  if (Number.isFinite(n) && n > 0) return n / (s.length >= 13 ? 1000 : 1);
  return 0;
}

/** 钉钉目标形态：群会话 / 单聊 openDingTalkId / 通讯录 userId。 */
export function dingtalkTarget(chatId) {
  const s = String(chatId || "");
  if (/^cidr/i.test(s)) return "group";
  if (/^Dd/i.test(s)) return "open";
  return "user";
}

/** 钉钉会话 ID 形如 cidr…=（单聊 / 群都可能是它）；其它走 --user / --open-dingtalk-id。 */
export function dingtalkIsConversation(chatId) {
  return dingtalkTarget(chatId) === "group";
}

/** 语义化版本比较（只比数字段；-rc / build 后缀忽略）。 */
export function versionAtLeast(actual, minimum) {
  const parse = (v) => String(v || "").replace(/^v/i, "").split(/[+-]/)[0]
    .split(".").map((n) => Number(n) || 0);
  const a = parse(actual);
  const b = parse(minimum);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (x !== y) return x > y;
  }
  return true;
}

function isoWithOffset(d) {
  const p = (n) => String(n).padStart(2, "0");
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const abs = Math.abs(off);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T` +
    `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` +
    `${sign}${p(Math.floor(abs / 60))}:${p(abs % 60)}`;
}

function fmtLocal(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ` +
    `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function timeWindow(lookbackMin) {
  const end = new Date();
  const begin = new Date(end.getTime() - Math.max(5, Number(lookbackMin) || 120) * 60 * 1000);
  return { begin_time: fmtLocal(begin), end_time: fmtLocal(end) };
}

export function childEnv() {
  const env = { ...process.env };
  const parts = String(env.PATH || "").split(":").filter(Boolean);
  for (const d of [path.join(os.homedir(), ".nvm/versions/node"), "/usr/local/bin", "/opt/homebrew/bin"]) {
    try { if (fs.statSync(d).isDirectory() && !parts.includes(d)) parts.push(d); } catch { /* ignore */ }
  }
  const nvm = path.join(os.homedir(), ".nvm/versions/node");
  try {
    for (const v of fs.readdirSync(nvm).sort().reverse()) {
      const b = path.join(nvm, v, "bin");
      if (fs.existsSync(b) && !parts.includes(b)) parts.push(b);
    }
  } catch { /* ignore */ }
  env.PATH = parts.join(":");
  return env;
}

function which(name) {
  for (const dir of String(process.env.PATH || "").split(":").filter(Boolean)) {
    const p = path.join(dir, name);
    try { fs.accessSync(p, fs.constants.X_OK); return p; } catch { /* next */ }
  }
  return "";
}

function firstJson(text) {
  const s = String(text || "");
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch !== "{" && ch !== "[") continue;
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let j = i; j < s.length; j += 1) {
      const c = s[j];
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') { inStr = true; continue; }
      if (c === "{" || c === "[") depth += 1;
      else if (c === "}" || c === "]") {
        depth -= 1;
        if (depth === 0) {
          try { return JSON.parse(s.slice(i, j + 1)); } catch { break; }
        }
      }
    }
  }
  return null;
}

function outline(obj, depth = 0) {
  if (Array.isArray(obj)) return obj.length && depth < 2 ? [outline(obj[0], depth + 1)] : [];
  if (obj && typeof obj === "object") {
    if (depth >= 2) return "…";
    return Object.fromEntries(Object.entries(obj).slice(0, 12).map(([k, v]) => [k, outline(v, depth + 1)]));
  }
  return typeof obj;
}

function jsonMaybe(text) {
  const s = String(text == null ? "" : text).trim();
  if (!s.startsWith("{") && !s.startsWith("[")) return null;
  try { return JSON.parse(s); } catch { return null; }
}

function walkResourceKeys(node, msgType, out) {
  if (Array.isArray(node)) {
    for (const item of node) walkResourceKeys(item, msgType, out);
    return;
  }
  if (!node || typeof node !== "object") return;
  if (typeof node.image_key === "string" && /^img_/.test(node.image_key)) {
    out.push({ key: node.image_key, type: "image", name: String(node.file_name || "") });
  }
  if (typeof node.file_key === "string" && /^file_/.test(node.file_key)) {
    const isImage = node.tag === "img" || msgType === "image";
    out.push({ key: node.file_key, type: isImage ? "image" : "file",
      name: String(node.file_name || node.fileName || "") });
  }
  for (const value of Object.values(node)) walkResourceKeys(value, msgType, out);
}

/**
 * 从消息正文里抽飞书资源键。lark-cli 可能给 JSON 字符串，也可能压平成
 * `[image: img_...]` / `<file .../>` 的标记；两种都认。解析不到时由调用方
 * 用 `+messages-mget --download-resources` 兜底。
 */
export function feishuResources(message) {
  const msgType = String(message?.msg_type || "");
  const content = message?.content;
  const found = [];
  const parsed = jsonMaybe(content);
  if (parsed) walkResourceKeys(parsed, msgType, found);
  const text = String(content == null ? "" : content);
  const seen = new Set(found.map((r) => r.key));
  const add = (key, type, name = "") => {
    if (!key || seen.has(key)) return;
    seen.add(key);
    found.push({ key, type, name });
  };
  const reImage = /(?:\[image:\s*|!\[[^\]]*\]\(|<image[^>]*key=["'])(img_[A-Za-z0-9_-]+)/g;
  let m;
  while ((m = reImage.exec(text))) add(m[1], "image");
  const reFileTag = /<file[^>]*\bkey=["'](file_[A-Za-z0-9_-]+)["'][^>]*>/g;
  while ((m = reFileTag.exec(text))) {
    const name = /\bname=["']([^"']+)["']/.exec(m[0]);
    add(m[1], "file", name ? name[1] : "");
  }
  if (!found.length && msgType === "image") {
    const img = /(img_[A-Za-z0-9_-]{5,})/.exec(text);
    if (img) add(img[1], "image");
  }
  if (!found.length && msgType === "file") {
    const file = /(file_[A-Za-z0-9_-]{5,})/.exec(text);
    if (file) add(file[1], "file");
  }
  return [...new Map(found.map((r) => [r.key, r])).values()];
}

export function mediaIdOf(platform, message) {
  if (platform === "wecom") {
    const ad = ADAPTERS.wecom;
    return String(dig(message, ad.f_media_id) || "");
  }
  return feishuResources(message).map((r) => r.key).join(",");
}

const IMAGE_EXT = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".gif": "image/gif",
};

export function imageMediaType(file) {
  return IMAGE_EXT[String(path.extname(file || "")).toLowerCase()] || "";
}

function displayContent(msgType, raw) {
  const text = String(raw == null ? "" : raw);
  if (!PLACEHOLDER[msgType] || msgType === "text" || msgType === "post") return text;
  if (msgType === "file") {
    const obj = jsonMaybe(text);
    const named = obj && typeof obj === "object" ? (obj.file_name || obj.fileName) : "";
    const tag = /\bname=["']([^"']+)["']/.exec(text);
    const name = String(named || (tag ? tag[1] : "") || "");
    return name ? `[文件: ${name}]` : PLACEHOLDER.file;
  }
  return PLACEHOLDER[msgType];
}

/** 被引用消息 ID：CLI 版本可能给字符串，也可能包成对象；认不出就当没有。 */
function messageIdOf(value) {
  if (value == null) return "";
  if (typeof value === "object") {
    return String(value.message_id || value.id || "");
  }
  return String(value);
}

/** 只留载荷/状态要用的六个字段：不把整条原始 JSON 搬进 state。 */
function quoteOf(m) {
  return {
    msg_id: String(m?.msg_id || ""),
    sender_id: String(m?.sender_id || ""),
    sender_name: String(m?.sender_name || ""),
    content: String(m?.content || "").slice(0, QUOTE_BODY_MAX),
    ts: String(m?.ts || ""),
    msg_type: String(m?.msg_type || ""),
  };
}

function groupList(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

function kindForType(msgType, key = "") {
  if (msgType === "image" || /^img_/.test(key)) return "image";
  if (msgType === "audio" || msgType === "voice") return "audio";
  if (msgType === "media" || msgType === "video") return "video";
  return "file";
}

/** 会话类型归一：钉钉 p2p 投影是 direct，飞书/企微用 p2p / group。 */
function chatKindOf(mode) {
  return /p2p|direct|single/i.test(String(mode || "")) ? "p2p" : "group";
}

function resolveInside(dir, file) {
  const p = path.isAbsolute(file) ? file : path.resolve(dir, file);
  const rel = path.relative(dir, p);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return "";
  return p;
}

function findOutput(dir, stem, savedPath) {
  if (savedPath) {
    const p = resolveInside(dir, savedPath);
    if (p && fs.existsSync(p) && fs.statSync(p).isFile()) return p;
    // CLI 可能把相对 output 落到自己的允许根（/tmp、~/files）；saved_path 指向哪就取哪。
    if (path.isAbsolute(savedPath) && fs.existsSync(savedPath) && fs.statSync(savedPath).isFile()) {
      return savedPath;
    }
  }
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return ""; }
  const hit = entries
    .filter((e) => e.isFile() && e.name.startsWith(stem))
    .map((e) => path.join(dir, e.name))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  return hit || "";
}

/** 递归列出目录里的文件（只用于找 CLI 新落盘的媒体，深度有限）。 */
function listFilesRec(dir, depth = 3) {
  const out = [];
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isFile()) out.push(p);
    else if (e.isDirectory() && depth > 0) out.push(...listFilesRec(p, depth - 1));
  }
  return out;
}


export class Adapter {
  constructor(platform, { dir = ENV_DIR } = {}) {
    if (!ADAPTERS[platform]) throw new Error(`unsupported platform: ${platform}`);
    this.platform = platform;
    this.dir = dir;
    this.env = (() => {
      try { return JSON.parse(fs.readFileSync(path.join(dir, "env.json"), "utf8")); } catch { return {}; }
    })();
    this.ad = { ...ADAPTERS[platform], ...((this.env.overrides || {})[platform] || {}) };
    this.cli = this.resolveCli();
    this.quoteCache = new Map();
  }

  /**
   * 能不能判定「@ 我」：有结构化 mentions，或拿得到本人显示名做正文兜底。
   * 企微两者都没有（没有 mentions，auth show 只给 Bot ID），只认 @ 会永远不触发，
   * 界面据此禁掉那个选项，别给一个装好却不动开关。
   */
  get canMention() {
    return !!(this.ad.f_mentions || this.ad.f_self_name);
  }

  /** 有没有表情回执通路：只有配了 cmd_reaction 的平台才点头，其余静默跳过。 */
  get supportsReaction() {
    return !!this.ad.cmd_reaction;
  }

  resolveCli() {
    const configured = this.env?.platforms?.[this.platform]?.cli_path;
    if (configured && fs.existsSync(configured)) return configured;
    return which(this.ad.cli) || this.ad.cli;
  }

  argv(tmpl, kw = {}) {
    return (tmpl || []).map((a) => String(a).replace(/\{(\w+)\}/g, (_, k) => (k in kw ? String(kw[k]) : `{${k}}`)));
  }

  async run(args, timeout = 45, { cwd = "" } = {}) {
    let rc = 0;
    let stdout = "";
    let stderr = "";
    try {
      const r = await execFileP(this.cli, args, {
        timeout: timeout * 1000,
        maxBuffer: 16 * 1024 * 1024,
        env: childEnv(),
        cwd: cwd || undefined,
        windowsHide: true,
      });
      stdout = r.stdout || "";
      stderr = r.stderr || "";
    } catch (e) {
      rc = typeof e.code === "number" ? e.code : (e.killed || e.signal ? 124 : 127);
      stdout = e.stdout || "";
      stderr = e.stderr || e.message || "";
    }
    const raw = String(stdout || "").trim();
    const json = firstJson(raw);
    return { rc, json, raw: json ? raw : raw + (stderr ? `\n${stderr}` : "") };
  }

  /**
   * 读请求：传输层失败重试一次（500ms）。写操作一律走 run()，不重试，避免重复发送。
   * rc=124 是本进程超时杀的，不再重试，避免把等待翻倍。
   */
  async runRead(args, timeout = 45) {
    let r = await this.run(args, timeout);
    if (r.rc !== 0 && r.rc !== 124) {
      const { kind } = describeCliError(r.raw);
      if (isTransientError(kind)) {
        await sleepMs(500);
        r = await this.run(args, timeout);
      }
    }
    return r;
  }

  /**
   * 下载一条消息里的适配媒体。只在 Turns.wake 命中时调用。
   * @returns {{ok:boolean, files:Array, error:string, unsupported?:boolean, sticker?:boolean}}
   */
  async downloadMedia(message, { dir, timeoutMs = 20000, media } = {}) {
    if (!dir || !media) return { ok: false, files: [], error: "media_dir_unavailable" };
    const msgType = String(message?.msg_type || "");
    if (msgType === "sticker") return { ok: true, files: [], error: "", sticker: true };
    if (this.platform === "feishu") {
      if (!this.ad.cmd_media_download && !this.ad.cmd_mget) {
        return { ok: false, files: [], unsupported: true, error: "media_command_unavailable" };
      }
      return this.downloadFeishu(message, { dir, timeoutMs, media });
    }
    if (this.platform === "wecom") {
      if (!this.ad.cmd_media) {
        return { ok: false, files: [], unsupported: true, error: "media_command_unavailable" };
      }
      return this.downloadWecom(message, { dir, timeoutMs, media });
    }
    if (this.platform === "dingtalk") {
      if (!this.ad.cmd_mget) {
        return { ok: false, files: [], unsupported: true, error: "media_command_unavailable" };
      }
      return this.downloadDingtalk(message, { dir, timeoutMs, media });
    }
    return { ok: false, files: [], error: "platform_not_supported", unsupported: true };
  }

  async downloadFeishu(message, { dir, timeoutMs, media }) {
    const msgId = String(message?.msg_id || "");
    const resources = feishuResources(message);
    const deadline = Date.now() + Math.max(1000, Number(timeoutMs) || 20000);
    const files = [];
    const errors = [];
    for (let i = 0; i < resources.length; i += 1) {
      const rem = deadline - Date.now();
      if (rem <= 300) { errors.push("timeout"); break; }
      const r = resources[i];
      const stem = `dl-${i + 1}`;
      const args = this.argv(this.ad.cmd_media_download, {
        msg_id: msgId, key: r.key, type: r.type, output: stem,
      });
      // --output 只允许 cwd/tmp/~/files：把子进程 cwd 指到消息目录，用相对路径落盘。
      const res = await this.run(args, Math.max(1, rem / 1000), { cwd: dir });
      if (res.rc !== 0) {
        errors.push(redact(res.raw || `rc=${res.rc}`, 160));
        continue;
      }
      const saved = dig(res.json, [["data", "saved_path"], ["saved_path"]]) || stem;
      const src = findOutput(dir, stem, saved);
      if (!src) { errors.push(`no_file:${r.key}`); continue; }
      const kind = kindForType(message.msg_type, r.key);
      let name = r.name || path.basename(src);
      if (!path.extname(name) && path.extname(src)) name += path.extname(src);
      if (!name || name === ".") name = `${kind}-${i + 1}${path.extname(src)}`;
      const dest = media.keep(dir, src, name);
      files.push({ path: dest, kind, name: path.basename(dest) });
    }
    if (files.length) return { ok: true, files, error: errors.join("; ") };
    // 正文解析不到资源键（post / 合并转发等）时，让 CLI 只取这一条并下载资源。
    const rem = deadline - Date.now();
    if (msgId && rem > 500 && this.ad.cmd_mget) {
      const res = await this.run(this.argv(this.ad.cmd_mget, { msg_id: msgId }),
        Math.max(1, rem / 1000), { cwd: dir });
      if (res.rc === 0 && res.json) {
        const got = this.collectMgetResources(res.json, { dir, media, msgId, msgType: message.msg_type });
        if (got.files.length) return { ok: true, files: got.files, error: got.error || errors.join("; ") };
        // post 只有文字、没有内嵌图片：不是下载失败，不要标“可用 CLI 取”。
        if (message.msg_type === "post" && got.count === 0) {
          return { ok: true, files: [], error: "", no_media: true };
        }
        if (got.error) errors.push(got.error);
      } else {
        errors.push(redact(res.raw || `rc=${res.rc}`, 160));
      }
    }
    return { ok: false, files, error: errors.join("; ") || "no_resource" };
  }

  collectMgetResources(json, { dir, media, msgId, msgType }) {
    const blocks = [];
    const walk = (node) => {
      if (Array.isArray(node)) { for (const item of node) walk(item); return; }
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node.resources)) blocks.push(...node.resources);
      for (const value of Object.values(node)) walk(value);
    };
    walk(json);
    const mine = blocks.filter((r) => !msgId || !r?.message_id || String(r.message_id) === String(msgId));
    const use = mine.length ? mine : blocks;
    const files = [];
    const errors = [];
    for (let i = 0; i < use.length; i += 1) {
      const r = use[i] || {};
      if (r.error) { errors.push(`download_failed:${r.key || i}`); continue; }
      const rel = r.local_path || r.localPath || "";
      const src = rel ? resolveInside(dir, rel) : findOutput(path.join(dir, "lark-im-resources"), "img_", "");
      if (!src || !fs.existsSync(src)) { errors.push(`missing_local_path:${r.key || i}`); continue; }
      const kind = r.type === "image" || /^img_/.test(String(r.key || ""))
        ? "image" : kindForType(msgType, r.key);
      let name = path.basename(src);
      if (!name || name === ".") name = `${kind}-${i + 1}`;
      const dest = media.keep(dir, src, name);
      files.push({ path: dest, kind, name: path.basename(dest) });
    }
    media.pruneEmptyDirs(dir);
    return { files, error: errors.join("; "), count: use.length };
  }

  async downloadDingtalk(message, { dir, timeoutMs, media }) {
    const msgId = String(message?.msg_id || "");
    if (!msgId) return { ok: false, files: [], error: "missing_msg_id" };
    try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); } catch { /* best effort */ }
    const before = new Set(listFilesRec(dir));
    const res = await this.run(
      this.argv(this.ad.cmd_mget, { msg_id: msgId }),
      Math.max(1, Number(timeoutMs) / 1000),
      { cwd: dir },
    );
    if (res.rc !== 0) {
      const raw = String(res.raw || `rc=${res.rc}`);
      const unsupported = /unknown command|unrecognized|not found|no such|不支持/i.test(raw);
      return { ok: false, files: [], unsupported, error: redact(raw, 200) };
    }
    const refs = [];
    const seen = new Set();
    const walk = (node) => {
      if (Array.isArray(node)) { for (const it of node) walk(it); return; }
      if (!node || typeof node !== "object") return;
      const local = node.local_path || node.localPath || node.saved_path || node.savedPath
        || node.relative_path || node.relativePath || node.file_path;
      const name = node.file_name || node.fileName || node.name || "";
      const type = node.media_type || node.mediaType || node.type || "";
      if (local && !seen.has(String(local))) {
        seen.add(String(local));
        refs.push({ local: String(local), name: String(name), type: String(type) });
      }
      for (const v of Object.values(node)) {
        if (v && typeof v === "object") walk(v);
      }
    };
    walk(res.json);
    // 没有 ledger 路径时，用「调用前后新增的文件」兜底；仍然只落进消息媒体目录。
    const fresh = listFilesRec(dir).filter((p) => !before.has(p));
    const files = [];
    const errors = [];
    for (let i = 0; i < refs.length && files.length < 20; i += 1) {
      const r = refs[i];
      let src = resolveInside(dir, r.local);
      if (!src && path.isAbsolute(r.local) && fs.existsSync(r.local)
        && fs.statSync(r.local).isFile()) src = r.local;
      if (!src) { errors.push(`missing_local_path:${r.name || i}`); continue; }
      const kind = kindForType(r.type || message.msg_type);
      const name = r.name || path.basename(src);
      const finalName = path.extname(name) || !path.extname(src) ? name : `${name}${path.extname(src)}`;
      const dest = media.keep(dir, src, finalName || `${kind}${path.extname(src)}`);
      files.push({ path: dest, kind, name: path.basename(dest) });
    }
    for (const src of fresh) {
      if (files.length >= 20) break;
      if (refs.some((r) => resolveInside(dir, r.local) === src)) continue;
      const kind = kindForType(message.msg_type);
      const name = path.basename(src);
      const dest = media.keep(dir, src, name);
      files.push({ path: dest, kind, name: path.basename(dest) });
    }
    if (files.length) return { ok: true, files, error: errors.join("; ") };
    return { ok: false, files, error: errors.join("; ") || "no_file" };
  }

  async downloadWecom(message, { dir, timeoutMs, media }) {
    const mediaId = mediaIdOf("wecom", message);
    if (!mediaId) return { ok: false, files: [], error: "missing_media_id" };
    try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); } catch { /* best effort */ }
    const before = new Set(fs.readdirSync(dir).map(String));
    const res = await this.run(
      this.argv(this.ad.cmd_media, { media_id: mediaId, output_dir: "." }),
      Math.max(1, Number(timeoutMs) / 1000),
      { cwd: dir },
    );
    if (res.rc !== 0) {
      const raw = String(res.raw || `rc=${res.rc}`);
      const unsupported = /unknown command|unrecognized|not found|no such|不支持/i.test(raw);
      return { ok: false, files: [], unsupported, error: redact(raw, 200) };
    }
    const item = dig(res.json, [["media_item"], ["data", "media_item"], ["file"]]) || res.json || {};
    const saved = String(dig(item, this.ad.f_media_file_path)
      || dig(res.json, this.ad.f_media_file_path) || "");
    let src = "";
    if (saved) {
      src = resolveInside(dir, saved);
      if (!src && path.isAbsolute(saved) && fs.existsSync(saved) && fs.statSync(saved).isFile()) {
        src = saved;
      }
    }
    if (!src) {
      const newest = fs.readdirSync(dir)
        .filter((n) => !before.has(n))
        .map((n) => path.join(dir, n))
        .filter((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } })
        .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
      if (newest) src = newest;
    }
    // 短内容可能只给 base64；按媒体文件名落盘，不把响应 JSON 当附件。
    if (!src) {
      const b64 = String(dig(item, this.ad.f_media_content)
        || dig(res.json, this.ad.f_media_content) || "");
      if (b64) {
        const name = String(dig(item, this.ad.f_media_file_name)
          || dig(res.json, this.ad.f_media_file_name) || "media.bin");
        const target = path.join(dir, "media.bin");
        fs.writeFileSync(target, Buffer.from(b64, "base64"), { mode: 0o600 });
        src = target;
      }
    }
    if (!src) return { ok: false, files: [], error: "no_file" };
    const kind = kindForType(String(dig(item, this.ad.f_media_type)
      || dig(res.json, this.ad.f_media_type) || message.msg_type || ""));
    const name = String(dig(item, this.ad.f_media_file_name)
      || dig(res.json, this.ad.f_media_file_name)
      || message.file_name || message.filename || path.basename(src));
    const finalName = path.extname(name) || !path.extname(src) ? name : `${name}${path.extname(src)}`;
    const dest = media.keep(dir, src, finalName || `${kind}${path.extname(src)}`);
    return { ok: true, files: [{ path: dest, kind, name: path.basename(dest) }], error: "" };
  }

  /**
   * CLI 最低版本检查。新命令按目标版本写，旧版会 unknown flag；提前给一句人话，
   * 比让 whoami 过了、每条消息都失败要好。结果按适配器实例缓存。
   */
  async checkVersion() {
    const min = String(this.ad.min_version || "");
    if (!min) return { ok: true, version: "", min: "" };
    if (this._version) return this._version;
    const { rc, raw } = await this.run(this.ad.cmd_version || ["--version"], 20);
    const m = /(\d+\.\d+\.\d+)/.exec(String(raw || ""));
    const version = m ? m[1] : "";
    const ok = rc === 0 && !!version && versionAtLeast(version, min);
    this._version = {
      ok, version, min,
      detail: ok ? "" : (version
        ? `${this.ad.cli} 版本过低：${version}，需要 >= ${min}`
        : `${this.ad.cli} 版本未知（rc=${rc}），需要 >= ${min}；先确认已安装并可执行`),
    };
    return this._version;
  }

  /**
   * 钉钉双 ID：`profile list` 的 userId 不一定是消息 senderId（可能是 Dd…）。
   * 先问 get-self，再按 userId 反查通讯录；都拿不到就只返回 userId，由上层决定是否暂停。
   */
  async dingtalkOpenId(selfId, name) {
    const id = String(selfId || "");
    if (!id) return "";
    const fromJson = (json) => String(dig(json, this.ad.f_self_open_id) || "");
    if (this.ad.cmd_self) {
      const r = await this.run(this.argv(this.ad.cmd_self, {}), 20);
      if (r.rc === 0 && r.json) {
        const got = fromJson(r.json);
        if (got) return got;
      }
    }
    if (this.ad.cmd_self_get) {
      const r = await this.run(this.argv(this.ad.cmd_self_get, { self: id }), 20);
      if (r.rc === 0 && r.json) {
        const got = fromJson(r.json);
        if (got) return got;
      }
    }
    if (name && this.ad.cmd_search) {
      const r = await this.run(this.argv(this.ad.cmd_search, { q: String(name) }), 20);
      if (r.rc === 0 && r.json) {
        const items = dig(r.json, this.ad.f_search_items);
        for (const u of (Array.isArray(items) ? items : [])) {
          const uid = String(dig(u, [["userId"], ["userid"]]) || "");
          if (uid !== id) continue;
          const got = String(dig(u, this.ad.f_search_open_id) || "");
          if (got) return got;
        }
      }
    }
    return "";
  }

  async whoami() {
    const ver = await this.checkVersion();
    if (!ver.ok) {
      return {
        ok: false, self_id: null, self_ids: [], name: null,
        detail: ver.detail || `${this.ad.cli} 版本过低，需要 >= ${ver.min}`,
      };
    }
    const cached = this.env?.platforms?.[this.platform] || {};
    let selfId = cached.self_id || "";
    let openId = String(cached.open_id || "");
    let name = null;
    const { rc, json, raw } = await this.run(this.ad.cmd_whoami);
    if (rc === 0 && json) {
      const fresh = dig(json, this.ad.f_self_id);
      // 钉钉未登录时 profile list 返回空数组：不能拿缓存 self_id 冒充已登录。
      if (this.ad.require_fresh_self && !fresh) {
        return { ok: false, self_id: null, self_ids: [], name, detail: redact(raw || "未登录", 300) };
      }
      selfId = fresh || selfId;
      name = dig(json, this.ad.f_self_name) || null;
      if (this.platform === "dingtalk" && selfId && !openId) {
        if (this._openIdFor === String(selfId)) openId = this._openIdValue || "";
        else openId = await this.dingtalkOpenId(selfId, name);
        if (openId) {
          this._openIdFor = String(selfId);
          this._openIdValue = openId;
        }
      }
      const tok = dig(json, this.ad.f_token_status);
      const ids = [...new Set([openId, selfId].map(String).filter(Boolean))];
      if (this.ad.require_dual_id && !openId) {
        return {
          ok: false, self_id: selfId, self_ids: ids, open_id: "",
          name,
          detail: "钉钉未取到 openDingTalkId；无法安全区分本人消息，已暂停自动值守。"
            + "请确认 dws 版本 >= 1.0.70 并重新登录后再试",
        };
      }
      return {
        ok: true, self_id: selfId, self_ids: ids, open_id: openId,
        name, detail: tok ? `token=${tok}` : "",
      };
    }
    const pat = this.ad.self_id_regex;
    const m = pat && raw ? pat.exec(raw) : null;
    if (m) {
      return {
        ok: true, self_id: m[1], self_ids: [m[1]], open_id: "",
        name, detail: "text-mode",
      };
    }
    return {
      ok: false, self_id: selfId || null,
      self_ids: [...new Set([openId, selfId].map(String).filter(Boolean))],
      open_id: openId, name, detail: redact(raw || "未登录", 300),
    };
  }

  /** 该平台是否支持账号级消息流（一条搜索覆盖多个会话）：目前只有飞书。 */
  get supportsMessageStream() {
    return !!this.ad.cmd_search_messages;
  }

  /** 该平台是否支持按时间窗读（可回答「读全了没」）：飞书 / 企微。 */
  get supportsSince() {
    return !!this.ad.cmd_list_since || this.platform === "wecom";
  }

  /** 该平台是否支持直接拉「@我」消息：目前只有飞书 `+messages-search --is-at-me`。 */
  get supportsAtMe() {
    return !!this.ad.cmd_at_me;
  }

  /** 该平台是否支持跨会话搜「本人发送 + @本人」的启动指令：目前只有飞书。 */
  get supportsSelfMentions() {
    return !!this.ad.cmd_self_mentions;
  }

  /** 该平台是否能拿到群成员数：目前只有飞书 `+chat-members-list`。 */
  get supportsMembers() {
    return !!this.ad.cmd_chat_members;
  }

  /**
   * 直接拉 @我 的消息（跨群 / 私聊）。飞书的 `--is-at-me` 也会带 @all，
   * 调用方必须再用 isMention 过滤。没有该能力的平台返回 unsupported。
   */
  async searchAtMe({ start, end, chatIds = [] } = {}) {
    if (!this.ad.cmd_at_me) {
      return { ok: false, unsupported: true, items: [], error: "at_me_unavailable" };
    }
    const now = new Date();
    const from = start ? new Date(start) : new Date(now.getTime() - 24 * 3600 * 1000);
    const to = end ? new Date(end) : now;
    const ids = (Array.isArray(chatIds) ? chatIds : []).map(String).filter(Boolean);
    const kw = { start: isoWithOffset(from), end: isoWithOffset(to) };
    if (this.platform === "dingtalk") {
      // +at-me 只有「最近 N 天」，不能传精确起止；取整到天后再本地按时间裁。
      kw.days = String(Math.max(1, Math.ceil((to.getTime() - from.getTime()) / 86400000)));
    }
    const groups = this.platform === "dingtalk" && ids.length ? ids : [""];
    const items = [];
    for (const group of groups) {
      let args = this.argv(this.ad.cmd_at_me, kw);
      if (this.platform === "dingtalk") {
        if (group) args = args.concat(["--group", group]);
      } else if (ids.length) {
        args = args.concat(["--chat-id", ids.join(",")]);
      }
      const { rc, json, raw } = await this.run(args, 60);
      if (rc !== 0 || !json) {
        if (items.length) break;
        return { ok: false, items: [], error: redact(raw || `rc=${rc}`, 300) };
      }
      const rows = dig(json, this.ad.f_at_messages);
      if (rows === undefined || rows === null) {
        if (items.length) break;
        return { ok: false, items: [], error: "SCHEMA_MISMATCH " + redact(JSON.stringify(outline(json)), 300) };
      }
      for (const it of (Array.isArray(rows) ? rows : [])) {
        const m = this.norm(it);
        if (!m) continue;
        m.chat_id = String(dig(it, this.ad.f_at_chat_id) || it.chat_id || "");
        m.chat_name = String(dig(it, this.ad.f_at_chat_name) || m.chat_id);
        m.chat_type = String(dig(it, this.ad.f_at_chat_type) || "");
        m.server_at_me = this.platform === "dingtalk";
        const epoch = Number(m.ts_epoch) || 0;
        // 飞书服务端已按 start/end 过滤；钉钉 +at-me 只有「最近 N 天」，必须本地再裁。
        if (this.platform === "dingtalk" && epoch
          && (epoch < from.getTime() / 1000 - 1 || epoch > to.getTime() / 1000 + 1)) continue;
        if (m.chat_id) items.push(m);
      }
    }
    return { ok: true, items, error: "" };
  }

  /**
   * 跨会话搜「本人 @ 自己」的消息，用于发现未值守会话里的启动指令（spec 0046）。
   * 搜索条件在服务端收窄到 sender=本人、@=本人；调用方仍需按 isMention 与关键词本地复核。
   * 返回的 `chat_type` 是 p2p / group；群名可能为空（飞书搜索对 p2p 只给 chat_partner）。
   */
  async searchSelfMentions({ selfId = "", start, end } = {}) {
    if (!this.ad.cmd_self_mentions) {
      return { ok: false, unsupported: true, items: [], error: "self_mentions_unavailable" };
    }
    const sender = String(selfId || "");
    if (!sender) {
      return { ok: false, items: [], error: "bad_request" };
    }
    const now = new Date();
    const from = start ? new Date(start) : new Date(now.getTime() - 30 * 60 * 1000);
    const to = end ? new Date(end) : now;
    const kw = {
      sender, start: isoWithOffset(from), end: isoWithOffset(to),
    };
    const { rc, json, raw } = await this.run(this.argv(this.ad.cmd_self_mentions, kw), 90);
    if (rc !== 0 || !json) {
      return { ok: false, items: [], error: redact(raw || `rc=${rc}`, 300) };
    }
    const rows = dig(json, this.ad.f_at_messages);
    if (rows === undefined || rows === null) {
      return { ok: false, items: [], error: "SCHEMA_MISMATCH " + redact(JSON.stringify(outline(json)), 300) };
    }
    const items = [];
    for (const it of (Array.isArray(rows) ? rows : [])) {
      const m = this.norm(it);
      if (!m) continue;
      m.chat_id = String(dig(it, this.ad.f_at_chat_id) || it.chat_id || "");
      m.chat_name = String(dig(it, this.ad.f_at_chat_name) || "");
      m.chat_type = String(dig(it, this.ad.f_at_chat_type) || "");
      // 钉钉服务端已按 sender=本人 + @本人 收窄；本地没有 mentions 时以这个标记兜底。
      m.server_at_me = this.platform === "dingtalk";
      if (m.chat_id) items.push(m);
    }
    return { ok: true, items, error: "" };
  }

  /**
   * 群成员数（只数人）。飞书 `truncations[]` 非空表示服务端截断，
   * 人数不可信，known=false；调用方据此关闭自动 watch。
   */
  async chatMembers(chatId) {
    if (!this.ad.cmd_chat_members) {
      return { ok: false, known: false, count: 0, error: "members_unavailable" };
    }
    const { rc, json, raw } = await this.run(
      this.argv(this.ad.cmd_chat_members, { chat_id: String(chatId || "") }), 60);
    if (rc !== 0 || !json) {
      return { ok: false, known: false, count: 0, error: redact(raw || `rc=${rc}`, 300) };
    }
    if (this.ad.f_member_count) {
      const count = Number(dig(json, this.ad.f_member_count));
      const complete = dig(json, this.ad.f_member_complete);
      if (Number.isFinite(count) && count >= 0) {
        const known = complete === true;
        return { ok: true, known, count, error: known ? "" : "truncated" };
      }
    }
    const users = dig(json, this.ad.f_at_members);
    if (!Array.isArray(users)) {
      return { ok: false, known: false, count: 0, error: "SCHEMA_MISMATCH users" };
    }
    const trunc = dig(json, this.ad.f_at_truncations);
    const known = !(Array.isArray(trunc) && trunc.length);
    return { ok: true, known, count: users.length, error: known ? "" : "truncated" };
  }

  /**
   * 列表输出归一（fetchMessages / fetchSince 共用）。`complete` 回答「这个窗口读全了没」：
   * 飞书看 `meta.pagination.complete`，企微 / 钉钉看 `has_more`；都没有就是 null（未知）。
   */
  parseListResult(json, raw) {
    const envelopeError = !!(json && json.error && typeof json.error === "object"
      && !Array.isArray(json.error));
    if (!json || json.ok === false || envelopeError) {
      const err = describeCliError(raw);
      return {
        ok: false, messages: [], complete: null, error: err.summary,
        error_detail: redact(raw),
      };
    }
    const items = dig(json, this.ad.f_items);
    if (items === undefined || items === null) {
      const cnt = dig(json, this.ad.f_count);
      const more = dig(json, this.ad.f_has_more);
      if (cnt === 0 || more === false) {
        return { ok: true, messages: [], complete: more === false, error: "" };
      }
      return {
        ok: false, messages: [], complete: null,
        error: "SCHEMA_MISMATCH " + redact(JSON.stringify(outline(json)), 300),
      };
    }
    let msgs = (Array.isArray(items) ? items : []).map((it) => this.norm(it)).filter(Boolean);
    if ((this.ad.order || "desc").toLowerCase() === "asc") msgs = msgs.reverse();
    const complete = dig(json, this.ad.f_complete);
    const more = dig(json, this.ad.f_has_more);
    return {
      ok: true, messages: msgs, error: "",
      complete: complete === true ? true
        : (complete === false ? false
          : (more === true ? false : (more === false ? true : null))),
    };
  }

  async fetchMessages(chatId, { limit = 10, lookbackMin } = {}) {
    const kw = { chat_id: chatId, limit: String(limit) };
    if (this.platform === "wecom") Object.assign(kw, timeWindow(lookbackMin || this.ad.lookback_min || 120));
    const id = String(chatId || "");
    let tmpl = this.ad.cmd_list;
    if (this.platform === "feishu" && id.startsWith("ou_") && this.ad.cmd_list_user) {
      tmpl = this.ad.cmd_list_user;
    } else if (this.platform === "dingtalk") {
      const target = dingtalkTarget(id);
      if (target === "open" && this.ad.cmd_list_open) tmpl = this.ad.cmd_list_open;
      else if (target === "user" && this.ad.cmd_list_user) tmpl = this.ad.cmd_list_user;
    }
    const { rc, json, raw } = await this.runRead(this.argv(tmpl, kw));
    if (rc !== 0 || !json) {
      const err = describeCliError(raw || `rc=${rc}`);
      return {
        ok: false, messages: [], complete: null, error: err.summary,
        error_detail: redact(raw || `rc=${rc}`),
      };
    }
    return this.parseListResult(json, raw);
  }

  /**
   * 时间窗读（spec 0065）：读 `[since, until]` 内的消息，并回答读全了没。
   * 飞书用 `--start/--end` + `meta.pagination.complete`；企微只有时间窗，看 `has_more`；
   * 钉钉没有时间过滤，返回 unsupported 让调用方退回采样。
   */
  async fetchSince(chatId, { since = 0, until = 0, maxPages = 3 } = {}) {
    const id = String(chatId || "");
    const endSec = Number(until) || Date.now() / 1000;
    const startSec = Math.max(0, (Number(since) || 0) - 2);
    const pageLimit = String(Math.max(1, Math.min(Number(maxPages) || 3, 20)));
    if (this.platform === "feishu" && this.ad.cmd_list_since) {
      const tmpl = id.startsWith("ou_") && this.ad.cmd_list_since_user
        ? this.ad.cmd_list_since_user : this.ad.cmd_list_since;
      const args = this.argv(tmpl, {
        chat_id: id,
        start: isoWithOffset(new Date(startSec * 1000)),
        end: isoWithOffset(new Date(endSec * 1000)),
        page_limit: pageLimit,
      });
      const { rc, json, raw } = await this.runRead(args);
      if (rc !== 0 || !json) {
        const err = describeCliError(raw || `rc=${rc}`);
        return {
          ok: false, messages: [], complete: null, error: err.summary,
          error_detail: redact(raw || `rc=${rc}`),
        };
      }
      return this.parseListResult(json, raw);
    }
    if (this.platform === "dingtalk" && this.ad.cmd_list_since) {
      const target = dingtalkTarget(id);
      const tmpl = target === "open" && this.ad.cmd_list_since_open
        ? this.ad.cmd_list_since_open
        : (target === "user" && this.ad.cmd_list_since_user
          ? this.ad.cmd_list_since_user : this.ad.cmd_list_since);
      const args = this.argv(tmpl, {
        chat_id: id,
        start: isoWithOffset(new Date(startSec * 1000)),
        end: isoWithOffset(new Date(endSec * 1000)),
        page_limit: pageLimit,
      });
      const { rc, json, raw } = await this.runRead(args, 60);
      if (!json || (rc !== 0 && rc !== 7)) {
        const err = describeCliError(raw || `rc=${rc}`);
        return {
          ok: false, messages: [], complete: null, error: err.summary,
          error_detail: redact(raw || `rc=${rc}`),
        };
      }
      const parsed = this.parseListResult(json, raw);
      if (!parsed.ok) return parsed;
      // rc=7 是 dws 的部分成功：保留已读消息，明确标记窗口不完整。
      if (rc === 7) {
        return {
          ...parsed, complete: false,
          error_detail: `部分失败 rc=7：${redact(raw, 500)}`,
        };
      }
      return parsed;
    }
    if (this.platform === "wecom") {
      const kwBase = {
        chat_id: id,
        begin_time: fmtLocal(new Date(startSec * 1000)),
        end_time: fmtLocal(new Date(endSec * 1000)),
      };
      const all = [];
      let cursor = "";
      let complete = false;
      let detail = "";
      let sawPage = false;
      for (let i = 0; i < Number(pageLimit); i += 1) {
        const args = this.argv(this.ad.cmd_list, kwBase);
        if (cursor) args.push("--cursor", cursor);
        const { rc, json, raw } = await this.runRead(args);
        if (rc !== 0 || !json) {
          detail = redact(raw || `rc=${rc}`, 300);
          if (!sawPage) {
            const err = describeCliError(raw || `rc=${rc}`);
            return {
              ok: false, messages: [], complete: null, error: err.summary,
              error_detail: redact(raw || `rc=${rc}`),
            };
          }
          break;
        }
        const parsed = this.parseListResult(json, raw);
        if (!parsed.ok) {
          detail = parsed.error_detail || parsed.error || "SCHEMA_MISMATCH";
          if (!sawPage) return parsed;
          break;
        }
        sawPage = true;
        all.push(...parsed.messages);
        const more = dig(json, this.ad.f_has_more) === true;
        const next = String(dig(json, this.ad.f_next_cursor) || "");
        if (!more) { complete = true; break; }
        if (!next || next === cursor) { detail = "cursor_missing"; break; }
        cursor = next;
      }
      if (sawPage && !complete && !detail) detail = "page_budget";
      // 每页内部可能倒序；合并后按消息时间升序，交给上层统一分类。
      const merged = [...new Map(all.map((m) => [String(m.msg_id), m])).values()]
        .sort((a, b) => (Number(a.ts_epoch) || 0) - (Number(b.ts_epoch) || 0));
      return {
        ok: true, messages: merged, complete, error: "",
        error_detail: complete ? "" : detail,
      };
    }
    return {
      ok: false, unsupported: true, messages: [], complete: null,
      error: "该平台没有时间窗读，只能采样",
    };
  }

  /**
   * 账号级消息流（spec 0065）：传时间窗 + 会话列表，一次拿回这些会话的全部新消息。
   * 不传 query = 不做关键词过滤；`complete` 由 `has_more` 回答。
   */
  async searchMessages({ chatIds = [], start, end, pageLimit = 4 } = {}) {
    if (!this.ad.cmd_search_messages) {
      return { ok: false, unsupported: true, items: [], complete: null, total: 0, error: "stream_unavailable" };
    }
    const now = new Date();
    const from = start ? new Date(start) : new Date(now.getTime() - 120000);
    const to = end ? new Date(end) : now;
    let args = this.argv(this.ad.cmd_search_messages, {
      start: isoWithOffset(from), end: isoWithOffset(to),
      page_limit: String(Math.max(1, Math.min(Number(pageLimit) || 4, 40))),
    });
    const ids = (Array.isArray(chatIds) ? chatIds : []).map(String).filter(Boolean);
    if (ids.length) {
      if (this.platform === "dingtalk") {
        for (const id of ids) args = args.concat(["--chat-id", id]);
      } else {
        args = args.concat(["--chat-id", ids.join(",")]);
      }
    }
    const { rc, json, raw } = await this.runRead(args, 60);
    if (!json || (rc !== 0 && rc !== 7)) {
      return { ok: false, items: [], complete: null, total: 0, error: redact(raw || `rc=${rc}`, 300) };
    }
    if (json.ok === false) {
      return { ok: false, items: [], complete: null, total: 0, error: describeCliError(raw).summary };
    }
    const rows = dig(json, this.ad.f_items);
    if (!Array.isArray(rows)) {
      return {
        ok: false, items: [], complete: null, total: 0,
        error: "SCHEMA_MISMATCH " + redact(JSON.stringify(outline(json)), 300),
      };
    }
    const items = [];
    for (const it of rows) {
      const m = this.norm(it);
      if (!m) continue;
      m.chat_id = String(dig(it, this.ad.f_at_chat_id) || it.chat_id || "");
      m.chat_type = String(dig(it, this.ad.f_at_chat_type) || it.chat_type || "");
      m.chat_name = String(dig(it, this.ad.f_at_chat_name) || it.chat_name || "");
      if (m.chat_id) items.push(m);
    }
    const completeField = dig(json, this.ad.f_complete);
    const moreField = dig(json, this.ad.f_search_has_more);
    const hasMore = moreField === undefined ? dig(json, this.ad.f_has_more) : moreField;
    const complete = completeField === true ? true
      : (completeField === false ? false
        : (hasMore === false ? true : (hasMore === true ? false : null)));
    return {
      ok: true, items, error: "", complete,
      error_detail: rc === 7 ? `部分失败 rc=7：${redact(raw, 500)}` : "",
      total: Number(dig(json, this.ad.f_total)) || 0,
    };
  }

  norm(it) {
    const mtype = String(dig(it, this.ad.f_type) || "text").toLowerCase();
    const rawContent = String(dig(it, this.ad.f_content) || "");
    const fingerprint = (parts) => "fp_" + crypto.createHash("md5")
      .update(parts.map((v) => (v == null ? "" : String(v))).join("|"))
      .digest("hex").slice(0, 16);
    let mid = dig(it, this.ad.f_msg_id);
    if (!mid && this.platform === "wecom") {
      // 企微没有消息 ID：正文用旧指纹，媒体把类型 + media_id 纳入，避免同秒两条图片碰撞。
      const base = [dig(it, this.ad.f_time), dig(it, this.ad.f_sender)];
      const media = String(dig(it, this.ad.f_media_id) || "");
      mid = fingerprint(mtype === "text" && !media
        ? [...base, rawContent]
        : [...base, mtype, media, rawContent]);
    }
    if (!mid) {
      const comp = this.ad.f_msg_id_compose;
      if (comp) {
        mid = fingerprint(comp.map((p) => dig(it, Array.isArray(p) ? p : [p])));
      }
    }
    if (!mid) return null;
    const ts = String(dig(it, this.ad.f_time) || "");
    const msg = {
      msg_id: String(mid),
      sender_id: String(dig(it, this.ad.f_sender) || ""),
      sender_name: textOf(dig(it, this.ad.f_sender_name)),
      content: displayContent(mtype, rawContent),
      ts,
      ts_epoch: parseTs(ts),
      msg_type: mtype,
      mentions: dig(it, this.ad.f_mentions) || [],
      app_link: String(dig(it, this.ad.f_app_link) || ""),
      // 被引用消息 ID（飞书 reply_to）；正文不在这里，由 resolveQuotes 补（spec 0053）。
      reply_to: messageIdOf(dig(it, this.ad.f_reply_to)),
      media_id: "",
    };
    msg.media_id = this.platform === "wecom"
      ? String(dig(it, this.ad.f_media_id) || "")
      : mediaIdOf(this.platform, { ...msg, content: rawContent });
    // 钉钉把被引用消息直接嵌在 quotedMessage 里，不需要再 mget。
    const quoted = dig(it, this.ad.f_quote);
    if (quoted && typeof quoted === "object" && !Array.isArray(quoted)) {
      const qid = String(dig(quoted, this.ad.f_msg_id) || "");
      const qtype = String(dig(quoted, this.ad.f_type) || "text").toLowerCase();
      const qcontent = String(dig(quoted, this.ad.f_content) || "");
      msg.quote = {
        msg_id: qid,
        sender_id: String(dig(quoted, this.ad.f_sender) || ""),
        sender_name: textOf(dig(quoted, this.ad.f_sender_name)),
        content: displayContent(qtype, qcontent).slice(0, QUOTE_BODY_MAX),
        ts: String(dig(quoted, this.ad.f_time) || ""),
        msg_type: qtype,
      };
      if (qid) msg.reply_to = qid;
    }
    return msg;
  }

  /**
   * 引用原文（spec 0053）。飞书列表只给 reply_to，正文要单独 mget。
   * 先在本批消息里找（最常见，零调用），再按 `since` 只补新消息，结果进缓存；
   * mget 失败只把这一组标成「取不到」，不抛、不阻断拉取与唤醒。
   */
  async resolveQuotes(messages, { since = 0 } = {}) {
    const list = Array.isArray(messages) ? messages : [];
    if (!this.ad.f_reply_to || !this.ad.cmd_mget_quote) return list;
    const byId = new Map();
    for (const m of list) {
      if (m?.msg_id) byId.set(String(m.msg_id), m);
    }
    const now = Date.now() / 1000;
    const floor = Number(since) || 0;
    const need = [];
    for (const m of list) {
      if (!m || !m.msg_id || m.quote) continue;
      const rid = String(m.reply_to || "");
      if (!rid || rid === String(m.msg_id)) continue;
      const ts = Number(m.ts_epoch) || 0;
      if (ts && ts < floor) continue;
      // 本批里有原文就先用它：免费且比缓存新，也避免失败缓存挡住真实消息。
      const hit = byId.get(rid);
      if (hit) {
        m.quote = quoteOf(hit);
        continue;
      }
      const cached = this.quoteCache.get(rid);
      if (cached) {
        const ttl = cached.quote ? QUOTE_CACHE_OK_SEC : QUOTE_CACHE_FAIL_SEC;
        if (now - cached.at < ttl) {
          m.quote = cached.quote;
          continue;
        }
        this.quoteCache.delete(rid);
      }
      need.push({ m, rid });
    }
    if (!need.length) return list;
    this.pruneQuoteCache(now);
    const ids = [...new Set(need.map((x) => x.rid))];
    // 少量逐个查：一条被删的引用不拖累其它；多了再按 20 个一组批量。
    const groups = ids.length <= 4 ? ids.map((id) => [id]) : groupList(ids, 20);
    for (const group of groups) {
      const r = await this.mgetQuote(group);
      if (!r.ok) {
        for (const id of group) this.quoteCache.set(id, { at: now, quote: null });
        continue;
      }
      const found = new Set();
      for (const it of r.items) {
        const m = this.norm(it);
        if (!m) continue;
        const q = quoteOf(m);
        this.quoteCache.set(String(q.msg_id), { at: now, quote: q });
        found.add(String(q.msg_id));
        for (const x of need) {
          if (x.rid === String(q.msg_id)) x.m.quote = q;
        }
      }
      // mget 对个别失效 ID 可能整组报错；没回来的就记成取不到，2 分钟后再试。
      for (const id of group) {
        if (!found.has(id)) this.quoteCache.set(id, { at: now, quote: null });
      }
    }
    return list;
  }

  async mgetQuote(ids) {
    const { rc, json, raw } = await this.run(
      this.argv(this.ad.cmd_mget_quote, { msg_id: ids.join(",") }), 30);
    if (rc !== 0 || !json || json.ok === false) {
      return { ok: false, items: [], error: describeCliError(raw).summary };
    }
    const items = dig(json, this.ad.f_items);
    if (!Array.isArray(items)) return { ok: false, items: [], error: "SCHEMA_MISMATCH" };
    return { ok: true, items, error: "" };
  }

  pruneQuoteCache(now = Date.now() / 1000) {
    for (const [id, v] of this.quoteCache) {
      const ttl = v?.quote ? QUOTE_CACHE_OK_SEC : QUOTE_CACHE_FAIL_SEC;
      if (now - (Number(v?.at) || 0) >= ttl) this.quoteCache.delete(id);
    }
    for (const id of this.quoteCache.keys()) {
      if (this.quoteCache.size <= QUOTE_CACHE_MAX) break;
      this.quoteCache.delete(id);
    }
  }

  async listChats(limit = 15, { all = false } = {}) {
    if (!this.ad.cmd_chats) return { ok: false, items: [], error: "该平台 CLI 不提供会话枚举，只能用已登记目标" };
    const fullPage = all ? "100" : String(limit);
    const kw = { limit: fullPage };
    // 企微 groups list 必填最近 7 天窗口；只返回有消息的群，正好当会话枚举。
    if (this.platform === "wecom") Object.assign(kw, timeWindow(7 * 24 * 60));
    const baseArgs = this.argv(this.ad.cmd_chats, kw);
    let args = baseArgs;
    // 飞书 / 钉钉首轮/升级要用完整列表登记存量；旧版只拉第一页，旧群后来出现会被当成新群。
    // 完整基线只取群（3k+ 会话时 p2p 会让单次命令超时）；日常列表仍 p2p,group。
    if (all && (this.platform === "feishu" || this.platform === "dingtalk")) {
      const ti = args.indexOf("--types");
      if (ti >= 0 && args[ti + 1]) args[ti + 1] = "group";
    }
    if (all && (this.platform === "feishu" || this.platform === "dingtalk")) {
      args.push("--page-all", "--page-limit", "100");
    }
    const out = [];
    let cursor = "";
    const maxPages = this.platform === "wecom" && all ? 20 : 1;
    for (let page = 0; page < maxPages; page += 1) {
      args = cursor ? baseArgs.concat(["--cursor", cursor]) : baseArgs;
      const { rc, json, raw } = await this.run(args, all ? 120 : 45);
      if (rc !== 0 || !json) {
        if (out.length) break;
        return { ok: false, items: [], error: redact(raw || `rc=${rc}`) };
      }
      const chats = dig(json, this.ad.f_chats) || [];
      for (const c of chats) {
        const cid = dig(c, this.ad.f_chat_id) || c?.chat_id;
        if (!cid) continue;
        const mode = String(dig(c, this.ad.f_chat_mode) || "");
        out.push({
          chat_id: String(cid),
          name: String(dig(c, this.ad.f_chat_name) || cid),
          kind: chatKindOf(mode),
        });
      }
      const next = String(dig(json, this.ad.f_next_cursor) || "");
      const more = dig(json, this.ad.f_has_more) === true;
      if (!more || !next || next === cursor) break;
      cursor = next;
    }
    return { ok: true, items: out, error: "" };
  }

  async sendText(chatId, text) {
    let args;
    if (this.platform === "wecom") {
      args = this.argv(this.ad.cmd_send, { chat_id: chatId, text: JSON.stringify({ content: text }) });
    } else if (this.platform === "dingtalk") {
      const target = dingtalkTarget(chatId);
      const tmpl = target === "open" && this.ad.cmd_send_open
        ? this.ad.cmd_send_open
        : (target === "user" && this.ad.cmd_send_user
          ? this.ad.cmd_send_user : this.ad.cmd_send);
      args = this.argv(tmpl, { chat_id: chatId, text });
    } else if (String(chatId).startsWith("ou_") && this.ad.cmd_send_user) {
      args = this.argv(this.ad.cmd_send_user, { chat_id: chatId, text });
    } else {
      args = this.argv(this.ad.cmd_send, { chat_id: chatId, text });
    }
    const { rc, json, raw } = await this.run(args, 60);
    if (rc !== 0) return { ok: false, error: redact(raw || `rc=${rc}`, 400) };
    if (json && json.ok === false) return { ok: false, error: redact(JSON.stringify(json), 400) };
    return { ok: true, message_id: dig(json, [["data", "message_id"], ["message_id"]]) || "" };
  }

  /** 本人身份发 Card 2.0；必须拿到 message_id，拿不到就无法从轮询里排除。 */
  async sendCard(chatId, card, { idempotencyKey = "" } = {}) {
    if (!this.ad.cmd_send_card) return { ok: false, unsupported: true, error: "card_unavailable" };
    let content;
    try { content = JSON.stringify(card); } catch (e) { return { ok: false, error: `card_json: ${e?.message || e}` }; }
    const tmpl = String(chatId).startsWith("ou_") && this.ad.cmd_send_card_user
      ? this.ad.cmd_send_card_user : this.ad.cmd_send_card;
    const args = this.argv(tmpl, { chat_id: chatId, content });
    if (idempotencyKey) args.push("--idempotency-key", String(idempotencyKey).slice(0, 50));
    const { rc, json, raw } = await this.run(args, 30);
    if (rc !== 0) return { ok: false, error: redact(raw || `rc=${rc}`, 400) };
    if (json && json.ok === false) return { ok: false, error: redact(JSON.stringify(json), 400) };
    const messageId = String(dig(json, [["data", "message_id"], ["message_id"]]) || "");
    if (!messageId) return { ok: false, error: "missing_message_id" };
    return { ok: true, message_id: messageId, error: "" };
  }

  /** patch 本人发出的进度卡；--data 里的 content 是卡片 JSON 字符串。 */
  async patchCard(msgId, card) {
    if (!this.ad.cmd_patch_card) return { ok: false, unsupported: true, error: "card_unavailable" };
    const id = String(msgId || "");
    if (!id) return { ok: false, error: "missing_msg_id" };
    let data;
    try { data = JSON.stringify({ content: JSON.stringify(card) }); } catch (e) {
      return { ok: false, error: `card_json: ${e?.message || e}` };
    }
    const { rc, json, raw } = await this.run(this.argv(this.ad.cmd_patch_card, { msg_id: id, data }), 20);
    if (rc !== 0) return { ok: false, error: redact(raw || `rc=${rc}`, 400) };
    if (json && json.ok === false) return { ok: false, error: redact(JSON.stringify(json), 400) };
    return { ok: true, error: "" };
  }

  /** 撤回本人发出的进度卡；只由 progress 模块对自留 msg_id 调用。 */
  async recallCard(msgId) {
    if (!this.ad.cmd_recall_card) return { ok: false, unsupported: true, error: "recall_unavailable" };
    const id = String(msgId || "");
    if (!id) return { ok: false, error: "missing_msg_id" };
    const { rc, json, raw } = await this.run(this.argv(this.ad.cmd_recall_card, { msg_id: id }), 20);
    if (rc !== 0) return { ok: false, error: redact(raw || `rc=${rc}`, 400) };
    if (json && json.ok === false) return { ok: false, error: redact(JSON.stringify(json), 400) };
    return { ok: true, error: "" };
  }

  /**
   * 给一条消息点表情回执。只有配了 cmd_reaction 的平台才走这里；
   * 失败只回错误字符串，由上层降级为日志，不影响 turn。
   */
  async react(chatId, msgId, emoji = "") {
    if (!this.ad.cmd_reaction) {
      return { ok: false, unsupported: true, error: "reaction_unavailable" };
    }
    const id = String(msgId || "");
    if (!id) return { ok: false, error: "missing_msg_id" };
    // 飞书用 Get；钉钉的默认表情名是「收到」，不能把 Get 直接传过去。
    const em = String(emoji || "") || (this.platform === "dingtalk" ? "收到" : ACK_EMOJI);
    const { rc, json, raw } = await this.run(
      this.argv(this.ad.cmd_reaction, {
        chat_id: String(chatId || ""), msg_id: id, emoji: em,
      }), 15);
    if (rc !== 0) return { ok: false, error: redact(raw || `rc=${rc}`, 300) };
    if (json && json.ok === false) return { ok: false, error: redact(JSON.stringify(json), 300) };
    return {
      ok: true,
      reaction_id: dig(json, [["data", "reaction_id"], ["reaction_id"]]) || "",
      error: "",
    };
  }

  async search(q) {
    const { rc, json, raw } = await this.run(this.argv(this.ad.cmd_search, { q }));
    if (rc !== 0 || !json) return { ok: false, items: [], error: redact(raw || `rc=${rc}`) };
    const items = dig(json, this.ad.f_search_items
      || [["data", "users"], ["users"], ["data", "items"], ["items"]]) || [];
    // 飞书返回的是 localized_name；只回可读名称，找不到就留空，由面板隐藏，
    // 不把 open_id 当名字展示。
    const out = items.map((u) => ({
      id: String(dig(u, this.ad.f_search_id)
        || u?.open_id || u?.userid || u?.user_id || u?.id || ""),
      chat_id: String(dig(u, this.ad.f_search_chat) || u?.p2p_chat_id || ""),
      name: String(dig(u, this.ad.f_search_name)
        || u?.localized_name || u?.name || u?.user_name || u?.nickname || ""),
      department: String(dig(u, [["department"]]) || u?.department || ""),
    })).filter((x) => x.id);
    return { ok: true, items: out, error: "" };
  }

  async searchChats(q, limit = 20) {
    if (!this.ad.cmd_chat_search) {
      if (!this.ad.cmd_chats) {
        return { ok: false, items: [], error: "该平台不支持按群名搜索，请直接填 chat_id" };
      }
      // 企微没有群搜索，但有「最近 7 天有消息的群」；在本地按名称过滤。
      const all = await this.listChats(100, { all: true });
      if (!all.ok) return all;
      const needle = String(q || "").toLowerCase();
      const items = all.items
        .filter((c) => !needle || String(c.name || "").toLowerCase().includes(needle))
        .slice(0, Math.max(1, Math.min(Number(limit) || 20, 100)));
      return { ok: true, items, error: "" };
    }
    const { rc, json, raw } = await this.run(this.argv(this.ad.cmd_chat_search, { q, limit: String(limit) }));
    if (rc !== 0 || !json) return { ok: false, items: [], error: redact(raw || `rc=${rc}`) };
    const chats = dig(json, this.ad.f_search_chats || this.ad.f_chats) || [];
    const out = [];
    for (const c of chats) {
      const cid = dig(c, this.ad.f_chat_id) || c?.chat_id;
      if (!cid) continue;
      const mode = String(dig(c, this.ad.f_chat_mode) || "");
      out.push({
        chat_id: String(cid),
        name: String(dig(c, this.ad.f_chat_name) || ""),
        kind: chatKindOf(mode),
      });
    }
    return { ok: true, items: out, error: "" };
  }

  /**
   * 按 open_id 反查用户与会话（spec 0091，仅飞书）：返回真名与校验过 chat_mode=p2p 的 oc_ 会话。
   * p2p_chat_id 缺失、会话取不到或 chat_mode 不是 p2p 时 chat_id 留空，由调用方回退 ou_ key。
   */
  async resolveUserChat(openId) {
    const id = String(openId || "");
    if (this.platform !== "feishu" || !/^ou_/.test(id) || !this.ad.cmd_user_by_ids) {
      return { ok: false, unsupported: true, found: false, chat_id: "", name: "", verified: false, error: "unsupported" };
    }
    let r;
    try {
      r = await this.runRead(this.argv(this.ad.cmd_user_by_ids, { ids: id }), 20);
    } catch (e) {
      return { ok: false, found: false, chat_id: "", name: "", verified: false, error: String(e?.message || e).slice(0, 120) };
    }
    if (!r || r.rc !== 0 || !r.json || r.json.ok === false) {
      const err = describeCliError(r?.raw || `rc=${r?.rc}`);
      return { ok: false, found: false, chat_id: "", name: "", verified: false, error: err.summary || "cli_failed" };
    }
    const users = dig(r.json, [["data", "users"], ["data", "items"], ["users"], ["items"]]);
    const list = Array.isArray(users) ? users : [];
    const hit = list.find((u) => String(u?.open_id || u?.openId || u?.id || "") === id)
      || (list.length === 1 ? list[0] : null);
    if (!hit) {
      return { ok: false, found: false, chat_id: "", name: "", verified: false, error: "user_not_found" };
    }
    const name = String(hit.localized_name || hit.name || hit.user_name || hit.nickname || "").trim();
    const p2p = String(hit.p2p_chat_id || hit.p2pChatId || "");
    if (!p2p || !/^oc_/.test(p2p)) {
      return { ok: true, found: true, chat_id: "", name, verified: false, error: "" };
    }
    const info = await this.getChatInfo(p2p);
    if (info.ok && info.kind === "p2p") {
      return { ok: true, found: true, chat_id: p2p, name, verified: true, error: "" };
    }
    return {
      ok: true, found: true, chat_id: "", name, verified: false,
      error: info.ok ? `chat_mode_${info.kind}` : (info.error || "chat_info_failed"),
    };
  }

  /**
   * 取会话元数据（spec 0091，仅飞书）：kind 只分 p2p / group；失败不抛错。
   */
  async getChatInfo(chatId) {
    const id = String(chatId || "");
    if (this.platform !== "feishu" || !/^oc_/.test(id) || !this.ad.cmd_chat_get) {
      return { ok: false, unsupported: true, chat_id: id, kind: "", name: "", mode: "", error: "unsupported" };
    }
    let r;
    try {
      r = await this.runRead(this.argv(this.ad.cmd_chat_get, { chat_id: id }), 20);
    } catch (e) {
      return { ok: false, chat_id: id, kind: "", name: "", mode: "", error: String(e?.message || e).slice(0, 120) };
    }
    if (!r || r.rc !== 0 || !r.json || r.json.ok === false) {
      const err = describeCliError(r?.raw || `rc=${r?.rc}`);
      return { ok: false, chat_id: id, kind: "", name: "", mode: "", error: err.summary || "cli_failed" };
    }
    const data = dig(r.json, [["data"]]) || {};
    const mode = String(data.chat_mode || "");
    if (!mode) {
      return { ok: false, chat_id: id, kind: "", name: "", mode: "", error: "SCHEMA_MISMATCH" };
    }
    return {
      ok: true, chat_id: id, kind: chatKindOf(mode),
      name: String(data.name || "").trim(), mode, error: "",
    };
  }
}

const AT_BOUNDARY = /[\s，。！？、；：,.!?;:）)\]】}"'“”‘’]/;

function atToken(content, name) {
  const needle = "@" + name;
  let i = content.indexOf(needle);
  while (i >= 0) {
    const before = i === 0 ? "" : content[i - 1];
    const after = content[i + needle.length] || "";
    if ((!before || AT_BOUNDARY.test(before)) && (!after || AT_BOUNDARY.test(after))) return true;
    i = content.indexOf(needle, i + 1);
  }
  return false;
}

export function isMention(msg, selfId, selfNames) {
  const uids = (Array.isArray(selfId) ? selfId : [selfId])
    .map((v) => String(v || "")).filter(Boolean);
  const names = (selfNames || []).map((n) => String(n || "")).filter(Boolean);
  const mentions = (msg?.mentions || []).filter((m) => m && typeof m === "object");
  if (mentions.length) {
    // 有结构化 mentions 时只认 ID：别人 @“张三丰”不能被当成 @“张三”。
    if (uids.length) {
      for (const mt of mentions) {
        const mid = mt.id;
        const cands = [
          typeof mid === "object" ? mid?.open_id : mid,
          mid?.user_id, mid?.union_id, mt.open_id, mt.user_id, mt.union_id, mt.key,
          mt.openDingTalkId, mt.open_ding_talk_id,
        ];
        if (cands.some((c) => c && uids.includes(String(c)))) return true;
      }
      return false;
    }
    // 拿不到 self_id 时只接受 name 完全相等，不做子串兜底。
    for (const mt of mentions) {
      const nm = String(mt.name || "");
      if (nm && names.some((n) => n === nm)) return true;
    }
    return false;
  }
  const content = String(msg?.content || "");
  if (content.includes("@_user_")) return false;
  return names.some((n) => atToken(content, n));
}

export class IM {
  constructor({ dir = ENV_DIR, media = null } = {}) {
    this.dir = dir;
    this.media = media;
    this.adapters = {};
    this.env = (() => {
      try { return JSON.parse(fs.readFileSync(path.join(dir, "env.json"), "utf8")); } catch { return {}; }
    })();
  }

  adapter(platform) {
    if (!this.adapters[platform]) this.adapters[platform] = new Adapter(platform, { dir: this.dir });
    return this.adapters[platform];
  }

  /**
   * 只在唤醒时调用：下载一个会话里本批待回消息的媒体。
   * 未适配类型返回 unsupported=true，由 prompt 提示 agent 走 CLI。
   */
  async downloadMedia(platform, chatId, message, { timeoutMs = 20000 } = {}) {
    const spec = MEDIA_ADAPTERS[platform];
    if (!spec) return { ok: false, files: [], unsupported: true, error: "platform_not_supported" };
    const msgType = String(message?.msg_type || "");
    if (msgType === "sticker") return { ok: true, files: [], sticker: true, error: "" };
    if (!spec.types.includes(msgType)) {
      return { ok: false, files: [], unsupported: true, error: `unsupported_type:${msgType || "unknown"}` };
    }
    if (!this.media) return { ok: false, files: [], error: "media_unavailable" };
    let dir;
    try {
      dir = this.media.ensureMessageDir(platform, chatId, message.msg_id);
    } catch (e) {
      return { ok: false, files: [], error: `media_dir: ${e?.message || e}` };
    }
    try {
      return await this.adapter(platform).downloadMedia(message, { dir, timeoutMs, media: this.media });
    } catch (e) {
      return { ok: false, files: [], error: `${e?.name || "Error"}: ${e?.message || e}` };
    }
  }

  cliPath(platform) {
    try { return this.adapter(platform).cli; } catch { return ADAPTERS[platform]?.cli || ""; }
  }

  /**
   * 命中回执：平台没有反应命令就返回 unsupported（不 spawn、不报错），
   * 适配层异常也只回错误字符串；调用方把它当尽力而为。
   */
  async react(platform, a, b, c) {
    // 兼容旧调用 react(platform, msgId, emoji)；新调用带 chatId 供钉钉使用。
    const chatId = c === undefined ? "" : String(a || "");
    const msgId = c === undefined ? a : b;
    const emoji = c === undefined ? (b || "") : (c || "");
    let adapter;
    try {
      adapter = this.adapter(platform);
    } catch (e) {
      return { ok: false, unsupported: true, error: `adapter: ${e?.message || e}` };
    }
    if (!adapter.supportsReaction) {
      return { ok: false, unsupported: true, error: "reaction_unavailable" };
    }
    try {
      return await adapter.react(chatId, msgId, emoji);
    } catch (e) {
      return { ok: false, error: `${e?.name || "Error"}: ${e?.message || e}` };
    }
  }

  /** 私聊进度卡：只飞书；适配层异常只回错误字符串。 */
  async sendCard(platform, chatId, card, opts = {}) {
    if (platform !== "feishu") return { ok: false, unsupported: true, error: "card_unavailable" };
    let adapter;
    try { adapter = this.adapter(platform); } catch (e) {
      return { ok: false, unsupported: true, error: `adapter: ${e?.message || e}` };
    }
    if (!adapter.ad?.cmd_send_card) return { ok: false, unsupported: true, error: "card_unavailable" };
    try { return await adapter.sendCard(chatId, card, opts); } catch (e) {
      return { ok: false, error: `${e?.name || "Error"}: ${e?.message || e}` };
    }
  }

  async recallCard(platform, msgId) {
    if (platform !== "feishu") return { ok: false, unsupported: true, error: "card_unavailable" };
    let adapter;
    try { adapter = this.adapter(platform); } catch (e) {
      return { ok: false, unsupported: true, error: `adapter: ${e?.message || e}` };
    }
    if (!adapter.ad?.cmd_recall_card) return { ok: false, unsupported: true, error: "card_unavailable" };
    try { return await adapter.recallCard(msgId); } catch (e) {
      return { ok: false, error: `${e?.name || "Error"}: ${e?.message || e}` };
    }
  }

  async patchCard(platform, msgId, card) {
    if (platform !== "feishu") return { ok: false, unsupported: true, error: "card_unavailable" };
    let adapter;
    try { adapter = this.adapter(platform); } catch (e) {
      return { ok: false, unsupported: true, error: `adapter: ${e?.message || e}` };
    }
    if (!adapter.ad?.cmd_patch_card) return { ok: false, unsupported: true, error: "card_unavailable" };
    try { return await adapter.patchCard(msgId, card); } catch (e) {
      return { ok: false, error: `${e?.name || "Error"}: ${e?.message || e}` };
    }
  }
}
