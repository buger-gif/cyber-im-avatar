/**
 * watch-tool.js — DSH agent 工具 `im_watch` 的解析与执行（spec 0073）。
 *
 * 只认本机已经同步到 state 的会话：名称/ID 解析是确定性的，歧义就回候选，
 * 不猜、不跨平台猜。调用本身仍走 App.watchChat()，与面板同一条路径。
 */

import { resolveJoinDefault } from "./workspaces.js";

const KINDS = new Set(["p2p", "group"]);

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

/** 工具执行体：参数校验 → 解析 → 走同一条 watchChat；一次只开一个会话。永不抛错。 */
export async function watchViaTool(app, args = {}) {
  if (!args || typeof args !== "object") args = {};
  const platform = String(args.platform || "").trim();
  const query = String(args.chat || "").trim();
  const rawKind = String(args.kind || "").trim();
  if (rawKind && !KINDS.has(rawKind)) {
    return { ok: false, reason: "bad_request", hint: "kind 只能是 p2p 或 group。" };
  }
  const kind = rawKind;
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
  const hit = resolveWatchTarget(chats, { query, kind });
  if (!hit.ok) {
    if (hit.reason === "ambiguous") {
      return { ...hit, hint: "名称有歧义，换完整名称或直接用 chat_id。" };
    }
    if (hit.reason === "kind_mismatch") {
      return {
        ...hit,
        hint: `这个 chat_id 是${hit.actual_kind === "group" ? "群" : "私聊"}，与传入的 kind 不一致。`,
      };
    }
    return {
      ...hit,
      hint: "本机没有这个名称的已同步会话；先在面板拉一次，或改用 chat_id。",
    };
  }
  const chat = hit.chat;
  if (chat.blocked) {
    return { ok: false, reason: "blocked", hint: "这个会话已被屏蔽，先在面板取消屏蔽。" };
  }
  // 与面板「加入值守」、IM「启动」、自动分诊同序：未绑定的会话按加入默认落工作区；
  // 已绑定的会话传空串，watchChat 对它不动作，保持现状。
  const workspace = chat.workspace
    ? ""
    : resolveJoinDefault(app.state.listChats(), app.state.data.config);
  let r;
  try {
    r = await app.watchChat(platform, chat.chat_id, {
      reason: "tool", name: chat.name, kind: kindOf(chat), workspace,
    });
  } catch (e) {
    return { ok: false, reason: "watch_failed", hint: String(e?.message || e?.name || e).slice(0, 160) };
  }
  if (!r.ok) {
    return {
      ok: false, reason: r.reason || "watch_failed",
      hint: r.reason === "host_unavailable" ? "DSH 宿主还没就绪，稍后再试。" : "",
    };
  }
  const hint = r.open && r.open.ok === false
    ? `值守已开，但开场会话没起来：${r.open.reason || "未知原因"}`
    : (r.open && r.open.skipped === "running" ? "值守已开；已有轮次在跑，没有重复开场。" : "");
  return {
    ok: true, already: !!r.already,
    platform, chat_id: chat.chat_id,
    name: (r.chat && r.chat.name) || chat.name,
    kind: kindOf(chat), hint,
  };
}