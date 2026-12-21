import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { groupHash, State, RECENT_LIMIT, STATE_VERSION, isPendingMessage, messageMatches,
  normalizeConfig, publicConfig } from "../lib/state.js";

function tempState() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-state-"));
  const state = new State(dir);
  state.load();
  return { dir, state };
}

function msg(id, epoch, extra = {}) {
  return {
    msg_id: id, sender_id: "ou_other", sender_name: "对方",
    content: `正文-${id}`, ts: `t-${epoch}`, ts_epoch: epoch,
    kind: "dm", state: "new", ...extra,
  };
}

test("config clamps poll floor to 10 minutes and drops retired keys", () => {
  const cfg = normalizeConfig({
    poll: { interval_min: 1, per_chat_limit: 999, cooldown_sec: 9999 },
    dsh: { timeout: 1, profile: "headless" },
    ui: { skin: "studio" }, seed_targets: true,
  });
  assert.equal(cfg.poll.interval_min, 10);
  assert.equal(cfg.poll.per_chat_limit, 50);
  assert.equal(cfg.poll.cooldown_sec, 600);
  assert.equal(cfg.dsh.timeout, 120);
  assert.equal(cfg.dsh.turn_cap_sec, 3600);
  assert.equal(cfg.dsh.full_access, false);
  assert.equal(cfg.ui, undefined);
  assert.equal(cfg.seed_targets, undefined);
  assert.equal(cfg.dsh.profile, undefined);
  assert.equal(cfg.send_mode_default, "draft");
  assert.equal(publicConfig(cfg, true).resolved.dsh_ready, true);
});

test("send_mode_default defaults to draft and only accepts draft / auto", () => {
  assert.equal(normalizeConfig({}).send_mode_default, "draft");
  assert.equal(normalizeConfig({ send_mode_default: "auto" }).send_mode_default, "auto");
  assert.equal(normalizeConfig({ send_mode_default: "draft" }).send_mode_default, "draft");
  for (const bad of ["AUTO", "Auto", "manual", "full", "", null, true, 1, {}]) {
    assert.equal(normalizeConfig({ send_mode_default: bad }).send_mode_default, "draft", String(bad));
  }
  assert.equal(publicConfig({ send_mode_default: "auto" }, true).send_mode_default, "auto");
});

test("unreleased global send_mode migrates to send_mode_default and is dropped", () => {
  assert.equal(normalizeConfig({ send_mode: "auto" }).send_mode_default, "auto");
  assert.equal(normalizeConfig({ send_mode: "nonsense" }).send_mode_default, "draft");
  const cfg = normalizeConfig({ send_mode: "auto", send_mode_default: "draft" });
  assert.equal(cfg.send_mode_default, "draft", "新键优先");
  assert.equal(cfg.send_mode, undefined);
});

test("duty keeps retired state and last_hit_at through normalization", () => {
  const { state } = tempState();
  const chat = state.ensureChat("feishu", "oc_duty", { kind: "p2p" });
  const normalized = state.normalizeChat({
    platform: "feishu", chat_id: "oc_duty2", kind: "p2p",
    duty: { state: "retired", last_hit_at: 123, reason: "7 天没有新的命中" },
  }, "");
  assert.equal(normalized.duty.state, "retired");
  assert.equal(normalized.duty.last_hit_at, 123);
  assert.equal(chat.duty.last_hit_at, 0);
});

test("retire_after_days defaults to 7 and clamps to 0..365", () => {
  assert.equal(normalizeConfig({}).duty.retire_after_days, 7);
  assert.equal(normalizeConfig({ duty: { retire_after_days: 0 } }).duty.retire_after_days, 0);
  assert.equal(normalizeConfig({ duty: { retire_after_days: -1 } }).duty.retire_after_days, 0);
  assert.equal(normalizeConfig({ duty: { retire_after_days: 999 } }).duty.retire_after_days, 365);
});

test("close_after_days defaults to 2 and clamps to 0..30", () => {
  assert.equal(normalizeConfig({}).duty.close_after_days, 2);
  assert.equal(normalizeConfig({ duty: { close_after_days: 0 } }).duty.close_after_days, 0);
  assert.equal(normalizeConfig({ duty: { close_after_days: -1 } }).duty.close_after_days, 0);
  assert.equal(normalizeConfig({ duty: { close_after_days: 99 } }).duty.close_after_days, 30);
});

test("duty keeps closing state and close_at through normalization", () => {
  const { state } = tempState();
  const normalized = state.normalizeChat({
    platform: "feishu", chat_id: "oc_closing", kind: "p2p",
    duty: { state: "closing", trigger: "warm", close_at: 1234, reason: "任务已完成" },
  }, "");
  assert.equal(normalized.duty.state, "closing");
  assert.equal(normalized.duty.trigger, "warm");
  assert.equal(normalized.duty.close_at, 1234);
});

test("new chats keep send_mode empty until they become watched", () => {
  const { state } = tempState();
  state.data.config.send_mode_default = "auto";
  const chat = state.ensureChat("feishu", "oc_new", { kind: "p2p" });
  assert.equal(chat.send_mode, "");
});

test("loading an old global send_mode fixes watched chats and leaves unwatched empty", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-state-send-"));
  fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify({
    version: 2,
    config: { send_mode: "auto" },
    chats: {
      "feishu:oc_watched": {
        platform: "feishu", chat_id: "oc_watched", name: "值守中", kind: "p2p",
        watching: true, timer: 1,
      },
      "feishu:oc_idle": {
        platform: "feishu", chat_id: "oc_idle", name: "没值守", kind: "p2p",
        watching: false, timer: 0,
      },
      "feishu:oc_explicit": {
        platform: "feishu", chat_id: "oc_explicit", name: "显式草稿", kind: "p2p",
        watching: true, timer: 1, send_mode: "draft",
      },
    },
  }, null, 2));
  const state = new State(dir);
  state.load();
  assert.equal(state.data.config.send_mode_default, "auto");
  assert.equal(state.data.config.send_mode, undefined);
  assert.equal(state.getChat("feishu", "oc_watched").send_mode, "auto");
  assert.equal(state.getChat("feishu", "oc_idle").send_mode, "");
  assert.equal(state.getChat("feishu", "oc_explicit").send_mode, "draft");
});

test("command config defaults on, normalizes the keyword and keeps an empty keyword off", () => {
  const base = normalizeConfig({});
  assert.deepEqual(base.command, {
    enabled: true,
    start_keyword: "启动",
    reply_enabled: true,
    reply_text: "24 小时agent值班上线， @ 我即可触发服务",
  });
  assert.equal(normalizeConfig({ command: { enabled: false } }).command.enabled, false);
  assert.equal(normalizeConfig({ command: { enabled: "false" } }).command.enabled, false);
  assert.equal(normalizeConfig({ command: { enabled: 0 } }).command.enabled, false);
  assert.equal(normalizeConfig({ command: { enabled: "yes" } }).command.enabled, true);
  assert.equal(normalizeConfig({ command: { start_keyword: "  开工  值班 " } })
    .command.start_keyword, "开工 值班");
  assert.equal(normalizeConfig({ command: { start_keyword: "a\u0000  b" } })
    .command.start_keyword, "a b");
  assert.equal(normalizeConfig({ command: { start_keyword: "   " } })
    .command.start_keyword, "");
  assert.equal(normalizeConfig({ command: { start_keyword: "一二三四五六七八九十一二三四五六七八九十多" } })
    .command.start_keyword, "一二三四五六七八九十一二三四五六七八九十");
});

test("command reply defaults on, keeps an explicit off, and an empty text means no reply", () => {
  const base = normalizeConfig({}).command;
  assert.equal(base.reply_enabled, true);
  assert.match(base.reply_text, /24 小时/);
  assert.equal(normalizeConfig({ command: { reply_enabled: false } }).command.reply_enabled, false);
  assert.equal(normalizeConfig({ command: { reply_enabled: "off" } }).command.reply_enabled, false);
  assert.equal(normalizeConfig({ command: { reply_enabled: "yes" } }).command.reply_enabled, true);
  assert.equal(normalizeConfig({ command: { reply_text: "   " } }).command.reply_text, "");
  assert.equal(normalizeConfig({ command: { reply_text: "a\u0000\u200b  b" } })
    .command.reply_text, "a b");
  assert.equal(normalizeConfig({ command: { reply_text: "回".repeat(201) } })
    .command.reply_text.length, 200);
  // 老 state 只有两个键：合并默认后回执默认开，存量行为不被静默关掉。
  const legacy = normalizeConfig({ command: { enabled: true, start_keyword: "开工" } });
  assert.equal(legacy.command.reply_enabled, true);
  assert.equal(legacy.command.start_keyword, "开工");
});

test("chat command records default safely and a restart clears a half-open start", () => {
  const { dir, state } = tempState();
  const chat = state.ensureChat("feishu", "oc_cmd_state", { kind: "p2p" });
  assert.deepEqual(chat.command, {
    at: 0, keyword: "", msg_id: "", result: "", reason: "",
    reply: { at: 0, ok: false, msg_id: "", error: "" },
  });
  chat.command = {
    at: 123, keyword: "  启动 ", msg_id: "m1", result: "watched", reason: "x".repeat(200),
  };
  const normalized = state.normalizeChat(chat, "");
  assert.equal(normalized.command.keyword, "启动");
  assert.equal(normalized.command.result, "", "未知结果归一成空");
  assert.equal(normalized.command.reason.length, 160);
  state.save();

  const raw = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  raw.chats["feishu:oc_cmd_state"].command = {
    at: 456, keyword: "启动", msg_id: "m2", result: "starting", reason: "正在启动值班",
  };
  fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify(raw, null, 2));
  const reloaded = new State(dir);
  reloaded.load();
  const loaded = reloaded.getChat("feishu", "oc_cmd_state");
  assert.equal(loaded.command.result, "");
  assert.equal(loaded.command.msg_id, "");
  assert.match(loaded.command.reason, /进程重启/);
});

test("dsh.full_access only accepts explicit true", () => {
  assert.equal(normalizeConfig({ dsh: { full_access: true } }).dsh.full_access, true);
  assert.equal(normalizeConfig({ dsh: { full_access: 1 } }).dsh.full_access, true);
  assert.equal(normalizeConfig({ dsh: { full_access: "true" } }).dsh.full_access, true);
  assert.equal(normalizeConfig({ dsh: { full_access: "yes" } }).dsh.full_access, false);
  assert.equal(normalizeConfig({ dsh: { full_access: false } }).dsh.full_access, false);
});

test("dsh.ack_reaction defaults on and only explicit off disables it", () => {
  assert.equal(normalizeConfig({}).dsh.ack_reaction, true);
  assert.equal(normalizeConfig({ dsh: {} }).dsh.ack_reaction, true);
  assert.equal(normalizeConfig({ dsh: { ack_reaction: true } }).dsh.ack_reaction, true);
  assert.equal(normalizeConfig({ dsh: { ack_reaction: "yes" } }).dsh.ack_reaction, true);
  for (const off of [false, 0, "0", "false", "no", "off", ""]) {
    assert.equal(normalizeConfig({ dsh: { ack_reaction: off } }).dsh.ack_reaction, false, String(off));
  }
});

test("dsh.tools_non_duty defaults on and only explicit off disables it", () => {
  assert.equal(normalizeConfig({}).dsh.tools_non_duty, true);
  assert.equal(normalizeConfig({ dsh: {} }).dsh.tools_non_duty, true);
  assert.equal(normalizeConfig({ dsh: { tools_non_duty: true } }).dsh.tools_non_duty, true);
  assert.equal(normalizeConfig({ dsh: { tools_non_duty: "yes" } }).dsh.tools_non_duty, true);
  for (const off of [false, 0, "0", "false", "no", "off", ""]) {
    assert.equal(normalizeConfig({ dsh: { tools_non_duty: off } }).dsh.tools_non_duty, false, String(off));
  }
});

test("fast lane interval clamps to 0 or 20..interval", () => {
  assert.equal(normalizeConfig({}).poll.fast_sec, 60);
  assert.equal(normalizeConfig({ poll: { fast_sec: 0 } }).poll.fast_sec, 0);
  assert.equal(normalizeConfig({ poll: { fast_sec: 5 } }).poll.fast_sec, 20);
  assert.equal(normalizeConfig({ poll: { fast_sec: 9999 } }).poll.fast_sec, 600);
  // 快车道不能比慢车道还慢
  assert.equal(normalizeConfig({ poll: { fast_sec: 120, interval_min: 10 } }).poll.fast_sec, 120);
  assert.equal(normalizeConfig({ poll: { fast_sec: 900, interval_min: 10 } }).poll.fast_sec, 600);
});

test("old 0.3 config keys translate without leaking into runtime config", () => {
  const cfg = normalizeConfig({
    poll_interval: 600, recent_chats: 12, per_chat_limit: 8,
    backfill_hours: 24, poll_watched_only: true, port: 8765,
    chatlist_interval: 300, platforms: ["feishu"],
  });
  assert.equal(cfg.poll.interval_min, 10);
  assert.equal(cfg.poll.dm_recent, 12);
  assert.equal(cfg.poll.per_chat_limit, 8);
  assert.equal(cfg.poll.backfill_hours, 24);
  assert.equal(cfg.poll.dm_scope, "watched");
  for (const k of ["poll_interval", "recent_chats", "per_chat_limit", "backfill_hours",
    "poll_watched_only", "port", "chatlist_interval"]) {
    assert.equal(cfg[k], undefined, k);
  }
});

test("plugin platforms whitelist keeps the three supported platforms", () => {
  assert.deepEqual(normalizeConfig({ platforms: ["dingtalk"] }).platforms, ["dingtalk"]);
  assert.deepEqual(normalizeConfig({ platforms: ["dingtalk", "feishu", "slack"] }).platforms,
    ["dingtalk", "feishu"]);
  assert.deepEqual(normalizeConfig({}).platforms, ["feishu", "wecom"]);
  assert.deepEqual(normalizeConfig({ platforms: [] }).platforms, ["feishu", "wecom"]);
});

test("new group defaults to timer=-1, dm defaults to timer=0", () => {
  const { state } = tempState();
  assert.equal(state.ensureChat("feishu", "oc_group", { kind: "group" }).timer, -1);
  assert.equal(state.ensureChat("feishu", "oc_dm", { kind: "p2p" }).timer, 0);
});

test("target display names stay unique without touching existing names", () => {
  const { state } = tempState();
  const a = state.ensureChat("feishu", "oc_a", { name: "同名", kind: "p2p", target: true });
  const b = state.ensureChat("feishu", "oc_b", { name: "同名", kind: "p2p", target: true });
  const c = state.ensureChat("feishu", "oc_c", { name: "同名", kind: "p2p", target: false });
  assert.equal(a.name, "同名");
  assert.equal(b.name, "同名 (2)");
  assert.equal(c.name, "同名");
});

test("recent keeps 10 context rows but never evicts undelivered hits", () => {
  const { state } = tempState();
  const chat = state.ensureChat("feishu", "oc_x", { name: "X", kind: "p2p" });
  const rows = [];
  for (let i = 0; i < 12; i += 1) rows.push(msg(`m${i}`, 100 + i));
  state.mergeRecent(chat, rows);
  assert.equal(chat.recent.length, 12, "未投递的命中不能被 10 条挤掉");
  assert.equal(chat.recent[0].msg_id, "m11");
  assert.ok(chat.recent.every((m) => m.content));

  // 投递之后回到上下文窗口：只留最新 10 条。
  state.markDelivered(chat, chat.recent.map((m) => m.msg_id));
  state.mergeRecent(chat, []);
  assert.equal(chat.recent.length, RECENT_LIMIT);
  assert.equal(chat.recent.at(-1).msg_id, "m2");

  // 已处理（ignored）的行不受保护，按窗口收口。
  const other = state.ensureChat("feishu", "oc_y", { name: "Y", kind: "p2p" });
  const ignored = [];
  for (let i = 0; i < 12; i += 1) ignored.push(msg(`i${i}`, 100 + i, { state: "ignored" }));
  state.mergeRecent(other, ignored);
  assert.equal(other.recent.length, RECENT_LIMIT);

  state.setMessageState("feishu", "m11", "replied");
  assert.equal(chat.recent.find((m) => m.msg_id === "m11").content, "");
});

test("pendingUndelivered / markDelivered / seen ring", () => {
  const { state } = tempState();
  const chat = state.ensureChat("feishu", "oc_x", { name: "X", kind: "p2p" });
  state.mergeRecent(chat, [
    msg("m1", 101), msg("m2", 102, { kind: "mention" }), msg("m3", 103, { state: "ignored" }),
  ]);
  assert.deepEqual(state.pendingUndelivered(chat).map((m) => m.msg_id), ["m2", "m1"], "新消息优先");
  assert.equal(state.markDelivered(chat, ["m1"]), 1);
  assert.equal(state.markDelivered(chat, ["m1"]), 0, "重复标记是幂等的");
  assert.deepEqual(state.pendingUndelivered(chat).map((m) => m.msg_id), ["m2"]);
  assert.equal(state.markSeen(chat, ["m1", "m2", "m1"]), 2);
  assert.equal(state.hasSeen(chat, "m2"), true);
  assert.equal(state.hasSeen(chat, "zzz"), false);
  assert.deepEqual(chat.seen, ["m2", "m1"]);
});

test("markEarlierReplied only closes delivered rows", () => {
  const { state } = tempState();
  const chat = state.ensureChat("feishu", "oc_x", { name: "X", kind: "p2p" });
  state.mergeRecent(chat, [msg("seen", 101), msg("unseen", 102)]);
  state.markDelivered(chat, ["seen"]);
  state.markEarlierReplied(chat, 200);
  assert.equal(chat.recent.find((m) => m.msg_id === "seen").state, "replied");
  assert.equal(chat.recent.find((m) => m.msg_id === "unseen").state, "new", "没投递过的不能被吞");
});

test("mergeRecent dedupes by msg_id and keeps newest first", () => {
  const { state } = tempState();
  const chat = state.ensureChat("feishu", "oc_x", {});
  state.mergeRecent(chat, [msg("a", 100), msg("b", 200)]);
  state.mergeRecent(chat, [msg("b", 200), msg("c", 300)]);
  assert.deepEqual(chat.recent.map((m) => m.msg_id), ["c", "b", "a"]);
});

test("pending counts/ignored cleanup derive from recent only", () => {
  const { state } = tempState();
  const a = state.ensureChat("feishu", "oc_a", {});
  const b = state.ensureChat("feishu", "oc_b", {});
  a.watching = true;
  b.watching = false;
  a.recent = [msg("a1", 3), msg("a2", 2, { state: "opened" })];
  b.recent = [msg("b1", 1)];
  assert.deepEqual(state.counts(), { unread: 2, todo: 3, unread_dm: 2, unread_mention: 0 });
  assert.equal(state.pendingCount(a), 2);
  assert.equal(state.ignoreUnwatched(), 1);
  assert.equal(b.recent[0].state, "ignored");
  assert.equal(b.recent[0].content, "");
});

test("state survives save/reload and stale active wake becomes failed", () => {
  const { dir, state } = tempState();
  const chat = state.ensureChat("feishu", "oc_x", { name: "X" });
  chat.watching = true;
  state.mergeRecent(chat, [msg("m1", 10)]);
  chat.wake = { at: 1, failed: false, turn_id: "t", active: true };
  state.save();

  const again = new State(dir);
  again.load();
  const loaded = again.getChat("feishu", "oc_x");
  assert.equal(loaded.recent[0].msg_id, "m1");
  assert.equal(loaded.wake.active, false);
  assert.equal(loaded.wake.failed, true);
  assert.equal(loaded.last_turn.reason, "restarted");
});

test("state.json is private and keeps a backup", () => {
  const { dir, state } = tempState();
  state.ensureChat("feishu", "oc_x", {});
  state.save();
  state.save();
  assert.equal(fs.statSync(path.join(dir, "state.json")).mode & 0o777, 0o600);
  assert.ok(fs.existsSync(path.join(dir, "state.json.bak")));
});

test("slim save omits payload for unwatched chats and reloads with defaults", () => {
  const { dir, state } = tempState();
  const idle = state.ensureChat("feishu", "oc_idle", { name: "陌生群", kind: "group" });
  idle.last_sync = 1000; idle.last_epoch = 1000;
  state.mergeRecent(idle, [msg("m1", 1000, { content: "旧消息" })]);
  const kept = state.ensureChat("feishu", "oc_kept", { name: "客户群", kind: "group" });
  kept.watching = true;
  state.mergeRecent(kept, [msg("m2", 2000, {
    content: "要回",
    app_link: "https://applink.feishu.cn/client/chat/open?openChatId=oc_kept&position=42",
  })]);
  state.save();
  const raw = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.equal(raw.chats["feishu:oc_idle"].recent, undefined, "非值守会话不落预览正文");
  assert.equal(raw.chats["feishu:oc_idle"].seen, undefined, "非值守会话不落去重环");
  assert.equal(raw.chats["feishu:oc_idle"].duty, undefined, "默认 duty 空壳不落盘");
  assert.equal(raw.chats["feishu:oc_kept"].recent.length, 1);
  assert.equal(raw.chats["feishu:oc_kept"].recent[0].app_link, undefined, "飞书链接不落盘");
  assert.equal(raw.chats["feishu:oc_kept"].recent[0].app_pos, 42, "只落跳转位置");
  assert.equal(raw.desk.baseline_group_ids, undefined, "与 baselines.feishu.group_ids 重复的字段不落盘");
  assert.ok(!fs.readFileSync(path.join(dir, "state.json"), "utf8").includes("\n  "), "紧凑序列化");
  const again = new State(dir);
  again.load();
  assert.equal(again.getChat("feishu", "oc_idle").recent.length, 0, "读回按默认值补全");
  assert.equal(again.getChat("feishu", "oc_idle").duty.state, "none");
  assert.equal(again.getChat("feishu", "oc_kept").recent[0].msg_id, "m2");
  assert.equal(again.getChat("feishu", "oc_kept").recent[0].app_link,
    "https://applink.feishu.cn/client/chat/open?openChatId=oc_kept&position=42",
    "读回时按会话重建完整链接");
});

test("baseline group ids are written as a hash blob and reload", () => {
  const { dir, state } = tempState();
  state.data.desk.baselines.feishu = {
    at: 100, full_at: 100, group_ids: ["oc_a", "oc_b"],
  };
  state.save();
  const raw = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  const base = raw.desk.baselines.feishu;
  assert.equal(base.group_ids, undefined, "群 ID 原文不落盘");
  assert.equal(base.group_count, 2);
  assert.ok(base.group_hash_blob, "只落一段指纹 blob");
  const again = new State(dir);
  again.load();
  assert.deepEqual(again.data.desk.baselines.feishu.group_hashes.sort(),
    [groupHash("oc_a"), groupHash("oc_b")].sort(), "读回还原指纹集合");
});

test("pruneInactive drops idle shells but keeps watched / blocked / bound chats", () => {
  const { state } = tempState();
  const old = Date.now() / 1000 - 40 * 86400;
  const idle = state.ensureChat("feishu", "oc_idle", {});
  idle.last_sync = old; idle.last_epoch = old;
  const watched = state.ensureChat("feishu", "oc_watched", {});
  watched.watching = true; watched.last_sync = old;
  const blocked = state.ensureChat("feishu", "oc_blocked", {});
  blocked.blocked = true; blocked.last_sync = old;
  const bound = state.ensureChat("feishu", "oc_bound", {});
  bound.dsh_session = "session-1"; bound.last_sync = old;
  assert.equal(state.pruneInactive(), 1);
  assert.equal(state.getChat("feishu", "oc_idle"), null);
  assert.ok(state.getChat("feishu", "oc_watched"));
  assert.ok(state.getChat("feishu", "oc_blocked"));
  assert.ok(state.getChat("feishu", "oc_bound"));
});

test("pruneInactive enforces the chat cap by oldest last_sync", () => {
  const { state } = tempState();
  const now = Date.now() / 1000;
  for (let i = 0; i < 6; i += 1) {
    const c = state.ensureChat("feishu", `oc_cap_${i}`, {});
    c.last_sync = now - i * 60;
  }
  assert.equal(state.pruneInactive({ maxChats: 4 }), 2);
  assert.equal(state.getChat("feishu", "oc_cap_5"), null, "最久没动静的先删");
  assert.equal(state.getChat("feishu", "oc_cap_4"), null);
  assert.ok(state.getChat("feishu", "oc_cap_0"));
  assert.ok(state.getChat("feishu", "oc_cap_1"));
});

test("the .bak copy is throttled but still exists after the first overwrite", () => {
  const { dir, state } = tempState();
  const chat = state.ensureChat("feishu", "oc_bak", {});
  chat.last_epoch = 1;
  state.save();
  assert.ok(!fs.existsSync(path.join(dir, "state.json.bak")), "首次还没有旧文件可备份");
  state.save();
  assert.ok(fs.existsSync(path.join(dir, "state.json.bak")));
  const bak = fs.readFileSync(path.join(dir, "state.json.bak"), "utf8");
  chat.last_epoch = 2;
  state.save();
  assert.equal(fs.readFileSync(path.join(dir, "state.json.bak"), "utf8"), bak, "10 分钟内不重复拷贝");
});

test("old state without last_msg_id / media fields loads with safe defaults", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-state-old-"));
  fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify({
    version: 1,
    chats: {
      "feishu:oc_old": {
        platform: "feishu", chat_id: "oc_old", name: "旧会话", kind: "p2p",
        watching: true, last_epoch: 100,
        recent: [{ msg_id: "m1", sender_id: "ou_1", sender_name: "客户", content: "旧正文",
                   ts: "t1", ts_epoch: 100, kind: "dm", state: "new" }],
      },
    },
  }, null, 2));
  const state = new State(dir);
  state.load();
  const chat = state.getChat("feishu", "oc_old");
  assert.equal(chat.last_msg_id, "");
  assert.deepEqual(Object.keys(chat.recent[0]), [
    "msg_id", "sender_id", "sender_name", "content", "ts", "ts_epoch", "kind", "state", "skip",
    "msg_type", "app_link", "media_id", "media_paths", "reply_to", "quote", "delivered_at",
    "missed_at",
  ]);
  assert.equal(chat.recent[0].skip, "", "老数据没有 skip，读出来是空串");
  assert.equal(chat.recent[0].msg_type, "");
  assert.deepEqual(chat.recent[0].media_paths, []);
  assert.equal(chat.recent[0].reply_to, "");
  assert.equal(chat.recent[0].quote, null);
});

test("mergeRecent fills media metadata without rolling back state or content", () => {
  const { state } = tempState();
  const chat = state.ensureChat("feishu", "oc_x", {});
  state.mergeRecent(chat, [msg("m1", 100)]);
  state.setMessageState("feishu", "m1", "replied");
  state.mergeRecent(chat, [msg("m1", 100, {
    msg_type: "image", app_link: "https://example.invalid/open", media_id: "img_1",
    media_paths: ["/tmp/media/img.png"], content: "不应覆盖",
  })]);
  const row = chat.recent[0];
  assert.equal(row.msg_type, "image");
  assert.equal(row.app_link, "https://example.invalid/open");
  assert.equal(row.media_id, "img_1");
  assert.deepEqual(row.media_paths, ["/tmp/media/img.png"]);
  assert.equal(row.state, "replied");
  assert.equal(row.content, "");
});

test("pruneMediaPaths removes deleted files and keeps live ones", () => {
  const { state } = tempState();
  const chat = state.ensureChat("feishu", "oc_x", {});
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-media-prune-"));
  const live = path.join(dir, "a.png");
  fs.writeFileSync(live, "x");
  state.mergeRecent(chat, [msg("m1", 100, {
    media_paths: [live, path.join(dir, "gone.png")],
  })]);
  assert.equal(state.pruneMediaPaths(), true);
  assert.deepEqual(chat.recent[0].media_paths, [live]);
});

test("warm key has default, clamps to 0..1440, and 0 disables", () => {
  const cfg = normalizeConfig({});
  assert.equal(cfg.dsh.warm_min, 55);
  assert.equal(normalizeConfig({ dsh: { warm_min: 0 } }).dsh.warm_min, 0);
  assert.equal(normalizeConfig({ dsh: { warm_min: 99999 } }).dsh.warm_min, 1440);
  assert.equal(normalizeConfig({ dsh: { turn_cap_sec: -5 } }).dsh.turn_cap_sec, 0);
  assert.equal(normalizeConfig({ dsh: { turn_cap_sec: 99999 * 24 } }).dsh.turn_cap_sec, 86400);
});

test("retired idle_reset_min is dropped from old configs", () => {
  const cfg = normalizeConfig({ dsh: { idle_reset_min: 90, warm_min: 55 } });
  assert.equal("idle_reset_min" in cfg.dsh, false);
  assert.equal(cfg.dsh.warm_min, 55);
});

test("old state gets warm/reset defaults; setSession records the reset reason", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-state-life-"));
  fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify({
    version: 1,
    chats: {
      "feishu:oc_life": {
        platform: "feishu", chat_id: "oc_life", name: "旧会话", kind: "p2p",
        watching: true, dsh_session: "session-1", recent: [],
      },
    },
  }, null, 2));
  const state = new State(dir);
  state.load();
  const chat = state.getChat("feishu", "oc_life");
  assert.equal(chat.last_warm_at, 0);
  assert.equal(chat.last_warm_ok, null);
  assert.deepEqual(chat.last_reset, { at: 0, reason: "" });

  chat.last_warm_at = 123;
  chat.last_warm_ok = true;
  state.setSession(chat, "", "idle");
  assert.equal(chat.dsh_session, "");
  assert.equal(chat.session_turns, 0);
  assert.equal(chat.last_reset.reason, "idle");
  assert.ok(chat.last_reset.at > 0);
  // 保温结果属于旧会话：换会话后面板不该显示上一个会话的“上次保温”。
  assert.equal(chat.last_warm_at, 0);
  assert.equal(chat.last_warm_ok, null);

  // 已有空绑定再清一次不覆盖上次原因，也不报错。
  state.setSession(chat, "", "manual");
  assert.equal(chat.last_reset.reason, "idle");
});

test("session_pinned defaults false, requires a bound session, and is version-2 storage", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-state-pin-"));
  fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify({
    version: 2,
    chats: {
      "feishu:oc_old": {
        platform: "feishu", chat_id: "oc_old", name: "旧会话", kind: "p2p",
        watching: true, recent: [],
      },
      "feishu:oc_pinned": {
        platform: "feishu", chat_id: "oc_pinned", name: "已固定", kind: "p2p",
        watching: true, dsh_session: "session-existing", session_pinned: true, recent: [],
      },
      "feishu:oc_stale": {
        platform: "feishu", chat_id: "oc_stale", name: "空绑定", kind: "p2p",
        watching: true, dsh_session: "", session_pinned: true, recent: [],
      },
    },
  }, null, 2));
  const state = new State(dir);
  state.load();
  assert.equal(STATE_VERSION, 2, "固定字段不需要提升状态版本");
  assert.equal(state.data.version, 2);
  assert.equal(state.getChat("feishu", "oc_old").session_pinned, false);
  assert.equal(state.getChat("feishu", "oc_pinned").session_pinned, true);
  assert.equal(state.getChat("feishu", "oc_stale").session_pinned, false, "无 dsh_session 时归一为 false");

  state.save();
  const raw = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.equal(raw.chats["feishu:oc_old"].session_pinned, undefined, "默认 false 不落盘");
  assert.equal(raw.chats["feishu:oc_stale"].session_pinned, undefined);
  assert.equal(raw.chats["feishu:oc_pinned"].session_pinned, true);
  const again = new State(dir);
  again.load();
  assert.equal(again.getChat("feishu", "oc_old").session_pinned, false);
  assert.equal(again.getChat("feishu", "oc_pinned").session_pinned, true);
  assert.equal(again.getChat("feishu", "oc_pinned").dsh_session, "session-existing");
});

test("version 1 DMs migrate to wake_mode=all once and keep an explicit mention afterwards", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-state-wake-"));
  fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify({
    version: 1,
    chats: {
      "feishu:oc_dm": {
        platform: "feishu", chat_id: "oc_dm", name: "旧私聊", kind: "p2p",
        watching: true, wake_mode: "mention", recent: [],
      },
      "feishu:oc_grp": {
        platform: "feishu", chat_id: "oc_grp", name: "旧群", kind: "group",
        watching: true, timer: 1, wake_mode: "all", recent: [],
      },
    },
  }, null, 2));

  const state = new State(dir);
  state.load();
  assert.equal(state.data.version, STATE_VERSION);
  // 老数据里私聊的 mention 只是群策略默认值，私聊当时恒为 dm，按真实行为落成 all。
  assert.equal(state.getChat("feishu", "oc_dm").wake_mode, "all");
  assert.equal(state.getChat("feishu", "oc_grp").wake_mode, "all", "群的选择不受迁移影响");

  state.save();
  const saved = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.equal(saved.version, STATE_VERSION);

  // 迁移只做一次：用户改成只认 @ 后，重新加载不能被改回 all。
  const dm = state.getChat("feishu", "oc_dm");
  dm.wake_mode = "mention";
  state.save();
  const again = new State(dir);
  again.load();
  assert.equal(again.getChat("feishu", "oc_dm").wake_mode, "mention");
});

test("new chats default to group mention / DM all", () => {
  const { state } = tempState();
  assert.equal(state.ensureChat("feishu", "oc_new_dm", { name: "新私聊" }).wake_mode, "all");
  assert.equal(state.ensureChat("feishu", "oc_new_grp", { name: "新群", kind: "group" }).wake_mode, "mention");
});

test("kind correction keeps the chosen wake_mode but keeps watched groups pulling", () => {
  const { state } = tempState();
  const chat = state.ensureChat("feishu", "oc_kind", { name: "先当私聊" });
  assert.equal(chat.wake_mode, "all");
  assert.equal(chat.timer, 0);
  chat.watching = true;
  state.ensureChat("feishu", "oc_kind", { name: "其实是群", kind: "group" });
  assert.equal(chat.kind, "group");
  assert.equal(chat.wake_mode, "all", "用户选的「全部消息」在两种 kind 下同名同义，不该被纠正改写");
  assert.equal(chat.timer, 1, "认成群后仍要 timer=1，否则静默不再拉");

  // 反向：群 → 私聊不动关注程度与 timer。
  const g = state.ensureChat("feishu", "oc_kind2", { name: "群", kind: "group" });
  g.watching = true;
  g.timer = 1;
  state.ensureChat("feishu", "oc_kind2", { kind: "p2p" });
  assert.equal(g.kind, "p2p");
  assert.equal(g.wake_mode, "mention");
  assert.equal(g.timer, 1, "私聊 timer=-1 才表示不盯；1 保持拉取");
});

test("cmd pointers survive normalization and never count as pending", () => {
  const { state } = tempState();
  const chat = state.ensureChat("feishu", "oc_cmd", { name: "对象", kind: "p2p" });
  chat.watching = true;
  state.mergeRecent(chat, [
    { msg_id: "c1", sender_id: "ou_me", sender_name: "我", content: "@我 帮我回一句",
      ts: "t1", ts_epoch: 100, kind: "cmd", state: "new" },
    { msg_id: "c2", sender_id: "ou_other", sender_name: "对方", content: "在吗",
      ts: "t2", ts_epoch: 101, kind: "dm", state: "new" },
  ]);
  const cmd = chat.recent.find((m) => m.msg_id === "c1");
  assert.equal(cmd.kind, "cmd", "normalize 不能把 cmd 降级成 fyi");
  assert.equal(cmd.content, "@我 帮我回一句");
  assert.equal(isPendingMessage(cmd, chat), false);
  assert.equal(messageMatches(cmd, "todo"), false);
  assert.equal(messageMatches(cmd, "unread"), false);
  assert.equal(messageMatches(cmd, "all"), true, "「全部」筛选里能看到本人指令");
  assert.equal(state.pendingCount(chat), 1, "只有对面那条算待回");
  assert.equal(state.counts().unread, 1);
});

test("join_workspace only keeps a trimmed string and defaults to empty", () => {
  assert.equal(normalizeConfig({}).join_workspace, "");
  assert.equal(normalizeConfig({ join_workspace: "  /tmp/工作区  " }).join_workspace, "/tmp/工作区");
  for (const bad of [null, true, 1, {}, []]) {
    assert.equal(normalizeConfig({ join_workspace: bad }).join_workspace, "", String(bad));
  }
  assert.equal(publicConfig(normalizeConfig({ join_workspace: "/tmp/工作区" }), false).join_workspace,
    "/tmp/工作区");
});

test("recent rows keep only known skip reasons", () => {
  const { state } = tempState();
  const chat = state.ensureChat("feishu", "oc_skip", { name: "客户", kind: "p2p" });
  state.mergeRecent(chat, [
    msg("s1", 1, { kind: "fyi", state: "ignored", skip: "no-mention" }),
    msg("s2", 2, { kind: "fyi", state: "ignored", skip: "made-up" }),
    msg("s3", 3, { kind: "dm", state: "new" }),
  ]);
  assert.equal(chat.recent.find((m) => m.msg_id === "s1").skip, "no-mention");
  assert.equal(chat.recent.find((m) => m.msg_id === "s2").skip, "", "未知原因归空，不污染聚合");
  assert.equal(chat.recent.find((m) => m.msg_id === "s3").skip, "", "进批次的行没有原因码");
});

test("progress card config defaults off and chat override is tri-state", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-state-progress-"));
  const state = new State(dir);
  state.load();
  assert.equal(state.data.config.dsh.progress_card, false);
  assert.equal(state.data.config.dsh.progress_card_group, false);
  const chat = state.ensureChat("feishu", "oc_progress_state", { name: "示例", kind: "p2p" });
  assert.equal(chat.progress_card, null);
  assert.deepEqual(chat.progress.ids, []);
  assert.deepEqual(chat.progress.counts, { research: 0, files: 0, ops: 0, parallel: 0 });
  chat.progress_card = true;
  state.save();
  const again = new State(dir);
  again.load();
  assert.equal(again.getChat("feishu", "oc_progress_state").progress_card, true);
  again.getChat("feishu", "oc_progress_state").progress_card = false;
  again.save();
  const third = new State(dir);
  third.load();
  assert.equal(third.getChat("feishu", "oc_progress_state").progress_card, false);
  assert.equal(normalizeConfig({ dsh: { progress_card: "false" } }).dsh.progress_card, false);
  assert.equal(normalizeConfig({ dsh: { progress_card: "true" } }).dsh.progress_card, true);
  assert.equal(normalizeConfig({ dsh: { progress_card_group: "true" } }).dsh.progress_card_group, true);
  assert.equal(normalizeConfig({ dsh: {} }).dsh.progress_card_group, false);
});

test("recent keeps reply_to / quote only while the body is kept", () => {
  const { state } = tempState();
  const chat = state.ensureChat("feishu", "oc_x", {});
  state.mergeRecent(chat, [msg("m1", 10, {
    reply_to: "om_0",
    quote: {
      msg_id: "om_0", sender_id: "ou_a", sender_name: "张三", content: "原文",
      ts: "t0", msg_type: "text", junk: "drop me",
    },
  })]);
  const row = chat.recent[0];
  assert.equal(row.reply_to, "om_0");
  assert.deepEqual(Object.keys(row.quote),
    ["msg_id", "sender_id", "sender_name", "content", "ts", "msg_type"]);
  assert.equal(row.quote.content, "原文");
  state.setMessageState("feishu", "m1", "replied");
  assert.equal(row.quote, null, "正文清了引用也清");
  assert.equal(row.reply_to, "", "引用指针也清，避免面板把「已处理」显示成「取不到」");
});

test("old state rows without quote fields normalize to empty and null", () => {
  const { dir } = tempState();
  fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify({
    version: STATE_VERSION,
    chats: { "feishu:oc_old": { platform: "feishu", chat_id: "oc_old", recent: [msg("m1", 10)] } },
  }));
  const state = new State(dir);
  state.load();
  const row = state.getChat("feishu", "oc_old").recent[0];
  assert.equal(row.reply_to, "");
  assert.equal(row.quote, null);
});

test("mergeRecent backfills a quote onto an existing pointer without touching state or content", () => {
  const { state } = tempState();
  const chat = state.ensureChat("feishu", "oc_x", {});
  state.mergeRecent(chat, [msg("m1", 10)]);
  const row = chat.recent[0];
  state.mergeRecent(chat, [msg("m1", 10, {
    content: "新正文不该覆盖", state: "opened", reply_to: "om_0",
    quote: { msg_id: "om_0", content: "原文", msg_type: "text", ts: "t0" },
  })]);
  assert.equal(row.content, "正文-m1");
  assert.equal(row.state, "new");
  assert.equal(row.reply_to, "om_0");
  assert.equal(row.quote.content, "原文");
});

test("old state seeds the seen ring from recent so triggered ids have a record", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-seen-"));
  fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify({
    version: 2,
    chats: {
      "feishu:oc_seed": {
        platform: "feishu", chat_id: "oc_seed", watching: true, last_epoch: 100,
        recent: [
          { msg_id: "s1", sender_id: "ou_a", content: "一", ts: "t1", ts_epoch: 100, kind: "dm", state: "replied" },
          { msg_id: "s2", sender_id: "ou_a", content: "二", ts: "t2", ts_epoch: 99, kind: "dm", state: "new" },
        ],
      },
    },
  }));
  const st = new State(dir);
  st.load();
  const chat = st.getChat("feishu", "oc_seed");
  assert.deepEqual(chat.seen, ["s1", "s2"]);
});

test("expireOutOfWindow records stale pending rows without delivering them", () => {
  const { state } = tempState();
  const chat = state.ensureChat("feishu", "oc_x", { name: "X", kind: "p2p" });
  const now = Math.floor(Date.now() / 1000);
  state.mergeRecent(chat, [
    msg("fresh", now - 60, { content: "新" }),
    msg("old", now - 1200, { content: "旧" }),
  ]);
  assert.equal(state.expireOutOfWindow(chat, now, 600), 1);
  const old = chat.recent.find((m) => m.msg_id === "old");
  assert.equal(old.state, "ignored");
  assert.equal(old.skip, "out-of-window");
  assert.equal(old.content, "旧", "过期不清正文：面板要能看见漏了什么（spec 0094）");
  assert.ok(old.missed_at > 0);
  assert.deepEqual(state.pendingUndelivered(chat).map((m) => m.msg_id), ["fresh"]);
});

test("老状态没有 read_at 时用 last_sync 播种，升级后不额外记一轮假缺口（spec 0068）", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-state-read-"));
  fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify({
    version: 2,
    chats: {
      "feishu:oc_old": {
        platform: "feishu", chat_id: "oc_old", name: "老会话", kind: "group",
        watching: true, timer: 1, last_sync: 1700000000,
      },
      "feishu:oc_fresh": {
        platform: "feishu", chat_id: "oc_fresh", name: "从没读过", kind: "group",
        watching: true, timer: 1,
      },
    },
  }, null, 2));
  const state = new State(dir);
  state.load();
  assert.equal(state.getChat("feishu", "oc_old").read_at, 1700000000);
  assert.equal(state.getChat("feishu", "oc_fresh").read_at, 0);
});
