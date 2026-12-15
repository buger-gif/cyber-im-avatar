/**
 * watch-tool.js — DSH agent 工具 `im_watch` 的解析与执行（spec 0073 / 0091）。
 *
 * 名称只在本机已经同步到 state 的会话里解析：确定性匹配，歧义就回候选，不猜、不跨平台猜。
 * 平台精确 ID（飞书 oc_ 会话 / ou_ 用户 open_id，企微、钉钉的会话 / 用户 ID）本地没有时
 * 不要求先同步，直接交给 App.watchChat() 建会话，与面板「加入值守」同一条路径。
 */

import { resolveJoinDefault } from "./workspaces.js";

const KINDS = new Set(["p2p", "group"]);

// 平台精确 ID 的形态。只用来判断「这不是名字，是 ID」，不做校验位检查。
const ID_RULES = {
  feishu: [
    { re: /^oc_[A-Za-z0-9_-]{4,}$/, role: "chat" },
    { re: /^ou_[A-Za-z0-9_-]{4,}$/, role: "user" },
  ],
  wecom: [
    { re: /^[A-Za-z0-9][A-Za-z0-9_.@-]{2,63}$/, role: "chat" },
  ],
  dingtalk: [
    { re: /^cidr[A-Za-z0-9_=+/.-]{4,}$/i, role: "conversation" },
    { re: /^Dd[A-Za-z0-9_=+/.-]{4,}$/, role: "open" },
    { re: /^[A-Za-z0-9][A-Za-z0-9_.@-]{2,63}$/, role: "user" },
  ],
};

function classifyId(platform, query) {
  for (const rule of ID_RULES[platform] || []) {
    if (rule.re.test(query)) return rule;
  }
  return null;
}

function kindOf(chat) {
  return chat && chat.kind === "group" ? "group" : "p2p";
}

function oneLine(value) {
  return String(value == null ? "" : value).replace(/\s+/g, " ").trim();
}

function ambiguous(matches) {
  return {
    ok: false,
    reason: "ambiguous",
    candidates: matches.slice(0, 5).map((c) =>
      `${oneLine(c.name) || c.chat_id} · ${kindOf(c) === "group" ? "群" : "私聊"} · ${c.chat_id}`),
  };
}

function kindMismatch(actual) {
  const actualKind = actual === "group" ? "group" : "p2p";
  return {
    ok: false, reason: "kind_mismatch", actual_kind: actualKind,
    hint: `这个会话是${actualKind === "group" ? "群" : "私聊"}，与传入的 kind 不一致。`,
  };
}

async function tryCall(fn) {
  try { return await fn(); } catch { return null; }
}

/**
 * 在已同步会话里定位目标。顺序：chat_id 精确 → 名称大小写敏感精确 →
 * 名称大小写不敏感精确 → 唯一子串（≥2 字）。同名不同 ID 一律回候选。
 */
export function resolveWatchTarget(chats, { query = "", kind = "" } = {}) {
  const q = String(query || "").trim();
  if (!q) return { ok: false, reason: "bad_request" };
  const wantedKind = kind === "group" || kind === "p2p" ? kind : "";
  const all = Array.isArray(chats) ? chats : [];
  const exactId = all.find((c) => String(c.chat_id) === q);
  if (exactId) {
    if (wantedKind && kindOf(exactId) !== wantedKind) {
      return { ok: false, reason: "kind_mismatch", actual_kind: kindOf(exactId) };
    }
    return { ok: true, chat: exactId };
  }
  const pool = all.filter((c) => !wantedKind || kindOf(c) === wantedKind);
  const exactName = pool.filter((c) => String(c.name || "") === q);
  if (exactName.length === 1) return { ok: true, chat: exactName[0] };
  if (exactName.length > 1) return ambiguous(exactName);
  const lower = q.toLowerCase();
  const insensitive = pool.filter((c) => oneLine(c.name).toLowerCase() === lower);
  if (insensitive.length === 1) return { ok: true, chat: insensitive[0] };
  if (insensitive.length > 1) return ambiguous(insensitive);
  if (q.length < 2) return { ok: false, reason: "not_found" };
  const sub = pool.filter((c) => oneLine(c.name).toLowerCase().includes(lower));
  if (sub.length === 1) return { ok: true, chat: sub[0] };
  if (sub.length > 1) return ambiguous(sub);
  return { ok: false, reason: "not_found" };
}

function getAdapter(app, platform) {
  try {
    return app.im && typeof app.im.adapter === "function" ? app.im.adapter(platform) : null;
  } catch {
    return null;
  }
}

/** 解析结果已是一个本机会话记录：照旧做 blocked 校验与工作区计算，再走 watchChat。 */
async function finishKnown(app, platform, chat) {
  if (chat.blocked) {
    return { ok: false, reason: "blocked", hint: "这个会话已被屏蔽，先在面板取消屏蔽。" };
  }
  // 与面板「加入值守」、IM「启动」、自动分诊同序：未绑定的会话按加入默认落工作区；
  // 已绑定的会话传空串，watchChat 对它不动作，保持现状。
  const workspace = chat.workspace
    ? ""
    : resolveJoinDefault(app.state.listChats(), app.state.data.config);
  return invokeWatch(app, platform, chat.chat_id, { name: chat.name, kind: kindOf(chat), workspace });
}

async function invokeWatch(app, platform, chatId, { name, kind, workspace }) {
  let r;
  try {
    r = await app.watchChat(platform, chatId, { reason: "tool", name, kind, workspace });
  } catch (e) {
    return { ok: false, reason: "watch_failed", hint: String(e?.message || e?.name || e).slice(0, 160) };
  }
  if (!r || !r.ok) {
    return {
      ok: false, reason: (r && r.reason) || "watch_failed",
      hint: r && r.reason === "host_unavailable" ? "DSH 宿主还没就绪，稍后再试。" : "",
    };
  }
  let hint = "";
  if (r.open && r.open.ok === false) {
    hint = `值守已开，但开场会话没起来：${r.open.reason || "未知原因"}`;
  } else if (r.open && r.open.skipped === "running") {
    hint = "值守已开；已有轮次在跑，没有重复开场。";
  }
  if (r.open && r.open.probe_error) {
    hint = `${hint ? `${hint} ` : ""}开场前没拉到最近消息：${oneLine(r.open.probe_error).slice(0, 140)}`;
  }
  return {
    ok: true, already: !!r.already,
    platform, chat_id: chatId,
    name: (r.chat && r.chat.name) || name || chatId,
    kind: (r.chat && r.chat.kind) || kind,
    hint,
  };
}

/**
 * 精确 ID 本地未命中：归一出可轮询、可发送的会话后直接 watchChat。
 * 飞书 ou_ 优先换成校验过 chat_mode=p2p 的 oc_；换不到才保留 ou_ key（读写全走 --user-id）。
 */
async function watchByExactId(app, platform, id, idForm, rawKind) {
  const adapter = getAdapter(app, platform);
  let targetId = id;
  let kind = rawKind || "p2p";
  let name = "";

  if (platform === "feishu" && idForm.role === "user") {
    if (rawKind === "group") return kindMismatch("p2p");
    kind = "p2p";
    const r = typeof adapter?.resolveUserChat === "function"
      ? await tryCall(() => adapter.resolveUserChat(id))
      : null;
    if (r && r.ok && r.found) {
      name = String(r.name || "").trim();
      if (r.chat_id && /^oc_/.test(r.chat_id)) targetId = r.chat_id;
    }
  } else if (platform === "feishu" && idForm.role === "chat") {
    const info = typeof adapter?.getChatInfo === "function"
      ? await tryCall(() => adapter.getChatInfo(id))
      : null;
    if (info && info.ok) {
      const actual = info.kind === "group" ? "group" : "p2p";
      if (rawKind && rawKind !== actual) return kindMismatch(actual);
      kind = actual;
      name = String(info.name || "").trim();
    }
  } else if (platform === "dingtalk" && (idForm.role === "open" || idForm.role === "user")) {
    if (rawKind === "group") return kindMismatch("p2p");
    kind = "p2p";
  }

  // 换成 oc_ 后若本机已有这条记录（可能被屏蔽 / 已绑定工作区），按已知会话规则处理。
  if (targetId !== id) {
    const local = app.state.listChats().find((c) =>
      c.platform === platform && String(c.chat_id) === targetId);
    if (local) return finishKnown(app, platform, local);
  }
  const workspace = resolveJoinDefault(app.state.listChats(), app.state.data.config);
  return invokeWatch(app, platform, targetId, { name, kind, workspace });
}

/** 工具执行体：参数校验 → 解析（本地名称 / 平台精确 ID）→ 走同一条 watchChat；一次只开一个会话。永不抛错。 */
export async function watchViaTool(app, args = {}) {
  if (!args || typeof args !== "object") args = {};
  const platform = String(args.platform || "").trim();
  const query = String(args.chat || "").trim();
  const rawKind = String(args.kind || "").trim();
  if (rawKind && !KINDS.has(rawKind)) {
    return { ok: false, reason: "bad_request", hint: "kind 只能是 p2p 或 group。" };
  }
  if (!platform || !query) {
    return { ok: false, reason: "bad_request", hint: "需要 platform（feishu/wecom/dingtalk）和 chat（名称或 chat_id）。" };
  }
  if (!app.supported(platform)) {
    return { ok: false, reason: "unsupported", hint: "插件壳只支持飞书 / 企业微信 / 钉钉。" };
  }
  if (app.state.data.paused) {
    return { ok: false, reason: "paused", hint: "轮询已暂停，先在面板恢复。" };
  }
  const chats = app.state.listChats().filter((c) => c.platform === platform);
  const hit = resolveWatchTarget(chats, { query, kind: rawKind });
  if (hit.ok) return finishKnown(app, platform, hit.chat);
  if (hit.reason === "ambiguous") {
    return { ...hit, hint: "名称有歧义，换完整名称或直接用 chat_id。" };
  }
  if (hit.reason === "kind_mismatch") {
    return {
      ...hit,
      hint: `这个 chat_id 是${hit.actual_kind === "group" ? "群" : "私聊"}，与传入的 kind 不一致。`,
    };
  }
  const idForm = classifyId(platform, query);
  if (idForm) return watchByExactId(app, platform, query, idForm, rawKind);
  return {
    ok: false, reason: "not_found",
    hint: "没找到该会话：本机已同步列表里没有匹配的名称，也不是可识别的会话 ID；可补全名称、改用平台的 chat_id / 用户 ID，或先在面板拉一次。",
  };
}
