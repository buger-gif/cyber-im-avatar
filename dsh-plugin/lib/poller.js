/**
 * poller.js — 值守的「耳朵」。
 *
 * 两条车道：快车道每 60 秒只拉值守候选（私聊 + 勾了 timer=1 的群）；
 * 慢车道每 10 分钟做发现（whoami + 会话列表）并补拉一轮。屏蔽的一律不拉。
 * 按需：点开会话拉一次。
 * 手动：立刻拉一轮，冷却 20 秒。
 *
 * 拉到的消息只保留最近 10 条到 state.json；更早的正文/历史由 agent 在线查。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { isMention, PLATFORM_META } from "./im.js";
import { chatKey, emptyCommandReply, groupHash, SUPPORTED_PLATFORMS } from "./state.js";
import * as duty from "./duty.js";
import * as workspaces from "./workspaces.js";
import {
  commandEnabled, commandRow, isStartCommand, normalizeKeyword, replyText,
} from "./command.js";

/**
 * 跨会话找启动指令的间隔与回看窗口：一次 CLI 搜索代替逐会话轮询。
 * 1 分钟一跳（与快车道同频），回看 3 分钟覆盖一次 tick 的抖动与重叠；消息按 msg_id 幂等。
 */
const COMMAND_SCAN_SEC = 60;
const COMMAND_SCAN_LOOKBACK_SEC = 180;

/**
 * 账号级消息流（spec 0065 / 0093）：一条搜索覆盖所有值守会话，快车道不再逐会话拉。
 * 重读窗 15 分钟：实测飞书搜索索引延迟 30 秒–7 分钟（2026-12-16：10:51 的四条私聊到
 * 10:56–10:57 才可检索，10:36 的群 @ 到 10:43 才可检索），只留 120 秒会把迟到的消息
 * 永久跳出窗口。重复由 `seen` 环与 `recent` 行状态去重，不会重复投递。
 */
const STREAM_LOOKBACK_SEC = 15 * 60;
/**
 * 停摆后流最多回看多久（spec 0094）：15 分钟重读窗只盖得住「一跳内的索引延迟」，
 * 停机 20 分钟叠加 7 分钟索引延迟就整段掉出窗外，那一段永远读不到。这里放到 2 小时
 * （8 个重读窗），两小时内恢复都能整段追平；更久才记 `truncated_at` 并走 @ 兜底。
 * 稳态仍是一跳一次、一页；只有停摆后的第一跳会多翻页。
 */
const STREAM_MAX_LOOKBACK_SEC = 2 * 60 * 60;
const STREAM_MAX_PAGES = 4;
const STREAM_MAX_IDS = 100;
/**
 * 慢车道对账的时间预算（spec 0079）：一轮核对完所有值守会话，只在预算内起新的核对，
 * 超出的顺延到下一轮——按最久没核对排序，不会饿死。34 个会话实测一轮约 20 秒。
 */
const VERIFY_BUDGET_MS = 45_000;
/** 区间读最多回看 10 分钟（与对账节奏一致）；更早的记缺口，不回放。 */
const INTERVAL_MAX_SEC = 10 * 60;
/**
 * 缺口判定余量（spec 0068）：慢车道自己一轮就要 20–30 秒，卡到秒级会把「刚读过」
 * 也算成缺口；2 分钟只吸收抖动，不吸收停机。
 */
const GAP_SLACK_SEC = 2 * 60;
/** 单轮投递上限；多的留在待投集合里下一轮 drain。 */
const DELIVER_BATCH = 30;
/**
 * 触发时间窗（spec 0065 事故复盘 / 0093）：只处理最近 30 分钟的消息。
 * 对账一轮 10 分钟、还会被 `VERIFY_BUDGET_MS` 顺延，窗口必须留两轮余量——否则索引
 * 迟到的命中刚被对账发现就被 `expireOutOfWindow()` 清空正文，等于永久漏。
 * 更早的消息不进批次、不建会话，记 `skip="out-of-window"` 留档。
 */
const TRIGGER_WINDOW_SEC = 30 * 60;
/** 兜底节流：全局每分钟最多起 5 个会话，超出排队到下一跳（本人指令不受限）。 */
const WAKE_MAX_PER_MIN = 5;
/** 值守台单轮最多展示的候选 @；余量写进载荷，游标停在最后一条展示的候选（spec 0078）。 */
const MAX_DESK_CANDIDATES = 40;
/** @ 搜索与已判断游标的重叠窗，吸收平台索引延迟；与账号级消息流一致。 */
const AT_ME_OVERLAP_SEC = 120;


function nowSec() {
  return Date.now() / 1000;
}

function skillPath() {
  const agents = process.env.DSH_AGENTS_HOME || path.join(os.homedir(), ".agents");
  const installed = path.join(agents, "skills", "cyber-im-avatar", "SKILL.md");
  if (fs.existsSync(installed)) return installed;
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "SKILL.md");
  return fs.existsSync(repo) ? repo : installed;
}

export class Poller {
  constructor({ state, im, logger = console }) {
    this.state = state;
    this.im = im;
    this.logger = logger;
    this.turns = null;
    this.started = false;
    this.stopped = false;
    this.timer = null;
    this.startedAt = nowSec();
    this.nextCycleAt = 0;
    this.identity = {};
    this.errors = [];
    this.cycleLock = false;
    this.lastErrorAt = 0;
    const runtime = this.state.data.runtime || {};
    this.cycles = Number(runtime.cycles) || 0;
    this.lastCycleAt = Number(runtime.last_cycle_at) || 0;
    this.lastCycleMs = Number(runtime.last_cycle_ms) || 0;
    this.lastResult = runtime.last_result || {};
    this.fastAt = 0;
    this.lastFast = {};
    // 本人 @ 自己的唤醒时间：只用于防回环熔断，不落 state。
    this.cmdWakes = new Map();
    this.wakeTimes = [];
    this.dutyLock = false;
    this.dutyLastCleanup = 0;
    this.lastSweep = { at: 0, ok: null, scanned: 0, queued: 0, error: "" };
    // 启动指令：同一会话同时只允许一个启动流程；扫描节流与最近一次结果只在内存。
    this.dutyStarts = new Map();
    this.commandScanAt = 0;
    this.lastCommandScan = {
      at: 0, ok: null, scanned: 0, matched: 0, started: 0, failed: 0, ms: 0, error: "",
    };
  }

  get cfg() {
    return this.state.data.config;
  }

  get paused() {
    return !!this.state.data.paused;
  }

  get intervalSec() {
    return Math.max(10, Number(this.cfg?.poll?.interval_min) || 10) * 60;
  }

  /** 快车道间隔（秒）。0 = 关闭，只跑慢车道。 */
  get fastSec() {
    const n = Number(this.cfg?.poll?.fast_sec);
    if (n === 0) return 0;
    if (!Number.isFinite(n) || n <= 0) return Math.min(60, this.intervalSec);
    return Math.max(20, Math.min(n, this.intervalSec));
  }

  get cooldownSec() {
    return Math.max(0, Number(this.cfg?.poll?.cooldown_sec) || 0);
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.stopped = false;
    this.startedAt = nowSec();
    this.nextCycleAt = nowSec() + 3;
    this.schedule(3);
  }

  schedule(sec) {
    if (this.timer) clearTimeout(this.timer);
    const ms = Math.max(1, Number(sec) || 1) * 1000;
    this.timer = setTimeout(() => { this.tick().catch((e) => this.logError(null, null, e)); }, ms);
    if (this.timer.unref) this.timer.unref();
  }

  stop() {
    this.stopped = true;
    this.started = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  reload() {
    this.nextCycleAt = nowSec() + this.intervalSec;
    return this.cfg;
  }

  async tick() {
    if (this.stopped) return;
    const now = nowSec();
    if (this.paused) {
      this.nextCycleAt = now + 2;
      this.schedule(2);
      return;
    }
    const full = now >= this.nextCycleAt;
    try {
      if (full) {
        await this.cycle();
        this.nextCycleAt = nowSec() + this.intervalSec;
      } else if (this.fastSec > 0) {
        await this.fastCycle();
      }
    } catch (e) {
      this.logError(null, null, (full ? "cycle: " : "fast cycle: ") +
        (e && e.message ? e.message : e));
    }
    try {
      await this.maybeCommandScan();
    } catch (e) {
      this.logError(null, null, "command: " + (e && e.message ? e.message : e));
    }
    try {
      await this.maybeDuty();
    } catch (e) {
      this.logError(null, null, "duty: " + (e && e.message ? e.message : e));
    }
    try {
      this.maybeClose();
    } catch (e) {
      this.logError(null, null, "close: " + (e && e.message ? e.message : e));
    }
    try {
      this.maybeRetire();
    } catch (e) {
      this.logError(null, null, "retire: " + (e && e.message ? e.message : e));
    }
    try {
      await this.maybeWarm();
    } catch (e) {
      this.logError(null, null, "warm: " + (e && e.message ? e.message : e));
    }
    this.scheduleNext();
  }

  /**
   * 值守心跳：续上下文缓存 + 让 agent 归并画像。
   * 一段连续闲置最多保温一次：第一个 warm_min 到点跑，第二个 warm_min 到点就不再跑
   * （下一条真实消息会换新会话）。一次 tick 最多启动一个，失败也算一次，不按 tick 重试。
   */
  async maybeWarm() {
    const turns = this.turns;
    const cfg = this.cfg?.dsh || {};
    const warmMin = Math.max(0, Number(cfg.warm_min) || 0);
    if (!warmMin || !turns?.hostReady?.()) return false;
    const now = nowSec();
    const warmSec = warmMin * 60;
    const platforms = this.cfg.platforms || [];
    for (const chat of this.state.listChats()) {
      if (!chat.watching || chat.blocked || !chat.dsh_session) continue;
      if (chat.session_pinned) continue;
      if (!platforms.includes(chat.platform)) continue;
      if (!this.platformUsable(chat.platform)) continue;
      if (chat.prompt_session !== chat.dsh_session) continue;
      // 和候选口径一致：不轮询的会话不会再有唤醒，焐它没有意义。
      const timer = Number(chat.timer) || 0;
      if (chat.kind === "group" ? timer !== 1 : timer === -1) continue;
      if (this.state.pendingCount(chat) > 0) continue;
      if (turns.isActive(chat.platform, chat.chat_id)) continue;
      const lastReal = Math.max(Number(chat.last_turn?.at) || 0,
        Number(chat.session_bound_at) || 0);
      if (!lastReal) continue;
      const idle = now - lastReal;
      // 第一个周期还没到；或已经过了第二个周期，这通会话下一条消息就会换，别再花钱保温。
      if (idle < warmSec) continue;
      if (idle >= warmSec * 2) continue;
      // 这段闲置已经保温过一次：不再保第二次。
      const lastWarm = Number(chat.last_warm_at) || 0;
      if (lastWarm > lastReal) continue;
      const r = await turns.warm(chat);
      // 被真实消息取消不算一次保温；真正启动失败要记账，避免每个 tick 重试。
      if (!r.ok && r.reason !== "running" && r.reason !== "cancelled") {
        chat.last_warm_at = nowSec();
        chat.last_warm_ok = false;
        this.state.save();
      }
      return true;
    }
    return false;
  }

  chatBusy(chat) {
    return typeof this.turns?.busy === "function"
      ? this.turns.busy(chat.platform, chat.chat_id)
      : !!this.turns?.isActive?.(chat.platform, chat.chat_id);
  }

  /**
   * 任务完成收尾：保活轮标记后给 N 天观察。观察期内任何新命中 / 待回 / 在飞 / 手动活动
   * 都取消收尾；到期没有新活才退役。和 maybeRetire 共用 tick，不跑模型。
   */
  maybeClose() {
    const days = Math.max(0, Number(this.dutyCfg().close_after_days) || 0);
    const now = nowSec();
    let changed = 0;
    for (const chat of this.state.listChats()) {
      if (chat.duty?.state !== "closing") continue;
      if (chat.session_pinned) continue;
      if (!days) {
        if (duty.cancelClosing(chat, { now, reason: "任务完成收尾已关闭" })) changed += 1;
        continue;
      }
      if (!chat.watching || chat.blocked) continue;
      // 保活轮本身不是新活：它跑到一半时不要取消收尾，也不要把它当关闭障碍。
      if (this.turns?.warmActive?.(chat.platform, chat.chat_id)) continue;
      const mark = Number(chat.duty.decided_at) || 0;
      const newWork = this.state.pendingCount(chat) > 0 ||
        chat.wake?.active || chat.progress?.state === "running" || this.chatBusy(chat) ||
        Number(chat.duty.last_hit_at) > mark ||
        Number(chat.last_turn?.at) > mark ||
        Number(chat.last_wake_at) > mark;
      if (newWork) {
        if (duty.cancelClosing(chat, { now, reason: "有新活动，取消收尾" })) changed += 1;
        continue;
      }
      const closeAt = Number(chat.duty.close_at) || 0;
      if (!closeAt) {
        if (duty.cancelClosing(chat, { now, reason: "收尾截止缺失，取消收尾" })) changed += 1;
        continue;
      }
      if (now < closeAt) continue;
      const event = String(chat.duty.event_id || "");
      if (!duty.retire(chat, { now, days, reason: `任务已完成，${days} 天无新活` })) continue;
      if (event) {
        try { fs.unlinkSync(duty.decisionPath(this.state, event)); } catch { /* best effort */ }
      }
      changed += 1;
    }
    if (changed) {
      this.state.save();
      this.logger.info?.(`[im-standin] task-done closing: ${changed} chat(s) updated`);
    }
    return changed;
  }

  /**
   * 自动退役：连续 N 天没有命中 → 退出值守。和保温共用后台维护节拍，但不依赖保温窗口、
   * 不依赖 DSH 宿主、不跑模型；只扫 state，一次 save。待回 / 在飞 / 试用中的会话不动。
   */
  maybeRetire() {
    const days = Math.max(0, Number(this.dutyCfg().retire_after_days) || 0);
    if (!days) return 0;
    const now = nowSec();
    const floor = now - days * 86400;
    let retired = 0;
    for (const chat of this.state.listChats()) {
      if (!chat.watching || chat.blocked) continue;
      if (chat.session_pinned) continue;
      const st = chat.duty?.state || "none";
      if (["queued", "triaging", "trial", "reviewing", "closing"].includes(st)) continue;
      if (this.state.pendingCount(chat) > 0) continue;
      if (chat.wake?.active) continue;
      if (chat.progress?.state === "running") continue;
      if (this.chatBusy(chat)) continue;
      const last = duty.activityAt(chat);
      if (!last || last > floor) continue;
      const event = String(chat.duty?.event_id || "");
      if (!duty.retire(chat, { now, days })) continue;
      // 旧决策文件不能再把刚退役的会话拉回值守。
      if (event) {
        try { fs.unlinkSync(duty.decisionPath(this.state, event)); } catch { /* best effort */ }
      }
      retired += 1;
    }
    if (retired) {
      this.state.save();
      this.logger.info?.(`[im-standin] auto-retired ${retired} duty chat(s) after ${days}d without a hit`);
    }
    return retired;
  }

  /**
   * 平台身份可用才保温：授权掉了轮询已经暂停，这些会话再也不会被新消息唤醒，
   * 继续每 warm_min 起一轮真实模型调用只是白烧钱。
   * identity 还没填（首次 cycle 之前）时放行，交给本轮 cycle 的 whoami 判断。
   */
  platformUsable(platform) {
    const ident = this.identity?.[platform];
    if (!ident) return true;
    return !!(ident.ok && ident.self_id);
  }

  scheduleNext() {
    const now = nowSec();
    const untilFull = Math.max(0, this.nextCycleAt - now);
    const step = this.fastSec > 0 ? this.fastSec : Math.min(30, untilFull || 30);
    const wait = untilFull > 0 && untilFull < step ? untilFull : step;
    this.schedule(Math.max(1, wait));
  }

  /**
   * 快车道：只拉既有候选，不做发现。错误由慢车道每轮记一次，
   * 这里不写 runtime、不刷会话列表——每分钟一次的事不能碰这两样。
   */
  /** 平台是否支持账号级消息流（飞书 / 钉钉；企微没有跨会话搜索）。 */
  streamable(chat) {
    if (!chat || !chat.platform) return false;
    try { return !!this.im.adapter(chat.platform).supportsMessageStream; } catch { return false; }
  }

  /**
   * 快车道：一条账号级消息流覆盖所有值守会话（spec 0065）。
   * 没有流能力的平台保持逐会话区间读；还没基线的会话先补一次基线，不叫醒。
   */
  async fastCycle() {
    if (this.cycleLock) return { ok: false, busy: true, reason: "上一轮还没跑完" };
    this.cycleLock = true;
    const t0 = Date.now();
    const platforms = this.cfg.platforms || ["feishu", "wecom"];
    const usable = [];
    let got = 0;
    let added = 0;
    let skipped = 0;
    let stream = null;
    let targets = [];
    try {
      for (const p of platforms) {
        const ident = await this.whoami(p);
        if (ident?.ok && ident.self_id) usable.push(p);
      }
      targets = this.candidates(usable);
      // 没有读取游标的先补一次基线 / 追赶（老数据从 last_epoch 读起），下一跳再进流。
      for (const c of targets) {
        if (!c.poll_since && (c.last_epoch || c.last_msg_id)) {
          c.poll_since = Math.max(1, Number(c.last_epoch) || (nowSec() - 60));
        }
      }
      const fresh = targets.filter((c) => !c.poll_since);
      const streamTargets = targets.filter((c) => this.streamable(c) && c.poll_since);
      const legacyTargets = targets.filter((c) => !streamTargets.includes(c) && !fresh.includes(c));
      for (const chat of fresh) {
        if (this.stopped) break;
        const r = await this.pollChat(chat.platform, chat.chat_id, {
          name: chat.name, kind: chat.kind, force: true,
        });
        if (r.fetched) got += 1;
      }
      for (const chat of legacyTargets) {
        if (this.stopped) break;
        const pending = this.state.pendingCount(chat) > 0;
        const r = await this.pollChat(chat.platform, chat.chat_id, {
          name: chat.name, kind: chat.kind, force: pending,
          dueAfter: pending ? 0 : this.cooldownSec,
        });
        if (r.fetched) {
          got += 1;
          added += Number(r.new) || 0;
        } else if (r.skipped) {
          skipped += 1;
        }
      }
      if (!this.stopped && streamTargets.length) {
        const byPlatform = new Map();
        for (const c of streamTargets) {
          if (!byPlatform.has(c.platform)) byPlatform.set(c.platform, []);
          byPlatform.get(c.platform).push(c);
        }
        const results = [];
        for (const [platform, list] of byPlatform) {
          if (this.stopped) break;
          const one = await this.streamTick(list, platform);
          results.push({ platform, ...one });
          if (one?.ok) {
            got += Number(one.chats) || 0;
            added += Number(one.new) || 0;
          } else if (one?.skipped) {
            skipped += 1;
          }
        }
        stream = results.length === 1 ? results[0] : results;
      }
      this.fastAt = nowSec();
      this.lastFast = {
        at: this.fastAt, chats: got, new: added, skipped,
        targets: targets.length, stream, ms: Date.now() - t0,
        paused_platforms: platforms.filter((p) => !usable.includes(p)),
      };
      return { ok: true, ...this.lastFast };
    } finally {
      this.cycleLock = false;
    }
  }

  /**
   * 一次搜索覆盖所有值守会话。命中按会话分组写进待投集合，再各自唤醒。
   * 截断（has_more=true）时追加一次 `--is-at-me` 兜住 @；搜索失败降级为逐会话区间读。
   */
  async streamTick(targets, platform = targets[0]?.platform || "feishu") {
    const t0 = Date.now();
    const adapter = this.im.adapter(platform);
    const runtime = this.state.data.runtime || (this.state.data.runtime = {});
    if (!runtime.streams || typeof runtime.streams !== "object") runtime.streams = {};
    let prev = runtime.streams[platform];
    // 飞书旧 state 只有 runtime.stream：第一次迁移时认成飞书的游标。
    if (!prev && platform === "feishu" && runtime.stream && typeof runtime.stream === "object") {
      prev = runtime.stream;
    }
    if (!prev || typeof prev !== "object") prev = {};
    const put = (value) => {
      runtime.streams[platform] = value;
      if (platform === "feishu") runtime.stream = value;
    };
    const now = nowSec();
    const sinceRaw = Number(prev.since) || 0;
    const since = sinceRaw > now ? now - TRIGGER_WINDOW_SEC : sinceRaw;
    // 每次重读上一轮尾部 120 秒：晚到 / 乱序落库的消息还能被看见，重复由 seen 去重。
    const start = since > 0
      ? Math.max(since - STREAM_LOOKBACK_SEC, now - STREAM_MAX_LOOKBACK_SEC)
      : Math.max(0, now - STREAM_LOOKBACK_SEC);
    // 停摆超过 10 分钟：只回看 10 分钟，更早的记一笔截断，不假装读过。
    const capped = since > 0 && since < now - STREAM_MAX_LOOKBACK_SEC;
    // 追平跨度超过一个重读窗（停摆 > 15 分钟）：这一跳翻更多页，别让它因为翻不完
    // 退化成逐会话补拉（69 个会话一次尖峰）。稳态仍是 STREAM_MAX_PAGES 页。
    const wide = since > 0 && since < now - STREAM_LOOKBACK_SEC;
    const ids = targets.map((c) => c.chat_id);
    // 单次过滤列表别太长：超过 100 个会话就分批发，别静默丢后半截。
    const chunks = [];
    for (let i = 0; i < ids.length; i += STREAM_MAX_IDS) chunks.push(ids.slice(i, i + STREAM_MAX_IDS));
    const collected = [];
    let complete = true;
    let r = { ok: true, items: [], complete: true };
    for (const chunk of chunks) {
      let one;
      try {
        one = await adapter.searchMessages({
          chatIds: chunk, start: new Date(start * 1000), end: new Date(now * 1000),
          pageLimit: wide ? STREAM_MAX_PAGES * 3 : STREAM_MAX_PAGES,
        });
      } catch (e) {
        one = { ok: false, error: `${e?.name || "Error"}: ${e?.message || e}` };
      }
      if (!one.ok) { r = one; break; }
      collected.push(...one.items);
      if (one.complete === false) complete = false;
    }
    if (r.ok) r = { ok: true, items: collected, complete };
    if (!r.ok) {
      const error = String(r.error || "stream failed").slice(0, 200);
      put({ ...prev, at: now, ok: false, error, scanned: 0, matched: 0 });
      this.logError(platform, null, "stream: " + error);
      // 降级：这一轮逐会话区间读补一次，宁可一次尖峰也不静默。
      let fallback = 0;
      for (const chat of targets) {
        if (this.stopped) break;
        const res = await this.pollChat(chat.platform, chat.chat_id, {
          name: chat.name, kind: chat.kind, force: true, source: "stream_fallback",
        });
        if (res.fetched) fallback += 1;
      }
      return { ok: false, skipped: true, error, fallback, ms: Date.now() - t0 };
    }
    const byId = new Map(targets.map((c) => [String(c.chat_id), c]));
    // 截断的这一轮：会话水位只能停在窗口起点，不能越过没读到的区间。
    // 否则慢车道 verify 会被 floor 过滤静默丢掉窗口更早的消息（17:37 @ 那次事故）。
    const capEpoch = r.complete === false ? start : 0;
    const groups = new Map();
    let matched = 0;
    for (const m of r.items) {
      const chat = byId.get(String(m.chat_id));
      if (!chat || chat.blocked) continue;
      if (!groups.has(chat.chat_id)) groups.set(chat.chat_id, []);
      groups.get(chat.chat_id).push(m);
      matched += 1;
    }
    const incomplete = r.complete === false;
    let chats = 0;
    let added = 0;
    const touched = new Set();
    for (const [chatId, items] of groups) {
      if (this.stopped) break;
      touched.add(String(chatId));
      const res = await this.finishChat(byId.get(chatId), items, { source: "stream", capEpoch });
      if (res.fetched) {
        chats += 1;
        added += Number(res.new) || 0;
      }
    }
    // 本轮没碰到的会话，若有上轮没投出去的行（唤醒失败 / 合并窗口），补一次 drain。
    // 本轮已经 wake 过的跳过：失败不在同一跳立刻重试，留给下一跳。
    for (const chat of targets) {
      if (this.stopped) break;
      if (touched.has(String(chat.chat_id))) continue;
      if (!chat.watching || chat.blocked) continue;
      if (!this.state.pendingUndelivered(chat, DELIVER_BATCH).length) continue;
      await this.maybeWake(chat);
    }
    const cappedNow = r.complete === false || capped;
    // 完整读完 → 游标推进到窗口终点（不是最后一条消息）；截断 → 停在窗口起点，
    // 下一跳从同一处重读。两者都靠 seen 去重，不会重复投递。
    put({
      since: r.complete === false ? start : now,
      at: now, ok: true, error: "", scanned: r.items.length, matched,
      truncated_at: cappedNow ? now : (Number(prev.truncated_at) || 0),
      // 对账计数与补拉计数由 finishChat / 下面这段写在本轮里，这里不覆盖。
      missed: Number(runtime.streams?.[platform]?.missed) || Number(prev.missed) || 0,
      backfilled: Number(prev.backfilled) || 0,
      overflow_ok: incomplete ? false : (prev.overflow_ok ?? null),
    });
    this.state.save();
    // 流结果被截断（分页没翻完 / 结果不完整）：对每个值守会话逐会话补拉本轮窗口。
    // 只靠跨会话 @我 搜索会漏掉私聊（飞书 @搜索只覆盖群）。
    let overflow = { n: 0, ok: true };
    if (incomplete) {
      overflow = await this.streamOverflow(targets, start, now, platform);
      const cur = runtime.streams?.[platform] || {};
      put({ ...cur, backfilled: (Number(cur.backfilled) || 0) + overflow.n, overflow_ok: !!overflow.ok });
      this.state.save();
    }
    return {
      ok: true, scanned: r.items.length, matched, chats, new: added,
      complete: r.complete, ms: Date.now() - t0,
    };
  }

  /**
   * 流结果不完整时的补拉：对每个值守会话按「本轮窗口」做一次区间读。
   * 不从 poll_since 起读：它可能已经被推到窗口终点，那样被截断的区间就永远读不到了。
   * 同时把 poll_since 压到窗口起点，慢车道 verify 会在下一轮把分页没翻完的部分再补一次，
   * 已读过的消息由 seen 去重，不会重复投递。
   * 不再用跨会话 @我 搜索兜底——飞书那条命令对私聊 @ 不可靠，漏了就是漏了。
   */
  async streamOverflow(targets, start, end, platform = targets[0]?.platform || "feishu") {
    const list = targets.filter((c) => c && !c.blocked && c.watching);
    const queue = list.slice();
    let n = 0;
    let ok = true;
    const worker = async () => {
      while (queue.length && !this.stopped) {
        const chat = queue.shift();
        const adapter = this.im.adapter(chat.platform);
        // 慢车道下一轮从这里重读：水位停在窗口起点，floor 过滤才放得过截断区间。
        if (!Number(chat.poll_since) || Number(chat.poll_since) > start) chat.poll_since = start;
        let r;
        try {
          r = await adapter.fetchSince(chat.chat_id, {
            since: start, until: end, maxPages: STREAM_MAX_PAGES,
          });
        } catch (e) {
          r = { ok: false, error: `${e?.name || "Error"}: ${e?.message || e}` };
        }
        if (!r?.ok) {
          ok = false;
          chat.last_error = String(r?.error || "overflow failed").slice(0, 300);
          this.logError(chat.platform, chat.name || chat.chat_id, "overflow: " + chat.last_error);
          continue;
        }
        const items = (r.messages || []).map((m) => ({
          ...m, platform: chat.platform, chat_id: chat.chat_id,
          is_self: this.isSelf(chat.platform, m.sender_id),
        }));
        const res = await this.finishChat(chat, items, { source: "overflow", capEpoch: start });
        if (res.fetched) n += 1;
      }
    };
    // 三路并发：31 个值守会话约 10 次往返就够，不给平台接口添堵。
    await Promise.all([worker(), worker(), worker()]);
    if (!ok) this.logError(platform, null, "stream overflow: 逐会话补拉未全部完成");
    return { n, ok };
  }

  async whoami(platform, refresh = false) {
    const cached = this.identity[platform];
    // 失败不永久缓存：同一轮里短时间复用（避免 status/poll 连打），下一轮重试。
    if (cached && !refresh) {
      if (cached.ok && cached.self_id) return cached;
      if ((nowSec() - Number(cached.checked_at || 0)) < 5) return cached;
    }
    let info;
    try {
      info = await this.im.adapter(platform).whoami();
    } catch (e) {
      info = { ok: false, self_id: null, name: null, detail: `${e?.name || "Error"}: ${e?.message || e}` };
    }
    info.platform = platform;
    info.checked_at = nowSec();
    this.identity[platform] = info;
    return info;
  }

  /** 本人稳定 ID 集合：钉钉 userId 与消息 senderId 可能不同，任一命中即本人。 */
  selfIds(platform) {
    const info = this.identity[platform] || {};
    const list = Array.isArray(info.self_ids) && info.self_ids.length
      ? info.self_ids : [info.self_id];
    return [...new Set(list.map((v) => String(v || "")).filter(Boolean))];
  }

  isSelf(platform, senderId) {
    const id = String(senderId || "");
    return !!id && this.selfIds(platform).includes(id);
  }

  selfNames(platform) {
    const info = this.identity[platform] || {};
    const out = [];
    if (info.name) {
      out.push(info.name);
      for (const sep of ["(", "（"]) {
        if (info.name.includes(sep)) out.push(info.name.split(sep)[0]);
      }
    }
    return out.filter(Boolean);
  }

  /** 该平台能不能判定「@ 我」（结构化 mentions，或本人显示名兜底）。 */
  canMention(platform) {
    try {
      return !!this.im.adapter(platform).canMention;
    } catch {
      return false;
    }
  }

  /**
   * 慢车道：发现新会话 + 对账。飞书会话不再逐会话轮询（快车道有流），
   * 这里按 `verified_at` 轮转做区间完整读，兜住流可能漏掉的消息（spec 0065）。
   */
  async cycle({ force = false, note = "" } = {}) {
    if (this.cycleLock) return { ok: false, busy: true, reason: "上一轮还没跑完" };
    this.cycleLock = true;
    const t0 = Date.now();
    const platforms = this.cfg.platforms || ["feishu", "wecom"];
    let got = 0;
    let added = 0;
    let skipped = 0;
    let targets = [];
    let verified = 0;
    try {
      const usable = [];
      for (const p of platforms) {
        const ident = await this.whoami(p);
        if (ident?.ok && ident.self_id) {
          usable.push(p);
        } else {
          // 没有 self_id 时，本人消息会被判成对方；宁可这一轮不拉，也不自回环。
          this.logError(p, null, "身份不可用，已暂停该平台拉取：" +
            String(ident?.detail || "whoami 未返回 self_id").slice(0, 200));
        }
      }
      if (this.cfg.poll?.refresh_chatlist !== false) await this.refreshChatlist(usable);
      targets = this.candidates(usable);
      const streamTargets = targets.filter((c) => this.streamable(c) && c.poll_since);
      const others = targets.filter((c) => !streamTargets.includes(c));
      for (const chat of others) {
        if (this.stopped) break;
        // 仍有待回时不受 cooldown 限制：点开只读不推进游标，别让积压等到下一轮。
        const pending = this.state.pendingCount(chat) > 0;
        const r = await this.pollChat(chat.platform, chat.chat_id, {
          name: chat.name, kind: chat.kind, force: force || pending,
          // 冷却只看 cooldown_sec；调度本身已经把定时轮隔到 interval_min。
          dueAfter: force || pending ? 0 : this.cooldownSec,
        });
        if (r.fetched) {
          got += 1;
          added += Number(r.new) || 0;
        } else if (r.skipped) {
          skipped += 1;
        }
      }
      // 对账轮转（spec 0079）：一轮核完所有待核对会话，不再固定 30 个；只有预算耗尽
      // 才把剩下的顺延，下一轮按 verified_at 最久优先接着核。
      const queue = streamTargets.slice()
        .sort((a, b) => (Number(a.verified_at) || 0) - (Number(b.verified_at) || 0));
      let deferred = 0;
      const verifyStart = Date.now();
      for (let i = 0; i < queue.length; i += 1) {
        if (this.stopped) break;
        if (Date.now() - verifyStart > VERIFY_BUDGET_MS) {
          deferred = queue.length - i;
          break;
        }
        const chat = queue[i];
        const r = await this.pollChat(chat.platform, chat.chat_id, {
          name: chat.name, kind: chat.kind, force: true, source: "verify",
        });
        if (r.fetched) {
          got += 1;
          added += Number(r.new) || 0;
          verified += 1;
        } else if (r.skipped) {
          skipped += 1;
        }
      }
      const now = nowSec();
      this.cycles += 1;
      this.lastCycleAt = now;
      this.lastCycleMs = Date.now() - t0;
      this.lastResult = {
        at: now, chats: got, new: added, skipped, targets: targets.length, verified, deferred,
        paused_platforms: platforms.filter((p) => !usable.includes(p)),
        force: !!force, note,
      };
      // 保留 runtime.stream 等字段：整块替换会把流游标一起清掉。
      // 每轮顺手修剪非值守会话壳（spec 0075）：30 天没动静 / 超总数上限才删，
      // 值守中、被屏蔽、列表里、已绑会话的一律不动。
      let pruned = 0;
      try {
        pruned = this.state.pruneInactive();
      } catch (e) {
        // 修剪是清理动作，坏了也不能耽误这一轮的状态落盘。
        this.logError("state", null, "修剪非值守会话失败：" + String(e?.message || e).slice(0, 120));
      }
      this.state.data.runtime = {
        ...(this.state.data.runtime || {}),
        cycles: this.cycles,
        last_cycle_at: this.lastCycleAt,
        last_cycle_ms: this.lastCycleMs,
        last_result: { ...this.lastResult, pruned: Number(pruned) || 0 },
      };
      this.state.save();
      return { ok: true, ...this.lastResult };
    } finally {
      this.cycleLock = false;
    }
  }

  deskBaseline(platform) {
    const desk = this.state.data.desk || (this.state.data.desk = {});
    if (!desk.baselines || typeof desk.baselines !== "object") desk.baselines = {};
    let b = desk.baselines[platform];
    if (!b || typeof b !== "object") {
      b = { at: 0, full_at: 0, group_ids: [] };
      desk.baselines[platform] = b;
    }
    b.at = Math.max(0, Number(b.at) || 0);
    b.full_at = Math.max(0, Number(b.full_at) || 0);
    b.group_ids = Array.isArray(b.group_ids)
      ? b.group_ids.map(String).filter(Boolean).slice(0, 10000) : [];
    b.group_hashes = Array.isArray(b.group_hashes)
      ? b.group_hashes.map(String).filter(Boolean).slice(0, 20000) : [];
    // 飞书旧字段是唯一的历史来源；新平台不借用。
    if (platform === "feishu") {
      if (!b.at && Number(desk.baseline_at) > 0) b.at = Number(desk.baseline_at);
      if (!b.full_at && Number(desk.full_baseline_at) > 0) b.full_at = Number(desk.full_baseline_at);
      if (!b.group_ids.length && !b.group_hashes.length && Array.isArray(desk.baseline_group_ids)) {
        b.group_ids = desk.baseline_group_ids.map(String).filter(Boolean).slice(0, 10000);
      }
    }
    // 0076：写盘只有指纹；成员判定两种形态都认，旧文件照常工作。
    // 本轮刷新会改写这两个数组，所以每次判定现算，别缓存成闭包里的 Set。
    b.group_count = Math.max(Number(b.group_count) || 0, b.group_ids.length, b.group_hashes.length);
    b.has = (id) => b.group_ids.includes(String(id))
      || (b.group_hashes.length > 0 && b.group_hashes.includes(groupHash(id)));
    return b;
  }

  async refreshChatlist(platforms) {
    // 飞书 +chat-list 的 --page-size 实测上限 100；配置允许 200 只是面板口径。
    const limit = Math.max(20, Math.min(Number(this.cfg.poll?.dm_recent) || 20, 100));
    const desk = this.state.data.desk || (this.state.data.desk = {});
    const baselineBefore = Number(desk.baseline_at) || 0;
    const fullBefore = Number(desk.full_baseline_at) || 0;
    let anyOk = false;
    let queued = 0;
    const fullByPlatform = {};
    for (const p of platforms) {
      const b = this.deskBaseline(p);
      const needFull = !b.at || !b.full_at || b.group_count === 0;
      if (needFull) {
        // 完整基线只取群，不把 3k+ p2p 灌进 state；结果只用于 baseline group IDs。
        try {
          const all = await this.im.adapter(p).listChats(100, { all: true });
          if (all.ok) {
            fullByPlatform[p] = [...new Set(all.items
              .filter((c) => c.kind === "group")
              .map((c) => String(c.chat_id || ""))
              .filter(Boolean))];
          } else {
            if (all.error) this.logError(p, null, "chat-list full: " + String(all.error).slice(0, 200));
          }
        } catch (e) {
          this.logError(p, null, `chat-list full ${e?.name || "Error"}: ${e?.message || e}`);
        }
      }
      // 日常列表始终走一页，用来维护面板/候选；完整基线只额外记 ID，不建 3k 个 chat。
      let r;
      try {
        r = await this.im.adapter(p).listChats(limit);
      } catch (e) {
        this.logError(p, null, `chat-list ${e?.name || "Error"}: ${e?.message || e}`);
        continue;
      }
      if (!r.ok) {
        if (r.error && !String(r.error).includes("不提供会话枚举")) {
          this.logError(p, null, "chat-list: " + String(r.error).slice(0, 200));
        }
        continue;
      }
      anyOk = true;
      for (const c of r.items) {
        const existed = !!this.state.getChat(p, c.chat_id);
        const oldBaseline = !existed && b.has(c.chat_id);
        // 不在 state 里的完整基线圈：日常刷新不再建行，直接跳过。
        if (oldBaseline && !needFull) continue;
        const chat = this.state.ensureChat(p, c.chat_id, { name: c.name, kind: c.kind });
        if (needFull || !b.at || !this.cfg.duty?.enabled) continue;
        if (chat.kind !== "group" || chat.blocked || chat.watching) continue;
        if (chat.duty?.state && chat.duty.state !== "none") continue;
        if (oldBaseline) continue;
        if (existed && Number(chat.added_at) <= b.at) continue;
        if (!existed || chat.duty?.state === "none") {
          duty.newEvent(chat, "added");
          queued += 1;
        }
      }
    }
    let fullSet = false;
    let cleared = 0;
    const now = nowSec();
    for (const [p, ids] of Object.entries(fullByPlatform)) {
      const b = this.deskBaseline(p);
      if (!b.at) b.at = now;
      b.full_at = now;
      b.group_ids = [];
      b.group_hashes = [...new Set(ids.map(groupHash))].sort();
      b.group_count = ids.length;
      if (p === "feishu") {
        if (!baselineBefore) desk.baseline_at = now;
        // 旧的 baseline_group_ids 不再写：与 baselines.feishu.group_ids 重复（spec 0075）。
        desk.full_baseline_at = now;
      }
      fullSet = true;
      // 升级清理：0.18.0 把第一页之后的旧群排成了 added 事件；完整登记后这些不是新群。
      if (p === "feishu" && baselineBefore && !fullBefore) {
        for (const c of this.state.listChats()) {
          if (!["queued", "triaging"].includes(c.duty?.state) || c.duty?.trigger !== "added") continue;
          c.duty.state = "none";
          c.duty.trigger = "";
          c.duty.event_id = "";
          c.duty.event_at = 0;
          c.duty.triaged_at = 0;
          c.duty.attempts = 0;
          c.duty.error = "";
          cleared += 1;
        }
      }
    }
    if (fullSet) {
      this.logger.info?.(`[im-standin] duty full baseline at ${now}` +
        `; platforms ${Object.keys(fullByPlatform).join(",")}` +
        (cleared ? `; cleared ${cleared} queued added event(s)` : ""));
    }
    if (queued || fullSet || anyOk) this.state.save();
  }

  candidates(platforms = this.cfg.platforms || []) {
    const out = [];
    for (const c of this.state.listChats()) {
      if (!platforms.includes(c.platform) || c.blocked || !c.watching) continue;
      const timer = Number(c.timer) || 0;
      if (c.kind === "group") {
        if (timer === 1) out.push(c);
      } else if (timer !== -1) {
        out.push(c);
      }
    }
    return out;
  }

  /** state 里存在、但插件不认识平台：保留数据，不拉取。 */
  legacyPlatforms() {
    const out = new Set();
    for (const c of this.state.listChats()) {
      if (!SUPPORTED_PLATFORMS.includes(c.platform)) out.add(c.platform);
    }
    return [...out];
  }

  async pollChat(platform, chatId, {
    name = "", kind = "", force = false, dueAfter = 0, limit = 0, wake = true,
    handleCommands = true, source = "poll",
  } = {}) {
    const chat = this.state.ensureChat(platform, chatId, { name, kind });
    if (chat.blocked) return { fetched: false, blocked: true, skipped: "已屏蔽，不同步" };
    const now = nowSec();
    const cd = force ? 0 : Math.max(this.cooldownSec, Number(dueAfter) || 0);
    if (cd && now - (chat.last_sync || 0) < cd) {
      const left = Math.ceil(cd - (now - (chat.last_sync || 0)));
      return { fetched: false, skipped: `${left}s 内刚拉过` };
    }
    await this.whoami(platform);
    const ident = this.identity[platform];
    if (!ident?.ok || !ident.self_id) {
      const msg = "身份不可用，已暂停该平台拉取";
      chat.last_error = msg;
      this.state.save();
      this.logError(platform, chat.name, msg);
      return { fetched: false, error: msg };
    }
    let adapter;
    try { adapter = this.im.adapter(platform); } catch (e) {
      const msg = `${e?.name || "Error"}: ${e?.message || e}`.slice(0, 300);
      chat.last_error = msg;
      this.state.save();
      this.logError(platform, chat.name, msg);
      return { fetched: false, error: msg };
    }
    // 存量会话没有 poll_since：从已有水位读起，别当成基线把升级期间的新消息吞掉。
    if (!chat.poll_since && (chat.last_epoch || chat.last_msg_id)) {
      chat.poll_since = Math.max(1, Number(chat.last_epoch) || (now - 60));
    }
    // 未来游标会永远读不到消息：夹回一个窗口前，重读最近 10 分钟而不是跳到 now。
    if (chat.poll_since > now) chat.poll_since = Math.max(1, now - TRIGGER_WINDOW_SEC);
    const baseline = !chat.last_epoch && !chat.last_msg_id;
    const interval = !baseline && !!chat.poll_since && !!adapter.supportsSince;
    const n = Math.max(1, Math.min(Number(limit) || this.cfg.poll?.per_chat_limit || 10, 50));
    let r;
    let readFrom = 0;
    try {
      if (interval) {
        const floor = Math.max(chat.poll_since, now - INTERVAL_MAX_SEC);
        readFrom = floor;
        // 只有「上次成功读」已经落后窗口下界一段，才是真的没读到（spec 0068）。
        // 安静群的 poll_since 停在上一条消息上，单看它会把每一轮都算成缺口。
        const lastRead = Number(chat.read_at) || 0;
        if (floor > chat.poll_since && (!lastRead || floor - lastRead > GAP_SLACK_SEC)) {
          // 停机太久：只回看 10 分钟，更早的记缺口，不回放。
          chat.gap = { at: now, from: chat.poll_since, to: floor, source: "backlog" };
        }
        r = await adapter.fetchSince(chatId, { since: floor, until: now, maxPages: 3 });
      } else {
        r = await adapter.fetchMessages(chatId, { limit: n });
      }
    } catch (e) {
      const msg = `${e?.name || "Error"}: ${e?.message || e}`.slice(0, 300);
      chat.last_error = msg;
      chat.last_sync = now;
      this.state.save();
      this.logError(platform, chat.name, "fetch " + msg);
      return { fetched: false, error: msg };
    }
    if (!r.ok) {
      const msg = String(r.error || "fetch failed").slice(0, 300);
      chat.last_error = msg;
      chat.last_sync = now;
      this.state.save();
      this.logError(platform, chat.name, msg);
      // 面板只放一行结论；CLI 原文进宿主日志，排障时看日志。
      if (r.error_detail) {
        this.logger?.warn?.(`[im-standin] fetch ${platform}/${chatId}: ${r.error_detail}`);
      }
      return { fetched: false, error: msg };
    }
    chat.last_error = "";
    chat.last_sync = now;
    let messages = (r.messages || []).map((m) => ({
      ...m, platform, chat_id: chatId,
      is_self: this.isSelf(platform, m.sender_id),
    }));
    // 区间读没读全时，把会话水位压在已读到的最旧一条：慢车道下一轮从这里重试。
    let capEpoch = 0;
    if (interval) {
      const epochs = messages.map((m) => Number(m.ts_epoch) || 0).filter((x) => x > 0);
      const newest = epochs.length ? Math.min(Math.max(...epochs), now) : 0;
      if (r.complete === false) {
        // 窗口里没读全：把读不到的一段记成缺口。游标停在已读到的最旧一条，
        // 不跳到 now——下一轮从缺口边界重试；触发窗仍会夹住更早的历史。
        const oldest = epochs.length ? Math.min(...epochs) : 0;
        chat.gap = {
          at: now, from: chat.poll_since,
          to: oldest || now, source: "backlog",
        };
        if (oldest > 0) {
          chat.poll_since = Math.max(1, oldest);
          capEpoch = oldest;
        }
      } else {
        chat.poll_since = Math.max(newest, now - 10);
      }
      chat.verified_at = now;
      // 区间读的条数由页预算决定（最多 150），不能再按 per_chat_limit 截断：
      // 截断会让游标跳到最新，把窗口里没处理的命中静默丢掉。
    } else if (baseline) {
      chat.poll_since = now - 10;
    }
    // 页预算读不全时，@ 仍要保证：对这一段追加一次 `@我` 过滤搜索（只兜 @）。
    if (interval && r.complete === false && typeof adapter.searchAtMe === "function") {
      try {
        const at = await adapter.searchAtMe({
          start: new Date((readFrom || Math.max(1, now - INTERVAL_MAX_SEC)) * 1000),
          end: new Date(now * 1000),
          chatIds: [chatId],
        });
        if (at?.ok) {
          const have = new Set(messages.map((m) => String(m.msg_id)));
          const names = this.selfNames(platform);
          for (const m of at.items || []) {
            if (!m?.msg_id || have.has(String(m.msg_id))) continue;
            if (!isMention(m, this.selfIds(platform), names)) continue;
            have.add(String(m.msg_id));
            messages.push({ ...m, platform, chat_id: chatId, is_self: false });
          }
        }
      } catch { /* @ 兜底失败不阻断，缺口已记 */ }
    }
    if (baseline && messages.length === 0) {
      chat.last_epoch = now;
      chat.last_ts = "";
      this.state.save();
      return { fetched: true, new: 0, msgs: 0, baseline: true, woke: false, items: [] };
    }
    return this.finishChat(chat, messages, {
      baseline, advance: wake || baseline, handleCommands, source, capEpoch,
    });
  }

  /**
   * 唤醒前补一次该会话的最近 10 条（只读）：账号流的结果没有 `reply_to`，
   * 这里把引用原文与媒体键贴回本批消息；取不到不阻断唤醒。
   */
  async enrichBatch(chat, rows) {
    let adapter;
    try { adapter = this.im.adapter(chat.platform); } catch { return rows; }
    if (!adapter?.fetchMessages || !rows?.length) return rows;
    try {
      const r = await adapter.fetchMessages(chat.chat_id, { limit: 10 });
      if (!r?.ok || !r.messages?.length) return rows;
      await adapter.resolveQuotes?.(r.messages, { since: 0 });
      const byId = new Map(r.messages.map((m) => [String(m.msg_id), m]));
      for (const row of rows) {
        const src = byId.get(String(row.msg_id));
        if (!src) continue;
        if (!row.reply_to && src.reply_to) row.reply_to = src.reply_to;
        if (!row.quote && src.quote) row.quote = src.quote;
        if (!row.media_id && src.media_id) row.media_id = src.media_id;
        if (!row.media_paths?.length && src.media_paths?.length) row.media_paths = src.media_paths;
      }
    } catch { /* 上下文取不到不阻断唤醒 */ }
    return rows;
  }

  /** 分类 → 待投集合 → （可选）指令 → 唤醒。轮询与账号流共用这一段。 */
  async finishChat(chat, messages, {
    baseline = false, advance = true, handleCommands = true, source = "poll", capEpoch = 0,
  } = {}) {
    const platform = chat.platform;
    const ident = this.identity[platform];
    const now = nowSec();
    const items = (messages || []).map((m) => ({
      ...m, platform, chat_id: chat.chat_id,
      is_self: this.isSelf(platform, m.sender_id),
    }));
    chat.last_sync = now;
    // 只有走到这里才算「读完了一个窗口」：fetch 失败的分支不会调用本函数（spec 0068）。
    chat.read_at = now;
    chat.last_error = "";
    const result = this.process(chat, items, { baseline, platform, advance, capEpoch });
    // 对账补回来的消息：流没见过的，记一笔健康度（spec 0065）。
    if (source === "verify" && result.newIds.size) {
      const rt = this.state.data.runtime || (this.state.data.runtime = {});
      rt.streams = rt.streams || {};
      const st = rt.streams[platform] || (rt.streams[platform] = {});
      st.missed = (Number(st.missed) || 0) + result.newIds.size;
      if (platform === "feishu") rt.stream = { ...(rt.stream || {}), ...st };
    }
    this.state.save();
    const handled = handleCommands && advance
      ? await this.consumeStartCommands(chat, result.batch, { source })
      : { consumed: new Set(), results: [], started: false };
    const batch = handled.consumed.size
      ? result.batch.filter((m) => !handled.consumed.has(m.msg_id))
      : result.batch;
    // 账号流不带 reply_to：要唤醒时补一次最近 10 条，只补引用与媒体键，不改分类（spec 0065）。
    if (advance && batch.length && (source === "stream" || source === "overflow")) {
      await this.enrichBatch(chat, batch);
    } else if (advance && batch.length) {
      // 区间 / 尾部读自带 reply_to：只给要投的批次解析引用，不给整窗旧消息发 mget。
      try { await this.im.adapter(platform).resolveQuotes?.(batch, { since: 0 }); } catch { /* 不阻断 */ }
    }
    // 启动指令已经开了开场 turn：本批其它消息在 recent 里，别马上再起一轮把它打断。
    const woke = advance && !handled.started ? await this.maybeWake(chat, batch) : false;
    return {
      fetched: true, new: result.batch.length, msgs: items.length,
      baseline, woke, command: handled.results[0] || null, items, batch,
    };
  }

  process(chat, messages, { baseline, platform, advance = true, capEpoch = 0 }) {
    // 企微群没有 @ 判定：旧 state 里的 mention 是空开关，落到全部消息并留一句提示。
    if (chat.platform === "wecom" && chat.kind === "group" && chat.wake_mode === "mention") {
      chat.wake_mode = "all";
      chat.mode_notice = "该平台读不到 @，已按全部消息值守";
    }
    const selfIds = this.selfIds(platform);
    const selfId = selfIds[0] || "";
    const names = this.selfNames(platform);
    // 本人 @ 自己 = 对替身说话（spec 0029 / 0039）。它不是"已经回复了对面"，
    // 不该参与 selfEpoch——否则会把自己刚下指令时对面还没处理的 @ 吞掉。
    // 跨工作区确认请求（spec 0083）是 agent 以本人身份 @ 本人发的：带固定标记时
    // 记 out，不算指令，也不能把同批更早的待回标成已回。
    const isCrossAsk = (m) => String(m.content || "").includes(workspaces.CROSS_ASK_MARK);
    const isCmdMsg = (m) => this.isSelf(platform, m.sender_id) &&
      isMention(m, selfIds, names) && !isCrossAsk(m);
    const progressIds = new Set((chat.progress?.ids || []).map(String));
    const selfEpoch = Math.max(0, ...messages
      .filter((m) => this.isSelf(platform, m.sender_id) && !isCmdMsg(m) &&
        !isCrossAsk(m) && !progressIds.has(String(m.msg_id)))
      .map((m) => Number(m.ts_epoch) || 0));
    // 水位只用于展示与旧数据兼容；「新不新」由 seen 环回答（spec 0065）。
    let best = null;
    for (const m of messages) {
      const epoch = Number(m.ts_epoch) || 0;
      if (!best || epoch > best.epoch) {
        best = { epoch, ts: String(m.ts || ""), id: String(m.msg_id) };
      }
    }
    const seen = new Set((chat.seen || []).map(String));
    // 两条硬边界（spec 0065 事故复盘）：
    // 1) 水位 `last_epoch` 之前的历史一律不回溯（旧 bug 漏掉的也不补，避免重载风暴）；
    // 2) 只处理最近 10 分钟的消息；更早的记 skip，不进批次。
    // 同秒消息用 `seen` 去重（`<` 而不是 `<=`，同一秒的新消息仍能进来）。
    const rawFloor = Math.max(0, Number(chat.last_epoch) || 0);
    const now = nowSec();
    // 水位跑到未来（时钟回拨 / 脏数据）：按 0 处理，否则当前消息会被永久挡住。
    const floor = !baseline && rawFloor <= now + 60 ? rawFloor : 0;
    const windowFloor = now - TRIGGER_WINDOW_SEC;
    const classified = [];
    const newIds = new Set();
    for (const m of messages) { // 最新在前
      const id = String(m.msg_id);
      // 进度卡是本人发的 Card，不是“本人已回复”；不进 recent/selfEpoch/newIds。
      if (progressIds.has(id)) continue;
      // 读过的不再分类：账号流与对账都会重读重叠区间（spec 0065）。
      if (advance && seen.has(id)) continue;
      const epoch = Number(m.ts_epoch) || 0;
      // 水位只挡「见过」或「超出触发窗」的历史（spec 0093）：索引迟到时，同会话后一条
      // 先被搜到会把 last_epoch 抬过去，迟到的 @ 就永久进不来——见过的照旧跳过，
      // 没见过的只要还在触发窗内就照常分类。
      if (floor && epoch < floor && (seen.has(id) || epoch < windowFloor)) continue;
      const stale = !baseline && epoch < windowFloor;
      const isSelf = this.isSelf(platform, m.sender_id);
      const allMode = chat.kind === "group" && chat.wake_mode === "all";
      // 私聊「只认 @」：非 @ 记知会，正文不落盘、不算待回、不进唤醒批次。
      const dmMention = chat.kind !== "group" && chat.wake_mode === "mention";
      let kind;
      if (isSelf) kind = isCmdMsg(m) ? "cmd" : "out";
      else if (chat.kind === "group") kind = isMention(m, selfIds, names) ? "mention" : "fyi";
      else if (dmMention) kind = isMention(m, selfIds, names) ? "dm" : "fyi";
      else kind = "dm";
      let state;
      let skip = "";
      if (baseline) {
        state = isSelf ? "replied" : "ignored";
        skip = "baseline";
      } else if (kind === "cmd") {
        // 本人指令进批次，不当待回、不刷角标；正文保留给 agent 看。
        state = "new";
      } else if (isSelf) {
        state = "replied";
      } else if (stale) {
        // 超出时间窗：留一条「没唤醒」的记录，不建会话、不算待回。
        state = "ignored";
        skip = "out-of-window";
      } else if (kind === "fyi") {
        // 全量模式：群里的非 @ 消息也要叫醒 agent（只看不回），所以记 new。
        state = allMode ? "new" : "ignored";
        skip = allMode ? "" : "no-mention";
      } else {
        state = "new";
      }
      if (state === "new") newIds.add(id);
      const keepBody = (state === "new" || state === "opened") && kind !== "out";
      classified.push({
        msg_id: id,
        sender_id: String(m.sender_id || ""),
        sender_name: String(m.sender_name || ""),
        content: keepBody ? String(m.content || "") : "",
        ts: String(m.ts || ""),
        ts_epoch: epoch,
        kind,
        state,
        skip,
        msg_type: String(m.msg_type || ""),
        app_link: String(m.app_link || ""),
        media_id: String(m.media_id || ""),
        media_paths: Array.isArray(m.media_paths) ? m.media_paths : [],
        reply_to: keepBody ? String(m.reply_to || "") : "",
        quote: keepBody && m.quote && typeof m.quote === "object" ? m.quote : null,
      });
    }
    // 值班活跃：只记「会叫醒分身」的新消息；本人消息、基线、群里的非 @ 闲聊不算。
    // 用消息自身时间而不是 now，补拉旧消息不会把退役时钟往后推。
    let hitEpoch = 0;
    for (const m of classified) {
      if (!newIds.has(m.msg_id)) continue;
      if (m.kind === "out" || m.kind === "cmd") continue;
      const hit = m.kind === "dm" || m.kind === "mention" || m.kind === "service" ||
        (chat.kind === "group" && chat.wake_mode === "all" && m.kind === "fyi");
      if (hit) hitEpoch = Math.max(hitEpoch, Number(m.ts_epoch) || 0);
    }
    if (hitEpoch) {
      chat.duty = chat.duty || {};
      chat.duty.last_hit_at = Math.max(Number(chat.duty.last_hit_at) || 0,
        Math.min(hitEpoch, nowSec()));
    }
    const newCmd = classified.some((m) => newIds.has(m.msg_id) && m.kind === "cmd");
    if ((hitEpoch || newCmd) && chat.duty?.state === "closing") {
      duty.cancelClosing(chat, { now: nowSec(), reason: "有新消息，取消收尾" });
    }
    this.state.mergeRecent(chat, classified);
    if (advance) this.state.markSeen(chat, messages.map((m) => String(m.msg_id)));
    // 只收口「已经给过 agent」的行：本人发言证明不了答过没投递的 @（spec 0065）。
    if (!baseline && selfEpoch) this.state.markEarlierReplied(chat, selfEpoch);
    // 点开只读（wake=false）不推进游标 / seen：这次发现的新消息留给下一轮定时唤醒，
    // 否则批次会被“看过”吞掉，永远不会叫醒 agent。
    if (advance) {
      // 水位只前进不后退；唯一例外是水位跑到了未来（时钟回拨 / 脏数据），允许用本轮最新值纠正。
      const prevEpoch = Number(chat.last_epoch) || 0;
      const implausible = prevEpoch > now + 60;
      // 截断窗口先把水位钉在窗口起点（只升不降）：没读到的区间必须留给下一跳，
      // 否则 verify 的 floor 会把它们静默过滤掉——17:37 私聊 @ 就是这么丢的。
      const ceiling = capEpoch > 0 ? capEpoch : Infinity;
      if (best && best.epoch > ceiling) {
        // 截断窗口：水位钉在窗口起点（必要时回退），否则 verify 的 floor 会把窗口内
        // 没读到的消息当成「已经读过」直接过滤掉——17:37 私聊 @ 就是死在这里。
        if (chat.last_epoch !== ceiling) {
          chat.last_epoch = ceiling;
          chat.last_ts = "";
          chat.last_msg_id = "";
        }
      } else if (best && (implausible || best.epoch >= prevEpoch)) {
        chat.last_epoch = best.epoch;
        chat.last_ts = best.ts;
        chat.last_msg_id = best.id;
      } else if (baseline && !messages.length) {
        chat.last_epoch = nowSec();
        chat.last_ts = "";
      }
    }
    const batch = this.state.pendingUndelivered(chat, DELIVER_BATCH);
    return { batch, newIds, selfEpoch };
  }

  /**
   * 本人指令的防回环熔断：同一会话 10 分钟最多 5 次 cmd 唤醒。
   * 一旦 agent 的回复里也 @ 了自己，每轮都会带一条 cmd；不拦会无限烧 token。
   * 超限写 chat.last_error（面板与 /api/logs 可见），窗口过后自然恢复。
   */
  allowCmdWake(chat) {
    const key = chatKey(chat.platform, chat.chat_id);
    const now = nowSec();
    const win = 600;
    const max = 5;
    const list = (this.cmdWakes.get(key) || []).filter((t) => now - t < win);
    if (list.length >= max) {
      const msg = `本人指令 10 分钟内超过 ${max} 条，已暂停唤醒（疑似回环）`;
      if (chat.last_error !== msg) {
        chat.last_error = msg;
        this.state.save();
        this.logError(chat.platform, chat.name, msg);
      }
      return false;
    }
    list.push(now);
    this.cmdWakes.set(key, list);
    return true;
  }

  async maybeWake(chat, batch = null) {
    if (!chat.watching || chat.blocked) return false;
    const now = nowSec();
    // 先收口窗口外的旧积压：它们不叫醒、不建会话，只留记录（spec 0065）。
    if (this.state.expireOutOfWindow(chat, now, TRIGGER_WINDOW_SEC)) this.state.save();
    const floor = now - TRIGGER_WINDOW_SEC;
    let rows = Array.isArray(batch) ? batch : this.state.pendingUndelivered(chat, 0);
    rows = rows.filter((m) => (Number(m.ts_epoch) || 0) >= floor);
    if (rows.length > DELIVER_BATCH) rows = rows.slice(0, DELIVER_BATCH);
    if (rows.some((m) => m.kind === "cmd") && !this.allowCmdWake(chat)) return false;
    // 已被取消、正在收尾的旧轮不算在飞：它不该让新消息的载荷被标成「上一轮被打断」。
    const active = typeof this.turns?.busy === "function"
      ? this.turns.busy(chat.platform, chat.chat_id)
      : !!this.turns?.isActive(chat.platform, chat.chat_id);
    const allMode = chat.kind === "group" && chat.wake_mode === "all";
    // 指令是交互，不等合并窗口：窗口内的旁观消息仍按窗口攒着。
    const hasCmd = rows.some((m) => m.kind === "cmd");
    if (allMode && rows.length && !hasCmd) {
      // 合并窗口：窗口内攒着，下一轮一次给过去。窗口 0 = 不合并。
      const win = Math.max(0, Number(this.cfg.poll?.group_wake_sec ?? 60) || 0);
      const since = nowSec() - (Number(chat.last_wake_at) || 0);
      if (win > 0 && chat.last_wake_at && since < win) return false;
    }
    if (rows.length) {
      if (!this.turns) return false;
      // 全局闸：一轮风暴里最多每分钟起 5 个会话，其余下一跳排队；本人指令不排队。
      const nowW = nowSec();
      const recentWakes = (this.wakeTimes || []).filter((t) => nowW - t < 60);
      if (!hasCmd && recentWakes.length >= WAKE_MAX_PER_MIN) return false;
      this.wakeTimes = recentWakes;
      // 纯 drain（这批消息都早于上次唤醒）不打断在飞轮次；有新命中才打断。
      const fresh = !chat.last_wake_at ||
        rows.some((m) => (Number(m.ts_epoch) || 0) > (Number(chat.last_wake_at) || 0));
      const r = await this.turns.wake(chat, { interrupted: active && fresh, batch: rows });
      if (r.ok) {
        this.wakeTimes.push(nowSec());
        chat.last_wake_at = nowSec();
        this.state.markDelivered(chat, rows.map((m) => m.msg_id));
        this.state.save();
      }
      return !!r.ok;
    }
    if (chat.wake?.failed && !active && this.state.pendingCount(chat) > 0 && this.turns) {
      // 重试同样受全局闸约束，别用重试绕过去；只重试窗口内、还没投递的行。
      const retry = this.state.pendingUndelivered(chat, DELIVER_BATCH)
        .filter((m) => (Number(m.ts_epoch) || 0) >= floor);
      if (!retry.length) return false;
      const nowW = nowSec();
      const recentWakes = (this.wakeTimes || []).filter((t) => nowW - t < 60);
      if (recentWakes.length >= WAKE_MAX_PER_MIN) return false;
      this.wakeTimes = recentWakes;
      const r = await this.turns.wake(chat, { interrupted: active, batch: retry });
      if (r.ok) {
        this.wakeTimes.push(nowSec());
        this.state.markDelivered(chat, retry.map((m) => m.msg_id));
        this.state.save();
      }
      return !!r.ok;
    }
    return false;
  }

  // ---- 本人 @ 自己 + 关键词 = 启动值班（spec 0046） -------------------------

  /** 记一条命令结果；`starting` 不算终态，重启或下一轮可以重试。 */
  writeCommand(chat, msg, keyword, result, reason) {
    // 回执记录跨命令保留：下一条 already 不该把上一次「已发」的状态抹掉。
    const reply = chat.command?.reply && typeof chat.command.reply === "object"
      ? { ...emptyCommandReply(), ...chat.command.reply } : emptyCommandReply();
    chat.command = {
      at: nowSec(),
      keyword: normalizeKeyword(keyword),
      msg_id: String(msg?.msg_id || ""),
      result,
      reason: String(reason || "").slice(0, 160),
      reply,
    };
  }

  /**
   * 启动成功后在本会话回一条回执（spec 0048）。只在真正拉起值班时调用；
   * 失败不回滚 watching，只把原因记进 command.reply 并留一行日志。
   */
  async sendStartReply(chat) {
    const text = replyText(this.cfg.command);
    if (!text) return { ok: true, skipped: true };
    let out;
    try {
      out = await this.im.adapter(chat.platform).sendText(chat.chat_id, text);
    } catch (e) {
      out = { ok: false, error: `${e?.name || "Error"}: ${e?.message || e}` };
    }
    chat.command.reply = {
      at: nowSec(),
      ok: !!out?.ok,
      msg_id: String(out?.message_id || ""),
      error: out?.ok ? "" : String(out?.error || "send failed").slice(0, 160),
    };
    try { this.state.save(); } catch { /* 记录失败不影响值班 */ }
    if (!out?.ok) {
      this.logger.warn?.(`[im-standin] start reply ${chat.platform}:${chat.chat_id}: ` +
        chat.command.reply.error);
    }
    return out;
  }

  /**
   * 从一批消息里消费启动指令。真正开了会话的那条从唤醒批次移除；
   * 只处理最新一条未处理过的，重复消息按 msg_id 幂等。
   *
   * `already` 不消费：会话本来就在值班时，「我自己 @ 自己」仍然是一次 @ 命中，
   * 该照常交给 agent（spec 0039 的对替身说话），不能因为没新建会话就连正文一起吞掉。
   */
  async consumeStartCommands(chat, batch, { source = "poll" } = {}) {
    const cfg = this.cfg.command || {};
    if (!commandEnabled(cfg)) return { consumed: new Set(), results: [], started: false };
    const keyword = normalizeKeyword(cfg.start_keyword);
    const selfIds = this.selfIds(chat.platform);
    const names = this.selfNames(chat.platform);
    const hits = (Array.isArray(batch) ? batch : [])
      .filter((m) => m && m.kind === "cmd" &&
        isStartCommand(m, { selfId: selfIds[0] || "", selfIds, selfNames: names, keyword }))
      .sort((a, b) => (Number(b.ts_epoch) || 0) - (Number(a.ts_epoch) || 0));
    const consumed = new Set();
    const results = [];
    let started = false;
    for (const m of hits) {
      const r = await this.startDutyFromCommand(chat, m, { source, keyword });
      if (r?.deduped) {
        // 真开过会话的重复（扫描先命中、下一轮又捞到）不能再叫醒一次；
        // already 的重复没有副作用，照常往下交给 agent。
        if (r?.result === "started") consumed.add(String(m.msg_id));
        continue;
      }
      results.push(r);
      if (r?.result === "started") started = true;
      // already = 本来就在值班，没有可开的东西：这条不进 consumed，继续往下交给 agent。
      if (r?.result !== "already") consumed.add(String(m.msg_id));
      break;
    }
    return { consumed, results, started };
  }

  /**
   * 在指定会话启动值班。硬约束：同一 platform:chat_id 只能有一个值班会话。
   * 已绑定会话 / 正在启动 → 冲突，不再 open；空绑定只补开，不新建第二个。
   */
  async startDutyFromCommand(chat, msg, { source = "poll", keyword = "" } = {}) {
    if (!chat || !msg) return { ok: false, result: "failed", reason: "missing_chat" };
    const kw = normalizeKeyword(keyword || this.cfg.command?.start_keyword);
    if (!kw) return { ok: false, result: "failed", reason: "no_keyword" };
    const key = chatKey(chat.platform, chat.chat_id);
    const current = this.state.getChat(chat.platform, chat.chat_id) || chat;
    const prev = current.command || {};
    if (prev.msg_id === String(msg.msg_id) && prev.result && prev.result !== "starting") {
      return { ok: true, result: prev.result, reason: prev.reason, deduped: true };
    }
    if (this.dutyStarts.has(key)) {
      return { ok: false, result: "already", reason: "值班正在启动，没有重复创建" };
    }
    this.dutyStarts.set(key, true);
    try {
      if (current.blocked) {
        this.writeCommand(current, msg, kw, "blocked", "会话已屏蔽，不能启动值班");
        this.state.save();
        return { ok: false, result: "blocked", reason: current.command.reason };
      }
      const busy = typeof this.turns?.busy === "function"
        ? this.turns.busy(current.platform, current.chat_id)
        : !!this.turns?.isActive?.(current.platform, current.chat_id);
      // 已有一个值班会话：不新建第二个；关键词这条消息由开关消费，不再交给 agent。
      if (current.watching && current.dsh_session) {
        this.writeCommand(current, msg, kw, "already",
          "已在值班且已绑定会话，没有重复创建");
        this.state.save();
        return { ok: true, result: "already", reason: current.command.reason };
      }
      if (current.watching && busy) {
        this.writeCommand(current, msg, kw, "already", "值班正在启动，没有重复创建");
        this.state.save();
        return { ok: true, result: "already", reason: current.command.reason };
      }

      this.writeCommand(current, msg, kw, "starting", "正在启动值班");
      current.watching = true;
      current.target = true;
      current.timer = 1;
      if (current.kind === "group") {
        if (!this.canMention(current.platform)) current.wake_mode = "all";
        else if (current.wake_mode !== "all") current.wake_mode = "mention";
      } else if (!["all", "mention"].includes(current.wake_mode)) {
        current.wake_mode = "all";
      }
      if (!current.send_mode) {
        current.send_mode = this.cfg.send_mode_default === "auto" ? "auto" : "draft";
      }
      if (!String(current.workspace || "").trim()) {
        const joinWs = workspaces.resolveJoinDefault(this.state.data.chats, this.cfg);
        if (joinWs) current.workspace = joinWs;
      }
      // 用户显式动作优先于排队 / 进行中的分诊：清掉事件，陈旧 ignore 决策不能把它再关掉。
      const d = current.duty || (current.duty = {});
      d.state = "watch";
      d.trigger = "manual";
      d.by = "user";
      d.decided_at = nowSec();
      d.reason = `你在 IM 里 @ 自己用「${kw}」启动值班`.slice(0, 160);
      d.confidence = 1;
      d.review_at = 0;
      d.error = "";
      d.attempts = 0;
      d.close_at = 0;
      d.event_id = "";
      d.event_at = 0;
      d.triaged_at = 0;
      // 指令可能来自未启用平台？飞书扫描只跑已启用平台；这里仍按面板加入的口径补启用。
      const enabled = this.cfg.platforms || [];
      if (!enabled.includes(current.platform)) {
        this.cfg.platforms = SUPPORTED_PLATFORMS
          .filter((p) => p === current.platform || enabled.includes(p));
      }
      this.state.save();

      // 跨会话搜索只拿到这一条指令：先补一次最近上下文（只读，不推进水位）。
      // 首次见到的会话 pollChat 会走 baseline 并清空正文，所以再取一次原始消息给开场
      // prompt 用；两个调用都失败时才退回只有指令本身。
      let contextMessages = null;
      if (source === "scan") {
        try {
          await this.pollChat(current.platform, current.chat_id, {
            name: current.name, kind: current.kind, force: true, wake: false,
            handleCommands: false,
          });
        } catch { /* 补不到上下文就用指令本身 */ }
        const selfIds = this.selfIds(current.platform);
        const selfId = selfIds[0] || "";
        const names = this.selfNames(current.platform);
        try {
          const raw = await this.fetchThread(current.platform, current.chat_id, 30);
          if (raw.ok && raw.items.length) {
            contextMessages = raw.items
              .map((m) => {
                const isSelf = this.isSelf(current.platform, m.sender_id);
                let kind = "dm";
                if (isSelf) {
                  kind = isStartCommand(m, { selfId, selfIds, selfNames: names, keyword: kw })
                    ? "cmd" : "out";
                } else if (current.kind === "group") {
                  kind = isMention(m, selfIds, names) ? "mention" : "fyi";
                }
                return {
                  ...m,
                  kind,
                  state: "new",
                  content: String(m.content || ""),
                  media_paths: Array.isArray(m.media_paths) ? m.media_paths : [],
                };
              })
              .sort((a, b) => (Number(b.ts_epoch) || 0) - (Number(a.ts_epoch) || 0))
              .slice(0, 10);
          }
        } catch { /* 取不到原文就用本地 recent 兜底 */ }
        if (current.kind !== "group" &&
            (current.name === current.chat_id || !current.name)) {
          const other = (contextMessages || current.recent || []).find((m) =>
            m.sender_id && !this.isSelf(current.platform, m.sender_id) &&
            String(m.sender_name || "").trim());
          if (other) current.name = String(other.sender_name).trim();
        }
      }

      let r;
      if (!this.turns?.open) {
        r = { ok: false, reason: "host_unavailable" };
      } else {
        const ctx = {
          command: { keyword: kw, msg_id: String(msg.msg_id || ""), source },
        };
        if (source === "scan") {
          if (contextMessages?.length) ctx.messages = contextMessages;
          else if (!this.turns.openMessages?.(current)?.length) ctx.messages = [commandRow(msg)];
        }
        try {
          r = await this.turns.open(current, { reason: "command", dutyContext: ctx });
        } catch (e) {
          r = { ok: false, reason: String(e?.message || e?.name || e).slice(0, 160) };
        }
      }
      if (r?.ok) {
        this.writeCommand(current, msg, kw, "started", "已在当前会话启动值班");
        try {
          this.turns?.profiles?.ensureMemory?.(
            current.platform, current, this.identity[current.platform]?.self_id || "");
        } catch { /* best effort */ }
        this.state.save();
        // 回执只在这里发：already / blocked / failed 都不该在会话里多一条消息。
        await this.sendStartReply(current);
        return { ok: true, result: "started", reason: current.command.reason, open: r };
      }
      const reason = String(r?.reason || "start_failed").slice(0, 160);
      this.writeCommand(current, msg, kw, "failed", "启动失败：" + reason);
      this.state.save();
      this.logger.warn?.(`[im-standin] command start ${key}: ${reason}`);
      return { ok: false, result: "failed", reason: current.command.reason, open: r };
    } finally {
      this.dutyStarts.delete(key);
    }
  }

  /**
   * 飞书跨会话找启动指令：每分钟一条搜索，覆盖未值守私聊 / 群 / 存量会话。
   * 只消费本地复核通过的「本人 + @本人 + 关键词」；搜索失败不影响轮询。
   */
  async maybeCommandScan({ force = false } = {}) {
    const cfg = this.cfg.command || {};
    if (!commandEnabled(cfg)) return false;
    if (!this.turns?.hostReady?.()) return false;
    const candidates = [];
    for (const platform of (this.cfg.platforms || [])) {
      try {
        const adapter = this.im.adapter(platform);
        if (adapter?.supportsSelfMentions) candidates.push({ platform, adapter });
      } catch { /* 平台不可用就跳过 */ }
    }
    if (!candidates.length) {
      this.commandScanAt = nowSec();
      this.lastCommandScan = {
        ...this.lastCommandScan, at: this.commandScanAt, ok: false,
        error: "self_mentions_unavailable",
      };
      return false;
    }
    const now = nowSec();
    if (!force && this.commandScanAt && now - this.commandScanAt < COMMAND_SCAN_SEC) return false;
    this.commandScanAt = now;
    const keyword = normalizeKeyword(cfg.start_keyword);
    const startedAt = Date.now();
    let scanned = 0;
    let matched = 0;
    let started = 0;
    let failed = 0;
    let error = "";
    const seen = new Set();
    const jobs = [];
    try {
      for (const { platform, adapter } of candidates) {
        let ident = this.identity[platform];
        if (!ident?.ok || !ident.self_id) ident = await this.whoami(platform);
        if (!ident?.ok || !ident.self_id) {
          if (!error) error = "identity_unavailable";
          continue;
        }
        const selfIds = this.selfIds(platform);
        const r = await adapter.searchSelfMentions({
          selfId: ident.self_id,
          start: new Date((now - COMMAND_SCAN_LOOKBACK_SEC) * 1000),
          end: new Date(now * 1000),
        });
        if (!r.ok) {
          if (!error) error = String(r.error || "search_failed").slice(0, 200);
          continue;
        }
        scanned += r.items.length;
        const names = this.selfNames(platform);
        for (const m of r.items.slice().sort((a, b) =>
          (Number(b.ts_epoch) || 0) - (Number(a.ts_epoch) || 0))) {
          const key = `${platform}:${m?.msg_id || ""}`;
          if (!m?.chat_id || !m.msg_id || seen.has(key)) continue;
          seen.add(key);
          if (!isStartCommand(m, {
            selfId: ident.self_id, selfIds, selfNames: names, keyword,
          })) continue;
          const type = String(m.chat_type || "").toLowerCase();
          let kind = /group/.test(type) ? "group"
            : (/p2p|direct|single/.test(type) ? "p2p" : "");
          if (!kind) {
            const known = this.state.getChat(platform, m.chat_id);
            kind = known?.kind === "group" ? "group" : (known?.kind === "p2p" ? "p2p" : "");
          }
          if (!kind) continue;
          const chat = this.state.ensureChat(platform, m.chat_id, {
            name: m.chat_name || "", kind,
          });
          if (chat.blocked) continue;
          jobs.push({ chat, m });
        }
      }
      matched = jobs.length;
      for (const { chat, m } of jobs.slice(0, 20)) {
        const res = await this.startDutyFromCommand(chat, m, { source: "scan", keyword });
        if (res?.result === "started") started += 1;
        if (res?.result === "failed") failed += 1;
      }
    } catch (e) {
      error = String(e?.message || e?.name || e).slice(0, 200);
      this.logger.warn?.(`[im-standin] command scan: ${error}`);
    }
    this.lastCommandScan = {
      at: now, ok: !error, scanned, matched, started, failed,
      ms: Date.now() - startedAt, error,
    };
    return true;
  }

  async fetchThread(platform, chatId, limit = 30) {
    await this.whoami(platform);
    const n = Math.max(1, Math.min(Number(limit) || 30, 50));
    // 企微只有时间窗（最多 7 天）；飞书没有时间回看参数，不传。
    const lookbackMin = platform === "wecom"
      ? Math.min(7 * 24 * 60, Math.max(5, (Number(this.cfg.poll?.backfill_hours) || 72) * 60))
      : undefined;
    try {
      const r = await this.im.adapter(platform).fetchMessages(chatId, {
        limit: n, lookbackMin,
      });
      if (!r.ok) return { ok: false, items: [], error: r.error || "fetch failed" };
      const items = r.messages.slice(0, n).map((m) => ({
        ...m, platform, chat_id: chatId, is_self: this.isSelf(platform, m.sender_id),
      }));
      // 面板线程也显示引用原文；取不到就只留指针，不阻断。
      try { await this.im.adapter(platform).resolveQuotes?.(items); } catch { /* 引用取不到不阻断 */ }
      return { ok: true, items, error: "" };
    } catch (e) {
      return { ok: false, items: [], error: `${e?.name || "Error"}: ${e?.message || e}` };
    }
  }

  turnInfo(chat) {
    const active = this.turns?.snapshot?.()[chatKey(chat.platform, chat.chat_id)] || null;
    const last = chat.last_turn || {};
    return {
      state: active?.state || "idle",
      since: active?.since || 0,
      last_ok: active ? active.last_ok : (last.ok ?? null),
      last_reason: active ? (active.last_reason || "") : (last.reason || ""),
      last_at: active ? (active.last_at || 0) : (last.at || 0),
    };
  }

  instances() {
    const out = [];
    for (const c of this.state.serviceChats()) {
      const ti = this.turnInfo(c);
      out.push({
        platform: c.platform, chat_id: c.chat_id,
        name: c.name || c.chat_id, kind: c.kind || "p2p",
        workspace: c.workspace || "", dsh_session: c.dsh_session || "",
        session_bound_at: c.session_bound_at || 0, session_turns: c.session_turns || 0,
        turn_state: ti.state, turn_since: ti.since,
        last_ok: ti.last_ok, last_reason: ti.last_reason, last_at: ti.last_at,
        last_warm_at: c.last_warm_at || 0, last_warm_ok: c.last_warm_ok ?? null,
        last_reset: c.last_reset || { at: 0, reason: "" },
        pending: this.state.pendingCount(c),
        watching: !!c.watching,
      });
    }
    return out;
  }

  /** 每个平台的账号流状态；runtime.stream 继续作为飞书旧别名。 */
  streamInfo() {
    const rt = this.state.data.runtime || {};
    const streams = rt.streams && typeof rt.streams === "object" ? rt.streams : {};
    const out = {};
    for (const platform of SUPPORTED_PLATFORMS) {
      const prev = streams[platform]
        || (platform === "feishu" && rt.stream && typeof rt.stream === "object" ? rt.stream : {});
      out[platform] = { ...prev, supported: this.streamable({ platform }) };
    }
    return out;
  }

  pollInfo() {
    const p = this.cfg.poll || {};
    const rows = this.state.listChats();
    let targets = [];
    try { targets = this.candidates(this.cfg.platforms || []); } catch { targets = []; }
    const streams = this.streamInfo();
    return {
      interval_min: Number(p.interval_min) || 10,
      interval_sec: this.intervalSec,
      fast_sec: this.fastSec,
      fast_at: this.fastAt,
      last_fast: this.lastFast,
      min_interval_min: 10,
      dm_scope: p.dm_scope || "recent",
      dm_recent: Number(p.dm_recent) || 20,
      cooldown_sec: this.cooldownSec,
      group_wake_sec: Math.max(0, Number(p.group_wake_sec ?? 60) || 0),
      next_cycle_at: this.nextCycleAt,
      due_in: Math.max(0, Math.floor(this.nextCycleAt - nowSec())),
      timer_dm: targets.filter((t) => (t.kind || "p2p") === "p2p").length,
      timer_group: targets.filter((t) => t.kind === "group").length,
      groups: rows.filter((r) => r.kind === "group").length,
      blocked: rows.filter((r) => r.blocked).length,
      blocked_dm: rows.filter((r) => r.blocked && (r.kind || "p2p") === "p2p").length,
      blocked_group: rows.filter((r) => r.blocked && r.kind === "group").length,
      last_result: this.lastResult,
      command_scan: { ...this.lastCommandScan },
      // 触发时间窗：面板显示「只处理最近 N 分钟」，与 process 的硬边界同源。
      trigger_window_sec: TRIGGER_WINDOW_SEC,
      // 账号级消息流（spec 0065）：stream 是飞书旧别名，streams 供多平台面板。
      stream: streams.feishu,
      streams,
    };
  }

  async status() {
    const enabledList = this.cfg.platforms || ["feishu", "wecom"];
    const pf = [];
    for (const p of SUPPORTED_PLATFORMS) {
      const enabled = enabledList.includes(p);
      const rows = this.state.listChats().filter((r) => r.platform === p);
      const watched = rows.filter((r) => r.watching);
      const lastSyncs = rows.map((r) => r.last_sync).filter(Boolean);
      const errs = this.errors.filter((e) => e.platform === p);
      const meta = PLATFORM_META[p] || {};
      // 未启用的平台不跑 whoami：没装 CLI 的人不该在体检页看到一条假的授权失败。
      const ident = enabled ? await this.whoami(p) : { ok: false, self_id: null, name: null, detail: "未启用" };
      pf.push({
        platform: p, label: meta.label || p, color: meta.color || "#888",
        enabled,
        cli: this.im.cliPath(p),
        logged_in: enabled && !!ident.ok, self_id: ident.self_id || null,
        self_ids: Array.isArray(ident.self_ids) ? ident.self_ids : [],
        open_id: ident.open_id || "",
        self_name: ident.name || null, detail: ident.detail || "",
        identity_paused: enabled && !(ident.ok && ident.self_id),
        chats: rows.length, watched: watched.length, service: watched.length,
        blocked: rows.filter((r) => r.blocked).length,
        last_sync: lastSyncs.length ? Math.max(...lastSyncs) : 0,
        errors: errs.length, last_error: errs[0]?.msg || "",
      });
    }
    return {
      running: this.started && !this.paused,
      paused: this.paused,
      started_at: this.startedAt,
      uptime: Math.floor(nowSec() - this.startedAt),
      cycles: this.cycles,
      last_cycle_at: this.lastCycleAt,
      last_cycle_ms: this.lastCycleMs,
      next_cycle_at: this.nextCycleAt,
      poll_interval: this.intervalSec,
      poll: this.pollInfo(),
      platforms: pf,
      legacy_platforms: this.legacyPlatforms(),
      counts: this.state.counts(),
      errors: this.errors.slice(0, 8),
      dsh: this.dshStatus(),
      instances: this.instances(),
      turns: this.turns?.snapshot?.() || {},
    };
  }

  dshStatus() {
    const ok = !!this.turns?.hostReady?.();
    return {
      engine: "dsh", configured: ok, dsh_ready: ok,
      label: ok ? "跟随 DSH 配置" : "DSH 宿主未就绪",
    };
  }

  // ---- 值守分诊（spec 0040） ------------------------------------------------
  dutyCfg() {
    return this.cfg.duty || {};
  }

  async memberCountFor(chat, expected = null) {
    let r;
    try {
      r = await this.im.adapter(chat.platform).chatMembers(chat.chat_id);
    } catch (e) {
      r = { ok: false, known: false, count: 0, error: String(e?.message || e) };
    }
    const count = r.ok && r.known && Number(r.count) > 0 ? Number(r.count) : 0;
    const current = chat.duty || null;
    // 查人数期间本人可能已接管：不能把旧事件的结果写进新的 duty。
    if (expected === null || current === expected) {
      chat.duty = chat.duty || {};
      chat.duty.member_count = count;
    }
    return count;
  }

  /**
   * 一次性探针：拉最近 10 条上下文 + 从消费游标扫 @ 候选，不消费游标。
   * 返回 {context,candidates,shown,backlog,scanned_until,mode,error}；
   * at-me 搜索失败抛 at_me_failed，由 startTriage 记账并重试，不能用「只看到 10 条」ignore。
   */
  async probeForDuty(chat, { review = false, readOnly = false, membersFresh = false } = {}) {
    const dutyAtStart = chat.duty || null;
    await this.whoami(chat.platform);
    const ident = this.identity[chat.platform];
    if (!ident?.ok || !ident.self_id) throw new Error("identity_unavailable");
    const adapter = this.im.adapter(chat.platform);
    const r = await adapter.fetchMessages(chat.chat_id, { limit: 10 });
    if (!r.ok) throw new Error(String(r.error || "fetch failed").slice(0, 200));
    const selfIds = this.selfIds(chat.platform);
    const names = this.selfNames(chat.platform);
    const isMine = (m) => this.isSelf(chat.platform, m.sender_id);
    const isAtMe = (m) => !isMine(m)
      && (isMention(m, selfIds, names) || (chat.platform === "dingtalk" && m.server_at_me));
    const decorate = (m) => ({
      ...m, platform: chat.platform, chat_id: chat.chat_id,
      is_self: isMine(m),
      kind: isMine(m) ? "out" : (isAtMe(m) ? "mention" : "fyi"),
    });
    const context = r.messages.slice(0, 10).map(decorate);
    const mode = adapter.supportsAtMe ? "at_me" : "window";
    const now = nowSec();
    let candidates = [];
    let scanned_until = 0;
    if (mode === "at_me") {
      const cursor = Number(chat.duty?.sweep_epoch) || 0;
      const lookback = Math.max(1, Number(this.dutyCfg().sweep_lookback_hours) || 24);
      const start = Math.min(now, cursor > 0
        ? Math.max(0, cursor - AT_ME_OVERLAP_SEC)
        : now - lookback * 3600);
      let found;
      try {
        found = await adapter.searchAtMe({
          start: new Date(start * 1000), end: new Date(now * 1000), chatIds: [chat.chat_id],
        });
      } catch (e) {
        throw new Error("at_me_failed: " + String(e?.message || e).slice(0, 160));
      }
      if (!found.ok) {
        throw new Error("at_me_failed: " + String(found.error || "unknown").slice(0, 160));
      }
      scanned_until = now;
      const seen = new Set((Array.isArray(chat.duty?.seen_ids) ? chat.duty.seen_ids : [])
        .map(String));
      const byId = new Map();
      for (const raw of found.items || []) {
        if (String(raw.chat_id || "") !== String(chat.chat_id)) continue;
        const epoch = Number(raw.ts_epoch) || 0;
        if (!epoch || epoch > now) continue;
        if (!isAtMe(raw)) continue;
        const id = String(raw.msg_id || "");
        if (!id || seen.has(id)) continue;
        // 游标之后一律候选；游标前 120 秒内只有没见过的迟到 ID 才算。
        if (epoch < cursor - AT_ME_OVERLAP_SEC) continue;
        byId.set(id, decorate({ ...raw, kind: "mention" }));
      }
      // 搜索索引可能短暂滞后；上下文里已经看到的个人 @ 不能因为搜索没回就丢掉。
      // 仍按 seen_ids / 游标重叠过滤，保证不会重复消费。
      for (const m of context) {
        if (m.kind !== "mention") continue;
        const id = String(m.msg_id || "");
        const epoch = Number(m.ts_epoch) || 0;
        if (!id || seen.has(id) || epoch < cursor - AT_ME_OVERLAP_SEC) continue;
        if (!byId.has(id)) byId.set(id, m);
      }
      candidates = [...byId.values()].sort((a, b) =>
        (Number(a.ts_epoch) || 0) - (Number(b.ts_epoch) || 0));
    } else {
      // 企微没有 @ 回溯：窗口模式只认最近 10 条里的个人 @，限制写进载荷。
      candidates = context.filter((m) => m.kind === "mention")
        .sort((a, b) => (Number(a.ts_epoch) || 0) - (Number(b.ts_epoch) || 0));
      scanned_until = context.reduce((max, m) => Math.max(max, Number(m.ts_epoch) || 0), 0);
    }
    // 候选已单独列出，上下文去掉重复 ID，避免同一条 @ 在各出现一次。
    const candIds = new Set(candidates.map((m) => String(m.msg_id)));
    const contextOnly = context.filter((m) => !candIds.has(String(m.msg_id)));
    const shown = candidates.slice(0, MAX_DESK_CANDIDATES);
    const backlog = Math.max(0, candidates.length - shown.length);
    if (!review && !readOnly) {
      const baseline = !chat.last_epoch && !chat.last_msg_id;
      this.process(chat, context, { baseline, platform: chat.platform, advance: true });
      chat.last_sync = nowSec();
    }
    if (!readOnly && !membersFresh) await this.memberCountFor(chat, dutyAtStart);
    if (!readOnly) this.state.save();
    return { context: contextOnly, candidates, shown, backlog, scanned_until, mode, error: "" };
  }

  dutyFacts(chat) {
    const d = chat.duty || {};
    const cfg = this.dutyCfg();
    const recent = this.state.listChats()
      .filter((c) => c !== chat && c.duty?.decided_at > 0)
      .sort((a, b) => (b.duty.decided_at - a.duty.decided_at))
      .slice(0, 5)
      .map((c) => ({
        name: c.name || c.chat_id,
        action: c.duty.state,
        reason: c.duty.reason || "",
      }));
    return {
      platform: chat.platform,
      label: PLATFORM_META[chat.platform]?.label || chat.platform,
      name: chat.name || chat.chat_id,
      chat_id: chat.chat_id,
      // 本人是谁：值守台要能分清「有人被点名」和「你被点名」（spec 0051）。
      self_id: this.identity[chat.platform]?.self_id || "",
      self_name: this.identity[chat.platform]?.name || "",
      trigger: d.trigger || "manual",
      member_count: Number(d.member_count) || 0,
      member_limit: Number(cfg.max_group_members) || 0,
      watch_groups: duty.watchGroups(this.state),
      watch_max: Number(cfg.max_groups) || 0,
      quota_used: duty.quotaUsed(this.state),
      quota_max: Number(cfg.max_per_day) || 0,
      recent,
      policy_path: path.join(duty.dutyDir(this.state), "policy.md"),
      decision_path: duty.decisionPath(this.state, d.event_id),
      trial_hours: Number(cfg.trial_hours) || 0,
      review_at: Number(d.review_at) || 0,
    };
  }

  async startTriage(chat, { review = false } = {}) {
    const d = chat.duty;
    if (!d || !d.event_id) return { ok: false, reason: "no_event" };
    if (!this.turns?.hostReady?.()) return { ok: false, reason: "host_unavailable" };
    const eventId = d.event_id;
    // 用户可能在探针 / 查人数期间用启动指令接管：旧事件不能再覆盖 watch。
    const superseded = () => chat.duty !== d || d.by === "user" || d.event_id !== eventId;
    // 决策文件和它看到的候选集必须同一快照：本轮以新扫描为准，先删同 event_id 的残留文件。
    try { fs.unlinkSync(duty.decisionPath(this.state, eventId)); } catch { /* best effort */ }
    // 自动路径先在插件侧实时筛人数：超过上限、或平台根本给不出人数时，agent 只能 ignore，
    // 没必要为一次注定 ignore 的判断起 turn 花 token。缓存和旧决策值都不能放行自动事件；
    // 手动事件保留（用户显式要求），由探针刷新一次后走原决策。
    const limit = Number(this.dutyCfg().max_group_members) || 0;
    const automatic = review || d.trigger !== "manual";
    if (automatic) {
      const count = await this.memberCountFor(chat, d);
      if (superseded()) return { ok: false, reason: "superseded" };
      if (limit > 0 && (count === 0 || count > limit)) {
        d.state = "ignore";
        d.by = "system";
        d.decided_at = nowSec();
        d.reason = count > 0
          ? `群成员 ${count} 超过自动上限 ${limit}`
          : "群成员数未知，自动只能 ignore";
        d.review_at = 0;
        d.error = "";
        d.attempts = 0;
        d.close_at = 0;
        // 试用复核超限 / 未知时可能仍在 watching：与显式 ignore 一样撤掉监听与在飞轮。
        chat.watching = false;
        chat.timer = -1;
        this.turns?.cancel?.(chat.platform, chat.chat_id, "duty_ignore");
        this.state.save();
        return { ok: true, skipped: count > 0 ? "group_too_large" : "member_unknown", count };
      }
    }
    if (superseded()) return { ok: false, reason: "superseded" };
    d.state = "triaging";
    d.attempts = Math.max(0, Number(d.attempts) || 0) + 1;
    if (!review) d.triaged_at = nowSec();
    d.error = "";
    this.state.save();
    let probe;
    try {
      probe = await this.probeForDuty(chat, {
        review, readOnly: review || d.trigger === "sweep", membersFresh: automatic,
      });
    } catch (e) {
      const reason = String(e?.message || e).slice(0, 160);
      d.state = review ? "trial" : ((d.attempts >= 2) ? "failed" : "queued");
      d.error = reason;
      this.state.save();
      return { ok: false, reason };
    }
    if (superseded()) return { ok: false, reason: "superseded" };
    if (!review && d.trigger === "added" && probe.candidates.length) d.trigger = "mentioned";
    // 插件私有快照：agent 不能写；游标只在这批评完、决策落盘后越过它。
    const judged = {
      upto: probe.backlog > 0
        ? (probe.shown.length ? Number(probe.shown[probe.shown.length - 1].ts_epoch) || 0 : 0)
        : Number(probe.scanned_until) || 0,
      ids: probe.shown.map((m) => String(m.msg_id || "")).filter(Boolean),
      backlog: probe.backlog,
      mode: probe.mode,
      messages: [...probe.shown, ...probe.context]
        .sort((a, b) => (Number(a.ts_epoch) || 0) - (Number(b.ts_epoch) || 0)),
    };
    const facts = this.dutyFacts(chat);
    const r = await this.turns.deskTriage(chat, {
      eventId: d.event_id, trigger: d.trigger, review, messages: probe.context,
      candidates: probe.shown, backlog: probe.backlog, mode: probe.mode, facts,
      onDone: () => this.finishTriage(chat, { review, judged }),
    });
    if (!r.ok) {
      d.state = review ? "trial" : ((d.attempts >= 2) ? "failed" : "queued");
      d.error = String(r.reason || "desk_unavailable").slice(0, 160);
      this.state.save();
    }
    return r;
  }

  async finishTriage(chat, { review = false, judged = null } = {}) {
    const current = this.state.getChat(chat.platform, chat.chat_id);
    if (!current) return;
    const d = current.duty;
    if (!d) return;
    // 启动指令是用户显式接管：陈旧分诊结果不能再把它关掉。
    if (d.by === "user") return;
    const r = await duty.consumeDecision({
      state: this.state, chat: current, turns: this.turns, profiles: this.turns?.profiles || null, im: this.im,
      judged,
    });
    if (r.ok) {
      d.error = "";
      this.state.save();
      return;
    }
    if (r.error === "no_decision") {
      const stale = review && d.review_at && nowSec() > d.review_at + 3600;
      if (review && stale) {
        current.watching = false;
        current.timer = -1;
        d.state = "ignore";
        d.by = "system";
        d.decided_at = nowSec();
        d.reason = "试用期满未复核";
        d.review_at = 0;
        d.error = "";
        this.state.save();
        return;
      }
      d.state = (d.attempts >= 2) ? "failed" : (review ? "trial" : "queued");
      d.error = d.attempts >= 2 ? "no_decision" : "no_decision_retry";
      this.state.save();
      return;
    }
    if (!["no_decision", "no_decision_retry"].includes(r.error)) {
      d.state = review ? "trial" : "failed";
      d.error = r.error;
      this.state.save();
    }
  }

  async maybeTriage() {
    if (this.turns?.deskBusy?.()) return false;
    const queued = this.state.listChats()
      .filter((c) => c.duty?.state === "queued")
      .sort((a, b) => (a.duty.event_at - b.duty.event_at));
    if (!queued.length) return false;
    const cfg = this.dutyCfg();
    if (!cfg.enabled && queued.every((c) => c.duty.trigger !== "manual")) return false;
    if (Number(cfg.max_per_day) > 0 && duty.quotaUsed(this.state) >= Number(cfg.max_per_day)) {
      const manual = queued.find((c) => c.duty.trigger === "manual");
      if (!manual) return false;
      await this.startTriage(manual);
      return true;
    }
    const chat = queued.find((c) => c.duty.trigger === "manual") || queued[0];
    if (chat.blocked) {
      chat.duty.state = "failed";
      chat.duty.error = "blocked";
      this.state.save();
      return true;
    }
    if (chat.duty.trigger !== "manual" && !cfg.enabled) return false;
    await this.startTriage(chat);
    return true;
  }

  async maybeReview() {
    if (this.turns?.deskBusy?.()) return false;
    const due = this.state.listChats()
      .filter((c) => c.duty?.state === "trial" && c.duty.review_at > 0 &&
        c.duty.review_at <= nowSec())
      .sort((a, b) => a.duty.review_at - b.duty.review_at);
    if (!due.length) return false;
    const chat = due[0];
    if (Number(chat.duty.review_at) > 0 && nowSec() > Number(chat.duty.review_at) + 3600) {
      chat.watching = false;
      chat.timer = -1;
      chat.duty.state = "ignore";
      chat.duty.by = "system";
      chat.duty.decided_at = nowSec();
      chat.duty.reason = "试用到期未完成复核";
      chat.duty.review_at = 0;
      chat.duty.error = "";
      this.state.save();
      return true;
    }
    if (Number(chat.duty.attempts) >= 2) {
      chat.watching = false;
      chat.timer = -1;
      chat.duty.state = "ignore";
      chat.duty.by = "system";
      chat.duty.decided_at = nowSec();
      chat.duty.reason = "试用复核两次失败";
      chat.duty.review_at = 0;
      chat.duty.error = "";
      this.state.save();
      return true;
    }
    if (!this.dutyCfg().enabled) {
      chat.watching = false;
      chat.timer = -1;
      chat.duty.state = "ignore";
      chat.duty.by = "system";
      chat.duty.decided_at = nowSec();
      chat.duty.reason = "试用到期，自动分诊已关闭";
      chat.duty.review_at = 0;
      this.state.save();
      return true;
    }
    duty.newReviewEvent(chat);
    this.state.save();
    await this.startTriage(chat, { review: true });
    return true;
  }

  async maybeSweep() {
    const cfg = this.dutyCfg();
    const desk = this.state.data.desk || {};
    const every = Number(cfg.sweep_min) || 0;
    if (!cfg.enabled || every <= 0) return false;
    const feishuBaseline = Number(desk.baseline_at) || Number(this.deskBaseline("feishu").at) || 0;
    const anyBaseline = feishuBaseline || Number(this.deskBaseline("dingtalk").at) || 0;
    if (!anyBaseline) return false;
    const last = Number(desk.last_sweep_at) || 0;
    if (last && nowSec() - last < every * 60) return false;
    desk.last_sweep_at = nowSec();
    const lookback = Math.max(1, Number(cfg.sweep_lookback_hours) || 24);
    const floor = nowSec() - lookback * 3600;
    // 0078 一次性修复：旧代码把 ignore/failed 群的 @ 提前记成已消费；把 24 小时内的
    // 水位压回 floor，让清查重新看到它们。watching/retired 不动，避免重复开场。
    if (!(Number(desk.cursor_v2_at) > 0)) {
      for (const c of this.state.listChats()) {
        const st = c.duty?.state || "none";
        if (!["ignore", "failed"].includes(st)) continue;
        if (!(Number(c.duty?.sweep_epoch) > floor)) continue;
        c.duty.sweep_epoch = floor;
        c.duty.seen_ids = [];
      }
      desk.cursor_v2_at = nowSec();
    }
    this.state.save();
    const baseline = feishuBaseline;
    let scanned = 0;
    let queued = 0;
    let error = "";
    const platforms = this.cfg.platforms || [];
    try {
      if (platforms.includes("feishu")) {
        const adapter = this.im.adapter("feishu");
        if (adapter.supportsAtMe) {
          const r = await adapter.searchAtMe({ start: new Date(floor * 1000), end: new Date() });
          if (!r.ok) {
            error = String(r.error || "at_me_failed").slice(0, 200);
          } else {
            await this.whoami("feishu");
            const names = this.selfNames("feishu");
            const selfIds = this.selfIds("feishu");
            const byChat = new Map();
            for (const m of r.items) {
              scanned += 1;
              if (!isMention(m, selfIds, names)) continue;
              if ((Number(m.ts_epoch) || 0) < floor) continue;
              const chat = this.state.getChat("feishu", m.chat_id);
              if (!chat || chat.kind !== "group") continue;
              const dstate = chat.duty?.state || "none";
              // 存量群不自动重判；自动退役的群是新信号（退役后又有人 @），允许重新入队。
              if ((!baseline || Number(chat.added_at) <= baseline) && dstate !== "retired") continue;
              if (chat.blocked || chat.watching) continue;
              if (!["none", "ignore", "failed", "retired"].includes(dstate)) continue;
              if ((Number(m.ts_epoch) || 0) <= (Number(chat.duty?.sweep_epoch) || 0)) continue;
              // 用户手动停盯过：停盯时刻之前的 @ 视为已看过，不再重复入队。
              const dismissed = Number(chat.duty?.decided_at) || 0;
              if (chat.duty?.state === "ignore" && chat.duty?.by === "user"
                && dismissed > 0 && (Number(m.ts_epoch) || 0) <= dismissed) continue;
              if (!byChat.has(m.chat_id)) byChat.set(m.chat_id, { chat, newest: 0 });
              byChat.get(m.chat_id).newest = Math.max(byChat.get(m.chat_id).newest,
                Number(m.ts_epoch) || 0);
            }
            for (const { chat, newest } of byChat.values()) {
              duty.newEvent(chat, "sweep");
              chat.duty.last_hit_at = Math.max(Number(chat.duty.last_hit_at) || 0,
                Math.min(newest, nowSec()));
              queued += 1;
            }
          }
        }
      }
      if (platforms.includes("dingtalk")) {
        const adapter = this.im.adapter("dingtalk");
        if (adapter.supportsAtMe) {
          const r = await adapter.searchAtMe({ start: new Date(floor * 1000), end: new Date() });
          if (!r.ok) {
            if (!error) error = String(r.error || "at_me_failed").slice(0, 200);
          } else {
            await this.whoami("dingtalk");
            const names = this.selfNames("dingtalk");
            const selfIds = this.selfIds("dingtalk");
            const dtBaseline = this.deskBaseline("dingtalk").at || baseline;
            const byChat = new Map();
            for (const m of r.items) {
              scanned += 1;
              // 钉钉 +at-me 已在服务端过滤；没有 mentions 字段时以 server_at_me 为准。
              if (!isMention(m, selfIds, names) && !m.server_at_me) continue;
              if ((Number(m.ts_epoch) || 0) < floor) continue;
              const chat = this.state.getChat("dingtalk", m.chat_id);
              if (!chat || chat.kind !== "group") continue;
              const dstate = chat.duty?.state || "none";
              if ((!dtBaseline || Number(chat.added_at) <= dtBaseline) && dstate !== "retired") continue;
              if (chat.blocked || chat.watching) continue;
              if (!["none", "ignore", "failed", "retired"].includes(dstate)) continue;
              if ((Number(m.ts_epoch) || 0) <= (Number(chat.duty?.sweep_epoch) || 0)) continue;
              const dismissed = Number(chat.duty?.decided_at) || 0;
              if (chat.duty?.state === "ignore" && chat.duty?.by === "user"
                && dismissed > 0 && (Number(m.ts_epoch) || 0) <= dismissed) continue;
              if (!byChat.has(m.chat_id)) byChat.set(m.chat_id, { chat, newest: 0 });
              byChat.get(m.chat_id).newest = Math.max(byChat.get(m.chat_id).newest,
                Number(m.ts_epoch) || 0);
            }
            for (const { chat, newest } of byChat.values()) {
              duty.newEvent(chat, "sweep");
              chat.duty.last_hit_at = Math.max(Number(chat.duty.last_hit_at) || 0,
                Math.min(newest, nowSec()));
              queued += 1;
            }
          }
        }
      }
    } catch (e) {
      error = String(e?.message || e).slice(0, 200);
      this.logError(null, null, "sweep: " + error);
    }
    if (queued) this.state.save();
    this.lastSweep = { at: desk.last_sweep_at, ok: !error, scanned, queued, error };
    return true;
  }

  async maybeDuty() {
    if (this.dutyLock || !this.turns) return;
    this.dutyLock = true;
    try {
      const now = nowSec();
      if (!this.dutyLastCleanup || now - this.dutyLastCleanup > 86400) {
        this.dutyLastCleanup = now;
        try {
          duty.ensureDutyDir(this.state);
          duty.cleanupDecisions(this.state, 7);
          duty.cleanupRecords(this.state, this.dutyCfg());
        } catch (e) {
          this.logError(null, null, "duty cleanup: " + (e?.message || e));
        }
      }
      await this.maybeReview();
      await this.maybeSweep();
      await this.maybeTriage();
    } finally {
      this.dutyLock = false;
    }
  }

  dutyInfo() {
    const cfg = this.dutyCfg();
    const counts = duty.dutyCounts(this.state);
    const desk = this.state.data.desk || {};
    const items = this.state.listChats()
      .filter((c) => (c.duty?.state || "none") !== "none")
      .sort((a, b) => (Number(b.duty.decided_at || b.duty.event_at) || 0) -
        (Number(a.duty.decided_at || a.duty.event_at) || 0))
      .slice(0, 100)
      .map((c) => ({
        platform: c.platform, chat_id: c.chat_id, name: c.name, kind: c.kind,
        watching: !!c.watching, pending: this.state.pendingCount(c),
        duty: { ...c.duty },
      }));
    return {
      ok: true, enabled: !!cfg.enabled,
      counts: {
        ...counts,
        quota_max: Number(cfg.max_per_day) || 0,
        watch_max: Number(cfg.max_groups) || 0,
      },
      desk: {
        session_id: String(desk.dsh_session || ""),
        workspace: path.join(duty.dutyDir(this.state)),
        session_turns: Number(desk.session_turns) || 0,
        session_max_turns: Number(cfg.session_max_turns) || 0,
        last_turn: desk.last_turn || { ok: null, reason: "", at: 0 },
        last_error: String(desk.last_error || ""),
        baseline_at: Number(desk.baseline_at) || 0,
        full_baseline_at: Number(desk.full_baseline_at) || 0,
        baselines: Object.fromEntries(SUPPORTED_PLATFORMS.map((p) => {
          const b = desk.baselines?.[p] || {};
          return [p, {
            baseline_at: Number(b.at) || 0,
            full_baseline_at: Number(b.full_at) || 0,
            groups: Number(b.group_count) || (Array.isArray(b.group_ids) ? b.group_ids.length : 0),
          }];
        })),
        last_sweep_at: Number(desk.last_sweep_at) || 0,
      },
      last_sweep: this.lastSweep,
      items,
    };
  }

  async doctor() {
    const checks = [];
    const enabled = this.cfg.platforms || ["feishu", "wecom"];
    for (const p of SUPPORTED_PLATFORMS) {
      const meta = PLATFORM_META[p] || {};
      if (!enabled.includes(p)) {
        checks.push({
          platform: p, label: meta.label || p, level: "warn", name: "未启用",
          detail: "在体检页启用后才会拉取；现在不占轮询、不跑 whoami",
        });
        continue;
      }
      const ident = await this.whoami(p, true);
      const ok = !!ident.ok && !!ident.self_id;
      checks.push({
        platform: p, label: meta.label || p, level: ok ? "ok" : "fail",
        name: "身份与授权",
        detail: ok
          ? (String(ident.detail || "").slice(0, 200) || `self_id=${ident.self_id}`)
          : `身份不可用，已暂停该平台拉取：${String(ident.detail || "whoami 未返回 self_id").slice(0, 180)}`,
        self_name: ident.name || null,
      });
      let adapter;
      try { adapter = this.im.adapter(p); } catch { continue; }
      const rows = this.state.listChats().filter((r) => r.platform === p && !r.blocked);
      const probe = rows.find((r) => r.watching) || rows[0] || null;
      if (probe) {
        try {
          const r = await adapter.fetchMessages(probe.chat_id, { limit: 3 });
          checks.push({
            platform: p, label: meta.label || p, level: r.ok ? "ok" : "fail",
            name: "拉取通路",
            detail: r.ok ? `最近 ${r.messages.length} 条 · ${probe.name}` : String(r.error || "fetch failed").slice(0, 200),
          });
        } catch (e) {
          checks.push({
            platform: p, label: meta.label || p, level: "fail", name: "拉取通路",
            detail: `${e?.name || "Error"}: ${e?.message || e}`.slice(0, 200),
          });
        }
      }
    }
    const dsh = this.dshStatus();
    checks.push({
      platform: "dsh", label: "值守会话",
      level: dsh.configured ? "ok" : "warn", name: "DSH 宿主",
      detail: dsh.label,
    });
    for (const p of this.legacyPlatforms()) {
      checks.push({
        platform: p, label: PLATFORM_META[p]?.label || p, level: "warn",
        name: "插件壳不支持",
        detail: "插件不认识这个平台；存量会话保留但不拉取、不唤醒。",
      });
    }
    const sp = skillPath();
    if (!fs.existsSync(sp)) {
      checks.push({
        platform: "skill", label: "skill", level: "warn", name: "skill 路径",
        detail: `找不到 ${sp}；agent 能回但拿不到平台细节`,
      });
    }
    const di = this.dutyInfo();
    checks.push({
      platform: "duty", label: "值守分诊", level: "ok", name: "候选与值守台",
      detail: `${di.counts.queued} 排队 / ${di.counts.trial} 试用 / ${di.counts.watch} 值守 · ` +
        `今日 ${di.counts.quota_used}/${di.counts.quota_max || "不限"} · ` +
        `值守台 ${di.desk.session_turns} 次判断（每次新建） · ` +
        `上次 @ 清查 ${di.desk.last_sweep_at ? new Date(di.desk.last_sweep_at * 1000).toLocaleString() : "未跑"}`,
    });
    const due = this.candidates(this.cfg.platforms || []);
    const dmCount = due.filter((c) => (c.kind || "p2p") === "p2p").length;
    checks.push({
      platform: "poll", label: "拉取节奏", level: "ok", name: "定时拉取",
      detail: this.fastSec > 0
        ? `值守 ${this.fastSec} 秒（${due.length} 个会话，约 ${due.length * Math.floor(86400 / this.fastSec)} 次/天）` +
          ` · 发现 ${Math.floor(this.intervalSec / 60)} 分钟（私聊 ${dmCount} / 群 ${due.length - dmCount}）`
        : `${Math.floor(this.intervalSec / 60)} 分钟一轮（快车道已关） · 定时轮询 ${due.length} 个会话` +
          `（私聊 ${dmCount} / 群 ${due.length - dmCount}）`,
    });
    return { checked_at: nowSec(), checks };
  }

  logError(platform, chat, msg) {
    this.errors.unshift({
      ts: nowSec(), platform: platform || null, chat: chat || null,
      msg: String(msg || "").slice(0, 400),
    });
    this.errors = this.errors.slice(0, 40);
    this.lastErrorAt = nowSec();
  }
}
