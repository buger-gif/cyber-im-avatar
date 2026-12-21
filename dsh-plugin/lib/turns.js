/**
 * turns.js — 把唤醒 prompt 送进绑定的 DSH live 会话，等这一轮结束。
 *
 * 编排层：resolve 会话、steer 插话、followup、看门狗、日志与状态回写；
 * 载荷拼装在 `prompt.js`，这里不拼文案。
 * 没有 headless 子进程：sessionController.resolveAgent() 拿到的就是 DSH 里
 * 同一个 agent；UI 打开它不会再抢 session.lock。一个宿主进程内按 chat 串行；
 * 新消息到达时优先 steer 插到下一步；180 秒没被消费才打断当轮、合并重发。
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { chatKey, RECENT_LIMIT } from "./state.js";
import { ACK_EMOJI, MEDIA_ADAPTERS, imageMediaType } from "./im.js";
import { chatPersonId, personRefs } from "./profiles.js";
import {
  afterCompactionInjection, boundChatsForSession, clearMemoryDelivery,
  noteMemoryCommitted, prepareMemoryInjection, resourceKey,
  sessionIdOfAgent, takePendingMemoryInjection,
} from "./memory-context.js";
import { ProgressCards } from "./progress.js";
import {
  buildDeskPrompt, buildOpenPrompt, buildWakePrompt, buildWarmPrompt,
  mentionFactLine, mentionedTargets, oneLine, sanitizeUntrusted, selfLine,
  silentNoMention,
} from "./prompt.js";
import * as duty from "./duty.js";
import * as workspaces from "./workspaces.js";

export {
  buildDeskPrompt, buildOpenPrompt, buildWakePrompt, buildWarmPrompt,
  mentionFactLine, mentionedTargets, oneLine, sanitizeUntrusted, selfLine,
  silentNoMention,
};

function nowSec() {
  return Date.now() / 1000;
}

/** 插话兜底：3 分钟还没进 agent 上下文，就由插件主动打断重发（spec 0081）。 */
const STEER_TIMEOUT_SEC = 180;

/** 取 assistant 消息里的 text 块；只认正文，不读 reasoning / tool 参数。 */
function assistantText(data) {
  const msg = data && typeof data === "object" ? data.message : null;
  const parts = msg && typeof msg === "object" && msg.content != null
    ? msg.content
    : (data && typeof data === "object" ? data.content : null);
  if (!Array.isArray(parts)) return "";
  return parts
    .filter((p) => p && typeof p === "object" && p.type === "text")
    .map((p) => String(p.text || ""))
    .join("\n");
}

async function makeUserMessage(text, extraParts = []) {
  return Object.freeze({
    id: crypto.randomUUID(),
    role: "user",
    content: [{ type: "text", text }, ...extraParts],
    source: { kind: "user" },
  });
}

/**
 * 单轮看门狗：停滞超时为主、总时长上限兜底（spec 0034）。
 *
 * · start()：启动停滞计时；capSec > 0 时另起一枚从本轮开始算的总上限计时。
 * · touch()：每收到一条该会话的 session/event 调一次，只重置停滞计时——有工具产出 /
 *   模型输出就不算卡死；长任务不会再被「单轮只能跑 N 秒」的墙钟切掉。
 * · 先到先触发一次：停滞 → onTimeout("timeout")，总上限 → onTimeout("turn_cap")。
 * · stop()：本轮收口时清掉两枚计时器；触发后也不会再触发。
 */
export function turnWatchdog({ stallSec, capSec = 0, onTimeout }) {
  const ms = (sec) => Math.max(1, Math.round(Number(sec) * 1000));
  let stall = null;
  let cap = null;
  let done = false;
  const clear = () => {
    if (stall) clearTimeout(stall);
    if (cap) clearTimeout(cap);
    stall = null;
    cap = null;
  };
  const fire = (reason) => {
    if (done) return;
    done = true;
    clear();
    onTimeout(reason);
  };
  const armStall = () => {
    if (stall) clearTimeout(stall);
    stall = setTimeout(() => fire("timeout"), ms(stallSec));
    stall.unref?.();
  };
  return {
    start() {
      if (Number(capSec) > 0) {
        cap = setTimeout(() => fire("turn_cap"), ms(capSec));
        cap.unref?.();
      }
      armStall();
    },
    touch() {
      if (!done) armStall();
    },
    stop() {
      done = true;
      clear();
    },
  };
}

export class Turns {
  constructor({ state, profiles, poller = null, im = null, media = null, logger = console,
    turnLog = null, steerTimeoutMs = null }) {
    this.state = state;
    this.turnLog = turnLog;
    this.profiles = profiles;
    this.poller = poller;
    this.im = im;
    this.media = media;
    this.logger = logger;
    // 插话兜底时长（spec 0081）：默认 180s，测试可调小。
    this.steerTimeoutMs = Math.max(0, Number(steerTimeoutMs) || STEER_TIMEOUT_SEC * 1000);
    this.progressCards = new ProgressCards({ state, im, logger });
    this.sessionController = null;
    this.sessions = null;
    this.registry = null;
    this.attachments = null;
    this.llm = null;
    this.permissionPresets = null;
    this.ctx = null;
    this.active = new Map();
    this.starting = new Map();
    this.warming = new Map();
    // 回执去重：同一条消息在进程内只点一次；失败提醒每个平台每进程一次。
    this.acked = new Set();
    this.ackWarned = new Set();
    // 同一条 DSH 会话里已经下发过的人物档案：同一人不再每轮重复一份路径。
    // 换会话 / 重开 / 进程重启后从零开始（最多重复一次，不影响正确性）。
    this.seenPeople = new Map();
    // 同一条 DSH 会话里已经声明过的口径（发送方式 / 关注程度 / 本人指令规则）：
    // 只在首次或取值变化时再声明一次，未变的轮次只追加消息（spec 0045）。
    this.announcedPolicy = new Map();
    // DSH 压缩会话后模型可能看不到已声明的口径：清空记录，下一轮补一次。
    this.compactionWatcher = null;
    // 压缩后补排的原文等宿主认领：pre-step 可在当次请求前把它提入决定（spec 0102）。
    this.memoryStepWatcher = null;
    // 在飞子 agent（spec 0081）：按父会话映射到值守会话，只用于进度卡保活，不落盘。
    this.subagentRuns = new Map();
    // runId → { platform, chatId }：会话被删/重绑后仍能按 runId 清掉残留保活计数。
    this.subagentOwners = new Map();
    this.subagentStop = null;
    // 别人的轮次插话兜底计时：agent.id → { ids, arm }（spec 0081）。
    this.foreignSteerTimers = new Map();
    this.steerClaimStop = null;
    // 进程重启：上一进程留下的 running 进度卡补一次“已暂停”。
    Promise.resolve().then(() => this.progressCards.sweep()).catch((e) => {
      this.logger.warn?.(`[im-standin] progress sweep: ${e?.message || e}`);
    });
  }

  /** 进度卡生效值：私聊 / 群聊分别走全局键，会话三态覆盖；非飞书永远 false。 */
  progressCardFor(chat) {
    if (!chat || chat.platform !== "feishu") return false;
    if (chat.kind !== "p2p" && chat.kind !== "group") return false;
    if (chat.watching !== true || chat.blocked === true) return false;
    if (chat.progress_card === true) return true;
    if (chat.progress_card === false) return false;
    const cfg = this.state.data.config?.dsh || {};
    return chat.kind === "group" ? cfg.progress_card_group === true : cfg.progress_card === true;
  }

  setHost(hostCtx, rootCtx = null) {
    this.sessionController = hostCtx.sessionController || hostCtx.get?.("sessionController") || null;
    this.sessions = hostCtx.sessions || hostCtx.get?.("sessions") || null;
    this.attachments = hostCtx.attachments || hostCtx.get?.("attachments") || null;
    this.llm = hostCtx.llm || hostCtx.get?.("llm") || null;
    this.permissionPresets = hostCtx.permissionPresets || hostCtx.get?.("permissionPresets") || null;
    this.ctx = rootCtx || hostCtx;
    this.watchCompaction(this.ctx);
    this.watchMemoryStep(this.ctx);
    this.watchSubagents(this.ctx);
    this.watchSteerClaims(this.ctx);
  }

  /**
   * 画像由 agent 自己写，但 DSH 默认的 workspace-write 只允许写会话工作区。
   * 只有显式开启 dsh.full_access 时才把当前会话切到内置的 danger-full-access
   *（完整文件访问 + 不弹审批）；失败不阻塞 turn，由 agent 如实报告写不进去。
   */
  applySessionPermission(agent) {
    if (!this.state.data.config?.dsh?.full_access) return;
    if (!agent?.session) return;
    if (!this.permissionPresets?.set) {
      this.logger.warn?.("[im-standin] dsh.full_access=true，但宿主没有 permissionPresets；画像可能写不进去");
      return;
    }
    try {
      this.permissionPresets.set(agent.session, "danger-full-access");
    } catch (e) {
      this.logger.warn?.(`[im-standin] 设置 danger-full-access 失败: ${e?.message || e}`);
    }
  }

  setRegistry(registry) {
    this.registry = registry;
  }

  hostReady() {
    return !!(this.sessionController && this.sessions && this.ctx);
  }

  warmMinutes() {
    return Math.max(0, Number(this.state.data.config?.dsh?.warm_min) || 0);
  }

  ackEnabled() {
    return this.state.data.config?.dsh?.ack_reaction !== false;
  }

  /**
   * 本批要回执的消息：只认「@ 我」——群里的 mention；私聊只认 @ 模式下的 dm。
   * cmd / out / fyi 与「全部消息」模式的普通私聊都不点：回执不是替本人对旁观
   * 消息表态。一条都筛不出时返回空数组，不生成调用。
   */
  ackTargets(chat, messages) {
    const out = [];
    for (const m of (Array.isArray(messages) ? messages : [])) {
      if (!m || !m.msg_id) continue;
      if (chat.kind === "group") {
        if (m.kind === "mention") out.push(m);
      } else if (chat.wake_mode === "mention" && m.kind === "dm") {
        out.push(m);
      }
    }
    return out;
  }

  /**
   * 命中回执：followup 已被接受（会话已启动、任务载荷已送出）之后调用。
   * 尽力而为——不 await、不写 last_error、不影响 turn；平台没有反应命令时
   * 上层已返回 unsupported，这里直接跳过，不刷日志。
   */
  sendAck(chat, messages) {
    if (!this.ackEnabled() || !this.im || typeof this.im.react !== "function") return;
    for (const m of (Array.isArray(messages) ? messages : [])) {
      const id = String(m?.msg_id || "");
      if (!id) continue;
      const key = `${chat.platform}:${id}`;
      if (this.acked.has(key)) continue;
      this.acked.add(key);
      if (this.acked.size > 200) this.acked.delete(this.acked.values().next().value);
      Promise.resolve()
        .then(() => this.im.react(chat.platform, chat.chat_id, id, ""))
        .then((r) => {
          if (!r || r.ok || r.unsupported) return;
          if (this.ackWarned.has(chat.platform)) return;
          this.ackWarned.add(chat.platform);
          this.logger.warn?.(`[im-standin] ack reaction ${key}: ${r.error || "failed"}；` +
            "飞书需要 im:message.reactions:write_only 授权");
        })
        .catch((e) => {
          if (this.ackWarned.has(chat.platform)) return;
          this.ackWarned.add(chat.platform);
          this.logger.warn?.(`[im-standin] ack reaction ${key}: ${e?.message || e}`);
        });
    }
  }

  /** 本人 ID：身份在轮询器主循环里取；适配层也允许缓存同一份。取不到就空着，不猜。 */
  selfIdFor(platform) {
    return this.poller?.identity?.[platform]?.self_id ||
      this.im?.identity?.[platform]?.self_id || "";
  }

  /** 本人显示名：只用于载荷里那句「本人：谁」，取不到就留空，不影响判断。 */
  selfNameFor(platform) {
    return String(this.poller?.identity?.[platform]?.name ||
      this.im?.identity?.[platform]?.name || "").trim();
  }

  /** 本条绑定会话已经给过的人物 ID 集合；会话换了就是新集合。 */
  peopleSeenFor(platform, chatId, sid) {
    const key = `${platform}:${chatId}:${sid}`;
    let set = this.seenPeople.get(key);
    if (!set) {
      set = new Set();
      this.seenPeople.set(key, set);
      if (this.seenPeople.size > 64) {
        const oldest = this.seenPeople.keys().next().value;
        this.seenPeople.delete(oldest);
      }
    }
    return set;
  }

  /**
   * 这条 DSH 会话已经声明过的口径（发送方式 / 关注程度 / 本人指令规则）。
   * 会话换了就是新记录；换会话 / 重开后从零开始，最多补声明一次（spec 0045）。
   */
  announcedFor(platform, chatId, sid) {
    const key = `${platform}:${chatId}:${sid}`;
    let rec = this.announcedPolicy.get(key);
    if (!rec) {
      rec = {
        send_mode: "", wake_mode: "", cmd: false, rights: null, progress_card: null, hard: false,
      };
      this.announcedPolicy.set(key, rec);
      if (this.announcedPolicy.size > 64) {
        const oldest = this.announcedPolicy.keys().next().value;
        this.announcedPolicy.delete(oldest);
      }
    }
    return rec;
  }

  /**
   * 监听会话压缩：DSH 压缩会 replace 掉一段历史（compaction/summary + 成功的
   * compaction/end），模型上下文里的口径说明可能一起消失。清掉这条会话的记录，
   * 让下一轮把口径完整重带一次（spec 0045）。失败的压缩（end 带 error）没有替换
   * 上下文，不触发重带。
   */
  watchCompaction(ctx) {
    if (this.compactionWatcher || !ctx?.on) return;
    try {
      this.compactionWatcher = ctx.on("session/event", (session, event) => {
        const type = event?.type;
        if (type === "compaction/summary") {
          this.noteCompacted(session?.id);
        } else if (type === "user/message") {
          try {
            if (noteMemoryCommitted({
              state: this.state, sessionId: session?.id, message: event?.data,
            })) this.state.save?.();
          } catch (e) {
            this.logger.warn?.(`[im-standin] memory commit note: ${e?.message || e}`);
          }
        } else if (type === "compaction/end" && !event?.data?.error) {
          this.noteCompacted(session?.id);
          this.reinjectMemoryAfterCompaction(session);
        }
      });
    } catch (e) {
      this.logger.warn?.(`[im-standin] compaction watcher unavailable: ${e?.message || e}`);
    }
  }

  /**
   * DSH 的 agent.inject 只能排 next-step：成功压缩刚补排的快照会晚一次请求，
   * 收尾轮还会多走一步。pre-step waterfall 的 next() 返回后，再把本次新排进
   * next-step 的本插件快照移到当次决定：已认领消息之后、runtime context 之前。
   * 只移动本插件结构化来源；reject / 取消 / 首步空决定不移动。
   */
  watchMemoryStep(ctx) {
    if (this.memoryStepWatcher || !ctx?.on) return;
    try {
      this.memoryStepWatcher = ctx.on("agent/pre-step", async ({ agent, messages, step, signal }, next) => {
        const decision = await next();
        if (decision?.kind !== "enter" || !Array.isArray(decision.messages)
          || signal?.aborted) return decision;
        // 空的首步不因补记忆而另起请求；后续 step 可能没有 user 消息（如工具续步），可带入。
        if (decision.messages.length === 0 && step === 1) return decision;
        const sid = sessionIdOfAgent(agent);
        if (!sid || boundChatsForSession(this.state, sid).length !== 1) return decision;
        const moved = takePendingMemoryInjection(agent, decision.messages);
        if (!moved.length) return decision;
        const lastClaimed = Array.isArray(messages)
          ? decision.messages.findLastIndex((message) => messages.includes(message)) : -1;
        const at = lastClaimed >= 0 ? lastClaimed + 1 : 0;
        return { ...decision, messages: decision.messages.toSpliced(at, 0, ...moved) };
      }, { prepend: true });
    } catch (e) {
      this.logger.warn?.(`[im-standin] memory pre-step admission unavailable: ${e?.message || e}`);
    }
  }

  /**
   * 这条会话压缩过了：清掉已声明口径与已给过的人物档案指针，下一轮重新追加一次。
   * 压缩会 replace 掉一段历史，模型上下文里可能已经看不到这些说明。
   */
  noteCompacted(sessionId) {
    const sid = String(sessionId || "");
    if (!sid) return;
    const suffix = `:${sid}`;
    for (const [key, rec] of this.announcedPolicy) {
      if (!key.endsWith(suffix)) continue;
      rec.send_mode = "";
      rec.wake_mode = "";
      rec.cmd = false;
      rec.rights = null;
      rec.progress_card = null;
      rec.hard = false;
    }
    for (const key of [...this.seenPeople.keys()]) {
      if (key.endsWith(suffix)) this.seenPeople.delete(key);
    }
  }

  /**
   * 压缩成功只是可能删掉投影，不能把内存里“给过”当仍可见（spec 0095）。
   * 有 live agent 时按 projection 对账并立即排队缺的整份原文；找不到就只撤旧去重记录，
   * 下一轮载荷再按真实投影补。只看最近一次相关资源 keys，不扫目录、不扩权。
   */
  reinjectMemoryAfterCompaction(session) {
    const sid = String(session?.id || "");
    if (!sid) return;
    const bound = boundChatsForSession(this.state, sid);
    if (bound.length !== 1) return;
    const { chat } = bound[0];
    let agent = null;
    try {
      const list = this.ctx?.get?.("agents", false)?.list?.() || [];
      agent = list.find((a) => {
        const id = String(a?.session?.id || a?.session?.sessionId || a?.id || "");
        return id === sid;
      }) || null;
    } catch { /* 没有 agents 服务：走下一轮回退 */ }
    try {
      if (agent && typeof agent.inject === "function"
        && typeof agent.session?.deriveMessages === "function") {
        afterCompactionInjection({
          state: this.state, profiles: this.profiles, chat, agent,
          selfId: this.selfIdFor(chat.platform),
        });
      } else {
        clearMemoryDelivery({
          state: this.state, sessionId: sid, chatKey: bound[0].key,
        });
      }
      this.state.save?.();
    } catch (e) {
      this.logger.warn?.(`[im-standin] memory after compaction: ${e?.message || e}`);
    }
  }

  /** 给 prompt 的“已确认完整原文”标记：只管显示，不把刚排队未提交的算进去。 */
  promptMemoryFlags(memory, current, present, people) {
    const platform = current.platform;
    const bookInjected = !memory?.single && !!present?.has(
      resourceKey("book", platform, current.chat_id),
    );
    const injectedPeople = [];
    if (current.kind === "group" && people?.length) {
      for (const p of people) {
        if (present?.has(resourceKey("person", platform, p.id))) injectedPeople.push(p.id);
      }
    }
    return { bookInjected, injectedPeople };
  }

  /**
   * 人物档案指针：firstTurn 给全量；后续轮只给这条会话还没给过的人（seen 过滤）。
   * 都是确定性推导，不读正文、不建文件。
   */
  peopleFor(platform, chat, messages, { cap = 5, p2pFallback = true, seen = null } = {}) {
    const selfId = this.selfIdFor(platform);
    const refs = personRefs(messages, { selfId, cap });
    if (p2pFallback && !refs.length && chat?.kind === "p2p") {
      const id = chatPersonId(platform, chat, selfId);
      if (id) refs.push({ id, name: oneLine(chat.name) || id.slice(0, 8) });
    }
    return refs
      .map((r) => ({
        id: r.id,
        name: r.name,
        path: this.profiles.personPathFor(platform, r.id),
      }))
      .filter((r) => r.id && r.path && !(seen && seen.has(r.id)));
  }

  snapshot() {
    const out = {};
    for (const [key, h] of this.active) {
      out[key] = {
        state: h.state || "running", since: h.since || 0, started_at: h.startedAt || 0,
        last_ok: h.lastOk ?? null, last_reason: h.lastReason || "",
        last_at: h.lastAt || 0, turn_id: h.turnId || "", interrupted: !!h.interrupted,
      };
    }
    return out;
  }

  isActive(platform, chatId) {
    return this.active.has(chatKey(platform, chatId));
  }

  /** 当前是否在跑保温轮：收尾判断不能把心跳自己当成「新活」。 */
  warmActive(platform, chatId) {
    const key = chatKey(platform, chatId);
    return this.warming.has(key) || this.active.get(key)?.warm === true;
  }

  /** 落一条 turn 事件；日志永远不能拖垮值守（字段白名单在 turn-log.js）。 */
  logTurn(event, chat, fields = {}) {
    if (!this.turnLog) return;
    try {
      this.turnLog.append(event, {
        platform: chat?.platform || "",
        chat_id: chat?.chat_id || "",
        ...fields,
      });
    } catch { /* noop */ }
  }

  /**
   * 真正在跑的轮次：已被取消、正在收尾的不算。
   * 「加入 / 重开 / 切关注程度」要立刻起会话时用它判断，否则刚 cancel 的旧轮
   * 还挂在 active 里，open 会被误判成 running 而静默不开（spec 0028）。
   */
  busy(platform, chatId) {
    const handle = this.active.get(chatKey(platform, chatId));
    return !!handle && !handle.cancelled;
  }

  deskDir() {
    return path.join(this.state.dir, "duty");
  }

  deskBusy() {
    const h = this.active.get("desk:desk");
    return !!h && !h.cancelled;
  }

  clearDeskBinding(reason = "") {
    const desk = this.state.data.desk || (this.state.data.desk = {});
    desk.dsh_session = "";
    desk.session_turns = 0;
    desk.prompt_session = "";
    desk.session_bound_at = 0;
    desk.last_error = reason;
    this.state.save();
  }

  async resolveDesk() {
    const desk = this.state.data.desk || (this.state.data.desk = {});
    const dir = this.deskDir();
    fs.mkdirSync(path.join(dir, "decisions"), { recursive: true, mode: 0o700 });
    try { fs.chmodSync(dir, 0o700); } catch { /* best effort */ }
    try { fs.chmodSync(path.join(dir, "decisions"), 0o700); } catch { /* best effort */ }
    // 值守判断是一次性的：每次新建会话，不读也不复用 desk.dsh_session。
    const made = await this.agentFromCreated(await this.sessionController.create({ cwd: dir }));
    desk.workspace = dir;
    desk.dsh_session = made.sessionId;
    desk.session_bound_at = nowSec();
    desk.session_turns = 0;
    desk.prompt_session = "";
    desk.last_error = "";
    this.state.save();
    return { agent: made.agent, sessionId: made.sessionId, cwd: dir };
  }
  /**
   * 值守台 turn：独立 desk session，不唤醒群、不 ack、不下载媒体、不 post-turn poll。
   * 启动后立即返回；onDone 在 runTurn 结束回调里读决策文件。
   */
  async deskTriage(chat, {
    eventId = "", trigger = "", review = false, messages = [], candidates = [],
    backlog = 0, mode = "at_me", facts = {}, onDone = null,
  } = {}) {
    if (!this.hostReady()) return { ok: false, reason: "host_unavailable" };
    if (this.deskBusy()) return { ok: false, reason: "desk_busy" };
    let deskSession;
    try {
      deskSession = await this.resolveDesk();
    } catch (e) {
      const reason = String(e?.message || e?.name || e).slice(0, 160);
      const desk = this.state.data.desk || (this.state.data.desk = {});
      desk.last_error = reason;
      this.state.save();
      return { ok: false, reason };
    }
    if (deskSession.agent?.status === "running") {
      return { ok: false, reason: "desk_busy" };
    }
    const desk = this.state.data.desk || (this.state.data.desk = {});
    const prompt = buildDeskPrompt(chat, {
      facts: { ...facts, event_id: eventId }, messages, candidates, backlog, mode, review,
    });
    const message = await makeUserMessage(prompt);
    const fake = {
      platform: "desk", chat_id: "desk", name: "值守台", kind: "group",
      wake: {}, recent: [], prompt_session: "", last_turn: { ok: null, reason: "", at: 0 },
    };
    const turnId = crypto.randomUUID();
    const handle = {
      turnId, platform: "desk", chatId: "desk",
      cancelled: false, state: "desk", since: nowSec(), startedAt: nowSec(),
      lastOk: null, lastReason: "", lastAt: 0, promptId: message.id, agent: deskSession.agent,
      done: null, desk: true,
    };
    this.active.set("desk:desk", handle);
    desk.last_error = "";
    this.state.save();
    const done = this.runTurn(handle, {
      chat: fake, agent: deskSession.agent, sid: deskSession.sessionId,
      cwd: deskSession.cwd, message, desk: true,
    });
    handle.done = done;
    if (typeof onDone === "function") {
      done.then((r) => onDone(r)).catch((e) => {
        this.logger.warn?.(`[im-standin] desk onDone: ${e?.message || e}`);
      });
    }
    return { ok: true, started: true, turn_id: turnId, session_id: deskSession.sessionId };
  }

  async wake(chat, { interrupted = false, batch = null } = {}) {
    if (!this.hostReady()) {
      return { ok: false, reason: "host_unavailable" };
    }
    const key = chatKey(chat.platform, chat.chat_id);
    // 新消息到了：在飞 turn 先试插话，不打断（spec 0081）。
    // 插件自己起的轮次有句柄；人 / goal / 定时任务起的轮次在 _wake() 里按 agent.status 补插话。
    const old = this.active.get(key);
    if (old) {
      // 保温轮不是真实工作：真实消息到了直接取消保温轮、开真实轮（spec 0081）。
      // 保温轮的载荷已被消费过，插话进去不会走真实轮的记账/进度卡，绕开。
      if (old.warm) return this._rewake(chat, old, { batch });
      const steered = await this.steer(old, chat, { batch });
      if (steered.ok) return steered;
      if (steered.withdraw) return this._rewake(chat, old, { batch });
    }
    const hadActive = !!old;
    // 只串行化“启动”这一步，避免同一会话同时 resolve/create 两个 session；
    // turn 本身不排队（插话 / 撤回重发就是为了不排队）。
    const starting = this.starting.get(key);
    if (starting) {
      try { await starting; } catch { /* 上一次启动失败也继续 */ }
    }
    const run = this._wake(chat, { interrupted, batch, hadActive });
    return this._trackStart(key, chat, run);
  }

  /** 记录启动句柄；新轮没接手 handoff 时按取消收口，别让卡片一直挂着。 */
  async _trackStart(key, chat, run) {
    this.starting.set(key, run);
    try {
      const result = await run;
      // 已接手时 handoffs 已空，这里是 no-op。
      this.progressCards.abortHandoff(chat.platform, chat.chat_id, { ok: false, reason: "cancelled" });
      return result;
    } finally {
      if (this.starting.get(key) === run) this.starting.delete(key);
    }
  }

  /**
   * 撤回排队载荷后重发（spec 0081）：旧载荷还没进上下文，把旧消息并进新载荷一次发出。
   * 不 cancel（agent 可能正在跑别的轮）；旧监听靠 abandon 收口。
   */
  async _rewake(chat, old, { batch = null } = {}) {
    const key = chatKey(chat.platform, chat.chat_id);
    const merged = this.mergeMessages(chat, old.messages, batch);
    this.logTurn("merge", chat, { turn_id: old.turnId, owner: "plugin", count: merged.length });
    if (typeof old.abandon === "function") old.abandon("superseded");
    else { old.cancelled = true; this.cancelHandle(old); }
    this.progressCards.finish(chat.platform, chat.chat_id, old.turnId, { ok: false, reason: "superseded" });
    const starting = this.starting.get(key);
    if (starting) {
      try { await starting; } catch { /* 上一次启动失败也继续 */ }
    }
    const run = this._wake(chat, { interrupted: false, batch: merged, hadActive: true });
    return this._trackStart(key, chat, run);
  }

  /** 旧载荷 + 新消息按 msg_id 去重、按时间排序。 */
  mergeMessages(chat, oldMessages, batch) {
    const current = this.state.getChat(chat.platform, chat.chat_id) || chat;
    const seen = new Set();
    const out = [];
    for (const m of [...(oldMessages || []), ...this.wakeMessages(current, batch)]) {
      const id = String(m?.msg_id || "");
      if (!id || seen.has(id) || !this.hasBody(m)) continue;
      seen.add(id);
      out.push(m);
    }
    return out.sort((a, b) => (Number(a.ts_epoch) || 0) - (Number(b.ts_epoch) || 0));
  }

  /** 有正文或附件才算有效消息：纯媒体消息正文为空，不能因此被合并/唤醒丢掉。 */
  hasBody(m) {
    if (String(m?.content || "").trim()) return true;
    if (Array.isArray(m?.media_paths) && m.media_paths.length) return true;
    if (Array.isArray(m?.files) && m.files.length) return true;
    return false;
  }

  /**
   * 插话（spec 0081）：turn 在跑时把新消息插到最近 step 边界，不取消、不打断。
   * - {ok:true}：已插进去（或没有新消息可插）。
   * - {ok:false, withdraw:true}：载荷还在 inbox 排队，交给 wake() 合并重发。
   * - {ok:false}：其它情况走老的打断重发兜底。
   */
  async steer(old, chat, { batch = null } = {}) {
    if (!old || old.cancelled) return { ok: false };
    const current = this.state.getChat(chat.platform, chat.chat_id) || chat;
    if (!current.watching || current.blocked) return { ok: false, reason: "not_watching" };
    const agent = old.agent;
    if (!agent || !old.promptId) return { ok: false };
    // 载荷还没进上下文：撤回队列里的旧载荷，让新消息并进去一次发出，别先跑旧再插新的。
    if (!old.promptSeen && !old.adopted) {
      let removed = false;
      try { removed = !!agent.inbox?.remove?.(old.promptId); } catch { removed = false; }
      if (removed) return { ok: false, withdraw: true, handle: old };
      // remove 失败 = 已被 claim：往下按插话处理。
    }
    const messages = this.wakeMessages(current, batch);
    if (!messages.length) return { ok: true, skipped: "no_pending" };
    let payload = null;
    try {
      payload = await this.payload(current, agent, messages, {
        sid: old.sid || agent.session?.id || "", steer: true,
      });
      if (!payload?.message) return { ok: false };
      // 宿主 steer() 返回 void（排队失败会在 agent 侧抛/记错误），这里不再判断返回值。
      agent.steer(payload.message);
    } catch (e) {
      this.logger.warn?.(`[im-standin] steer ${chatKey(chat.platform, chat.chat_id)}: ${e?.message || e}`);
      return { ok: false, reason: "steer_failed" };
    }
    this.state.markDelivered(current, messages.map((m) => m.msg_id));
    payload.sent?.();
    // 记下插进 inbox 的消息 id 与正文：3 分钟没被消费要由插件收回重发（spec 0081）。
    old.steers = Array.isArray(old.steers) ? old.steers : [];
    old.steerMsgs = Array.isArray(old.steerMsgs) ? old.steerMsgs : [];
    if (payload.message?.id) old.steers.push(String(payload.message.id));
    for (const m of messages) old.steerMsgs.push(m);
    old.steeredAt = nowSec();
    this._armSteerTimer(old, current);
    this.logTurn("steer", current, { turn_id: old.turnId, owner: "plugin", count: messages.length });
    return { ok: true, steered: true, turn_id: old.turnId };
  }

  /** 插话被消费（user/message / 续轮开始）后不再兜底。 */
  _consumeSteer(handle) {
    if (!handle) return;
    handle.steers = [];
    handle.steerMsgs = [];
    this._clearSteerTimer(handle);
  }

  _clearSteerTimer(handle) {
    if (handle?.steerTimer) clearTimeout(handle.steerTimer);
    if (handle) handle.steerTimer = null;
  }

  /** 插话兜底计时：到点还停在 inbox 就由插件主动打断重发（spec 0081）。 */
  _armSteerTimer(handle, chat) {
    if (!handle) return;
    this._clearSteerTimer(handle);
    handle.steerTimer = setTimeout(() => {
      handle.steerTimer = null;
      this._steerFallback(chat, handle).catch((e) => {
        this.logger.warn?.(`[im-standin] steer fallback ${chatKey(chat.platform, chat.chat_id)}: ${e?.message || e}`);
      });
    }, this.steerTimeoutMs);
    handle.steerTimer?.unref?.();
  }

  /**
   * 插话兜底（spec 0081）：3 分钟还没被 agent 消费，就插件主动打断，
   * 把插话和积压消息合成一轮普通载荷重新发出。
   */
  async _steerFallback(chat, handle) {
    const key = chatKey(chat.platform, chat.chat_id);
    if (!handle || handle.cancelled) return false;
    if (this.active.get(key) !== handle) return false;
    const current = this.state.getChat(chat.platform, chat.chat_id) || chat;
    if (!current.watching || current.blocked) return false;
    const steered = (handle.steerMsgs || []).filter(Boolean);
    if (!steered.length) return false;
    // 可能只是没触发 user/message 事件：再对一次 inbox，真被消费了就收工。
    if (!this.hasParkedSteer(handle.agent, handle)) {
      this._consumeSteer(handle);
      return false;
    }
    const batch = [...steered, ...this.state.pendingMessages(current)];
    this.logTurn("steer_timeout", current, {
      turn_id: handle.turnId, owner: "plugin", count: steered.length,
    });
    this.logTurn("cancel", current, {
      turn_id: handle.turnId, owner: "plugin", reason: "steer_fallback",
    });
    for (const id of [...(handle.steers || [])]) {
      try { handle.agent?.inbox?.remove?.(id); } catch { /* 已 claim 就算了 */ }
    }
    this._clearSteerTimer(handle);
    handle.steerTimeout = true;
    if (typeof handle.cancel === "function") handle.cancel();
    else this.cancelHandle(handle);
    try { await handle.done; } catch { /* 旧轮已经收尾 */ }
    // 等 agent 真正空闲再重发，避免新载荷又被判成“在飞轮次”而插回收尾中的旧轮。
    try { await handle.agent?.whenIdle?.(); } catch { /* 旧轮已经收尾 */ }
    this.progressCards.finish(current.platform, current.chat_id, handle.turnId, {
      ok: false, reason: "cancelled",
    }, { pending: this.pendingSubtasks(current) });
    const starting = this.starting.get(key);
    if (starting) {
      try { await starting; } catch { /* 上一次启动失败也继续 */ }
    }
    const run = this._wake(current, { interrupted: true, batch, hadActive: false });
    return this._trackStart(key, current, run);
  }

  /** 别人的轮次插话同样兜底：180 秒还停在 inbox 就插件打断重发（spec 0081）。 */
  _watchForeignSteer(chat, agent, messageId, messages) {
    if (!messageId || !Array.isArray(messages) || !messages.length) return;
    const agentId = String(agent?.id || agent?.session?.id || "");
    const desc = { ids: [String(messageId)], timer: null, arm: null };
    const fire = async () => {
      try {
        const current = this.state.getChat(chat.platform, chat.chat_id) || chat;
        if (!this.hasParkedSteer(agent, { steers: desc.ids })) {
          this.foreignSteerTimers.delete(agentId);
          return;
        }
        this.logTurn("steer_timeout", current, {
          turn_id: "", owner: "foreign", count: messages.length,
        });
        for (const id of desc.ids) {
          try { agent.inbox?.remove?.(id); } catch { /* claimed */ }
        }
        this.foreignSteerTimers.delete(agentId);
        const batch = [...messages, ...this.state.pendingMessages(current)];
        // 目标在跑：打断后合成重发。目标已空闲：DSH 不会为插话起续轮，同样合成重发，
        // 别让这条消息永远停在 inbox 里等下一次真实唤醒。
        if (agent.status === "running") {
          try { agent.cancel({ kind: "user" }, { keepInbox: true }); } catch { /* best effort */ }
          this.logTurn("cancel", current, { turn_id: "", owner: "foreign", reason: "steer_fallback" });
        }
        // 取消是异步生效的：等 agent 真正空闲再重发，否则新载荷会被当成插话塞回旧轮（spec 0081）。
        try { await agent?.whenIdle?.(); } catch { /* 旧轮已经收尾 */ }
        this._trackStart(chatKey(current.platform, current.chat_id), current,
          this._wake(current, { interrupted: true, batch, hadActive: false }))
          .catch((e) => this.logger.warn?.(`[im-standin] foreign steer fallback: ${e?.message || e}`));
      } catch (e) {
        this.logger.warn?.(`[im-standin] steer watch: ${e?.message || e}`);
      }
    };
    desc.arm = () => {
      if (desc.timer) clearTimeout(desc.timer);
      desc.timer = setTimeout(fire, this.steerTimeoutMs);
      desc.timer?.unref?.();
    };
    const prev = this.foreignSteerTimers.get(agentId);
    if (prev?.timer) clearTimeout(prev.timer);
    this.foreignSteerTimers.set(agentId, desc);
    desc.arm();
  }

  /**
   * 插话被 agent 认领 = 已经走到 step 边界；重置 180 秒兜底计时，
   * 避免长单步（长 bash、等子任务）被误判成“没人消费”而打断（spec 0081）。
   */
  watchSteerClaims(ctx) {
    if (this.steerClaimStop || !ctx?.on) return;
    try {
      const off = ctx.on("agent/inbox/claimed", (payload) => {
        try {
          const id = String(payload?.message?.id || payload?.messageId || payload?.id || "");
          if (!id) return;
          for (const handle of this.active.values()) {
            if (!(handle.steers || []).includes(id)) continue;
            const current = this.state.getChat(handle.platform, handle.chatId);
            if (current) this._armSteerTimer(handle, current);
            return;
          }
          for (const desc of this.foreignSteerTimers.values()) {
            if (desc?.ids?.includes(id)) desc.arm?.();
          }
        } catch { /* 事件里尽力而为 */ }
      });
      this.steerClaimStop = () => { try { off?.(); } catch { /* already gone */ } };
    } catch (e) {
      this.logger.warn?.(`[im-standin] steer claim listener: ${e?.message || e}`);
    }
  }

  /** 刚插进去的消息是否还停在 inbox（DSH 会为它起续轮，spec 0081）。 */
  hasParkedSteer(agent, handle) {
    const ids = Array.isArray(handle?.steers) ? handle.steers : [];
    if (!ids.length) return false;
    const inbox = agent?.inbox;
    if (!inbox) return false;
    let parked = [];
    try {
      parked = [...(inbox.nextTurn || []), ...(inbox.nextStep || [])];
    } catch { return false; }
    if (!parked.length) return false;
    const want = new Set(ids.map(String));
    for (const item of parked) {
      const id = typeof item === "string" ? item : (item?.id || item?.message?.id || "");
      if (id && want.has(String(id))) return true;
    }
    // 读不出 id：保守当有（最多续 3 次，由 runTurn 兜底）。
    return parked.some((item) => typeof item !== "string" && !item?.id && !item?.message?.id);
  }

  /** 别人起的轮次在跑：把新消息插进去，不打断（spec 0081）；返回 null 表示插不进去。 */
  async _steerForeign(current, agent, messages) {
    if (!messages?.length || typeof agent?.steer !== "function") return null;
    try {
      const sid = agent.session?.id || agent.session?.sessionId || "";
      const payload = await this.payload(current, agent, messages, { sid, steer: true });
      if (!payload?.message) return null;
      agent.steer(payload.message);
      this.state.markDelivered(current, messages.map((m) => m.msg_id));
      payload.sent?.();
      this.logTurn("steer", current, { turn_id: "", owner: "foreign", count: messages.length });
      // 3 分钟还没被消费 → 插件打断重发（spec 0081）。
      this._watchForeignSteer(current, agent, payload.message?.id, messages);
      return { ok: true, steered: true };
    } catch (e) {
      this.logger.warn?.(`[im-standin] steer foreign ${chatKey(current.platform, current.chat_id)}: ${e?.message || e}`);
      return null;
    }
  }

  /**
   * 载荷：规则 + 会话/记忆文件 + 人物档案 + 媒体 + 消息。wake 与插话共用（spec 0081），
   * `steer: true` 只多一行插话说明，不重复整段规则。
   */
  async payload(current, agent, messages, {
    sid = "", interrupted = false, steer = false, open = false,
    dutyContext = null, probeError = "", resetMin = 0,
  } = {}) {
    const sessionId = sid || agent?.session?.id || agent?.session?.sessionId || "";
    const selfId = this.selfIdFor(current.platform);
    const memory = this.profiles.memoryFor(current.platform, current, selfId);
    const legacyPath = memory.single
      ? this.profiles.legacyBookFor(current.platform, current, selfId) : "";
    const legacyHistory = legacyPath ? this.profiles.historyPathFor(legacyPath) : "";
    const firstTurn = current.prompt_session !== sessionId;
    const seen = this.peopleSeenFor(current.platform, current.chat_id, sessionId);
    const media = await this.resolveMedia(current, messages, agent);
    const people = memory.single ? [] : this.peopleFor(current.platform, current, messages, {
      cap: 5, seen: firstTurn ? null : seen,
    });
    for (const p of people) seen.add(p.id);
    // 完整原文只走专用注入：已提交且在投影里的那份，下面的路径行才换成“已附上”。
    const memorySync = prepareMemoryInjection({
      state: this.state, profiles: this.profiles, chat: current, agent,
      selfId, messages, cap: 5,
    });
    const memoryFlags = this.promptMemoryFlags(memory, current, memorySync.presentKeys, people);
    // 值班单点优先；还没固化（未值守/老数据）时跟随新建默认。
    const sendMode = current.send_mode || this.state.data.config.send_mode_default || "draft";
    const wakeMode = current.wake_mode || (current.kind === "group" ? "mention" : "all");
    const progressCard = open ? false : this.progressCardFor(current);
    // 发言权：默认口径一直有效，本群写了自己的那一段就用它（spec 0051）。不改变发送方式。
    const rights = current.kind === "group"
      ? this.profiles.rightsFor(current.platform, current, selfId)
      : { applicable: false, custom: false };
    const rightsCustom = !!rights.custom;
    const selfName = this.selfNameFor(current.platform);
    // 这条会话已经声明过的口径：未变的轮次不再复读（spec 0045）。
    // 只有 followup / steer 成功后才写回（sent），载荷没送出去不算声明过。
    const announced = this.announcedFor(current.platform, current.chat_id, sessionId);
    const hasCmd = messages.some((m) => m.kind === "cmd");
    const prompt = open
      ? buildOpenPrompt(current.platform, current.name, current.chat_id, messages, {
          bookPath: memory.path, single: memory.single, legacyPath, legacyHistory, people,
          wakeMode, resetMin, kind: current.kind,
          sendMode, dutyContext, probeError,
          selfId, selfName, rightsCustom,
          ...memoryFlags,
        })
      : buildWakePrompt(current.platform, current.name, current.chat_id, messages, {
          bookPath: memory.path, single: memory.single, legacyPath, legacyHistory, people,
          interrupted, firstTurn, mediaMap: media.map, steer,
          wakeMode, resetMin, kind: current.kind,
          sendMode, dutyContext, announced,
          selfId, selfName, rightsCustom,
          progressCard,
          silentCount: current.kind === "group" ? silentNoMention(current) : 0,
          gap: this.showGap(current),
          ...memoryFlags,
        });
    const sent = () => {
      announced.send_mode = sendMode;
      announced.wake_mode = wakeMode;
      announced.progress_card = progressCard;
      announced.hard = true;
      if (rights.applicable) announced.rights = rightsCustom;
      if (hasCmd) announced.cmd = true;
    };
    return { message: await makeUserMessage(prompt, media.parts), firstTurn, progressCard, sent };
  }

  /** 子 agent 事件（spec 0081）：只用来让进度卡在子任务期间不被收口，不落盘。 */
  watchSubagents(ctx) {
    if (this.subagentStop || !ctx?.on) return;
    try {
      const stops = [
        ctx.on("subagent/start", (info) => this.onSubagentStart(info)),
        ctx.on("subagent/end", (info) => this.onSubagentEnd(info)),
      ];
      this.subagentStop = () => {
        for (const stop of stops) { try { stop?.(); } catch { /* already gone */ } }
      };
    } catch (e) {
      this.logger.warn?.(`[im-standin] subagent listener: ${e?.message || e}`);
    }
  }

  chatBySession(sessionId) {
    if (!sessionId) return null;
    for (const chat of this.state.listChats()) {
      const bound = chat?.dsh_session;
      const sid = typeof bound === "string" ? bound : (bound?.id || bound?.sessionId || "");
      if (sid && sid === sessionId) return chat;
    }
    return null;
  }

  /** 该会话在飞的直接子 agent 数（只算父会话是它自己的；孙辈不重复计）。 */
  pendingSubtasks(chat) {
    return this.subagentRuns.get(chatKey(chat.platform, chat.chat_id))?.size || 0;
  }

  onSubagentStart(info) {
    const runId = info?.runId ? String(info.runId) : "";
    const chat = this.chatBySession(info?.parentSessionId);
    if (!chat) return;
    const key = chatKey(chat.platform, chat.chat_id);
    // 记下归属：会话之后被删除/重绑时，onSubagentEnd 仍能按 runId 清干净。
    if (runId) this.subagentOwners.set(runId, { platform: chat.platform, chatId: chat.chat_id });
    const set = this.subagentRuns.get(key) || new Set();
    if (runId) set.add(runId);
    this.subagentRuns.set(key, set);
    this.logTurn("subagent", chat, { turn_id: "", count: set.size });
  }

  onSubagentEnd(info) {
    const runId = info?.runId ? String(info.runId) : "";
    const owner = (runId && this.subagentOwners.get(runId)) || null;
    if (runId) this.subagentOwners.delete(runId);
    const chat = this.chatBySession(info?.parentSessionId) ||
      (owner ? this.state.getChat(owner.platform, owner.chatId) : null);
    if (!chat) {
      // 会话已删/重绑：按 runId 从所有集合里清掉，别让保活计数永久残留（spec 0081）。
      if (runId) {
        for (const [key, set] of this.subagentRuns) {
          set.delete(runId);
          if (!set.size) this.subagentRuns.delete(key);
        }
      }
      if (owner) this.progressCards.release(owner.platform, owner.chatId);
      return;
    }
    const key = chatKey(chat.platform, chat.chat_id);
    const set = this.subagentRuns.get(key);
    if (!set) return;
    if (runId) set.delete(runId);
    if (!set.size) this.subagentRuns.delete(key);
    this.logTurn("subagent_end", chat, { turn_id: "", count: set.size });
    // 最后一个子任务结束：把被保活的进度卡按本轮结果收口。
    if (!set.size) this.progressCards.release(chat.platform, chat.chat_id);
  }

  /** 人工开启值守：立刻建会话/起一轮，不等新消息。在飞（未取消）则不打断，直接算成功。 */
  async open(chat, { reason = "join", dutyContext = null, probeError = "" } = {}) {
    if (!this.hostReady()) return { ok: false, reason: "host_unavailable" };
    const key = chatKey(chat.platform, chat.chat_id);
    if (this.busy(chat.platform, chat.chat_id)) return { ok: true, skipped: "running" };
    // 和 wake 一样等启动阶段收口，避免两个 followup 抢同一个 session。
    const starting = this.starting.get(key);
    if (starting) {
      try { await starting; } catch { /* 上一次启动失败也继续 */ }
    }
    if (this.busy(chat.platform, chat.chat_id)) return { ok: true, skipped: "running" };
    // 被取消的旧轮仍在收尾时，_wake 会先 cancel 再 await done，然后开新轮。
    return this._wake(chat, {
      interrupted: false, open: true, reason, dutyContext,
      probeError: String(probeError || ""),
    });
  }

  /** 开场轮取最近 30 分钟内、有正文的消息当上下文（不区分是否待回）。 */
  openMessages(chat, windowSec = 1800, limit = RECENT_LIMIT) {
    const floor = nowSec() - Math.max(60, Number(windowSec) || 1800);
    return (chat?.recent || [])
      .filter((m) => String(m.content || "").trim() && (Number(m.ts_epoch) || 0) >= floor)
      .sort((a, b) => (a.ts_epoch - b.ts_epoch))
      .slice(-limit);
  }

  /**
   * 缺口只在「本会话上次唤醒之后新发生」时提一次，不每轮复读（spec 0065）。
   * 底必须按会话算：拿值守台的时间当底，一处缺口会在之后每次唤醒里重复（spec 0068）。
   */
  showGap(chat) {
    const g = chat?.gap;
    if (!g || !(Number(g.at) > 0)) return false;
    const floor = Math.max(Number(chat?.last_turn?.at) || 0, Number(chat?.session_bound_at) || 0);
    return Number(g.at) > floor;
  }

  async _wake(chat, { interrupted = false, batch = null, open = false, hadActive = false,
    reason = "join", dutyContext = null, probeError = "" } = {}) {
    const key = chatKey(chat.platform, chat.chat_id);
    const current = this.state.getChat(chat.platform, chat.chat_id) || chat;
    // 真实消息优先：正在启动的保温轮让位；已被插话的保温轮也按取消收口（spec 0081）。
    const pendingWarm = this.warming.get(key);
    if (pendingWarm) {
      pendingWarm.cancelled = true;
      if (pendingWarm.steeredAt) {
        try { pendingWarm.cancel?.(); } catch { /* best effort */ }
      }
    }
    if (!current.watching || current.blocked) {
      return { ok: false, reason: "not_watching" };
    }
    // 插件只追加消息：没有新消息/待回就不起 turn，也不生成空载荷。
    const opening = !!open;
    const messages = opening
      ? ((dutyContext?.messages && dutyContext.messages.length)
        ? dutyContext.messages : this.openMessages(current))
      : this.wakeMessages(current, batch);
    if (!messages.length && !opening) return { ok: false, reason: "no_pending" };
    // 回执目标在启动前就定下来：之后即使被新消息打断，也不影响这一批已送出的消息。
    const ack = opening ? [] : this.ackTargets(current, messages);
    const old = this.active.get(key);
    if (old) {
      this.progressCards.handoff(chat.platform, chat.chat_id, old.turnId);
      old.cancelled = true;
      if (old.cancel) old.cancel();
      else this.cancelHandle(old);
      try { await old.done; } catch { /* old turn already gone */ }
    }
    // 保温只做一次：第二个保温周期仍没有真实消息 -> 下一条消息换新会话。
    // 两个周期都以 max(last_turn.at, session_bound_at) 为起点，保温轮不推后它。
    const warmMin = this.warmMinutes();
    let resetMin = 0;
    if (warmMin > 0 && current.dsh_session && !current.session_pinned && !this.active.has(key)) {
      const lastReal = Math.max(Number(current.last_turn?.at) || 0,
        Number(current.session_bound_at) || 0);
      if (lastReal && nowSec() - lastReal >= warmMin * 120) {
        resetMin = warmMin * 2;
        this.state.setSession(current, "", "idle");
        this.logger.info?.(`[im-standin] warm expiry ${key}: idle >= ${warmMin * 2}min`);
      }
    }
    const turnId = crypto.randomUUID();
    const handle = {
      turnId, platform: chat.platform, chatId: chat.chat_id,
      cancelled: false, state: "running", since: nowSec(), startedAt: nowSec(),
      lastOk: null, lastReason: "", lastAt: 0, promptId: "", agent: null, done: null,
    };
    current.wake = {
      at: nowSec(), failed: false, turn_id: turnId, active: true,
    };
    current.last_error = "";
    this.state.save();

    try {
      const session = await this.resolveSession(current);
      // resolveSession 可能等了很久：期间用户可能已移出值守/屏蔽/删除会话。
      if (this.state.getChat(chat.platform, chat.chat_id) !== current ||
          !current.watching || current.blocked) {
        current.wake.active = false;
        current.wake.failed = false;
        current.wake.turn_id = "";
        this.state.save();
        return { ok: false, reason: "not_watching" };
      }
      const sid = session.sessionId;
      const agent = session.agent;
      handle.agent = agent;
      this.state.setSession(current, sid);
      this.state.save();

      // 在飞的那一轮不一定是插件起的：人可以在 DSH 面板里直接发消息，goal / 定时任务
      // 也会在同一会话里起轮。此时 active 里没有句柄，但 agent 正在跑；能插话就插进去，
      // 不打断（spec 0081）；插不进去才退回打断（spec 0038 兜底）。
      // 开场（加入值守）不插话，保持 spec 0025。
      if (!opening && !hadActive && agent.status === "running") {
        const steered = await this._steerForeign(current, agent, messages);
        if (steered) {
          current.wake.at = nowSec();
          current.wake.failed = false;
          current.wake.turn_id = "";
          current.wake.active = false;
          this.state.save();
          return steered;
        }
        try { agent.cancel({ kind: "user" }, { keepInbox: true }); } catch { /* best effort */ }
        interrupted = true;
        this.logTurn("cancel", current, { turn_id: "", owner: "foreign", reason: "wake" });
      }

      // 配置开启时才把会话放进 danger-full-access；agent 需要它直接写记忆文件。
      this.applySessionPermission(agent);
      // 群：工作本 + 人物档案；单聊：对方的人物档案一份（spec 0035）。
      const built = await this.payload(current, agent, messages, {
        sid, interrupted, open: opening, dutyContext, probeError, resetMin,
      });
      this.logTurn(opening ? "open" : "wake", current, {
        turn_id: turnId, count: messages.length, interrupted, first_turn: built.firstTurn,
        ...(opening ? { trigger: reason } : {}),
      });
      handle.promptId = built.message.id;
      handle.messages = messages;
      handle.sid = sid;
      // 载荷已经写进会话：这时候才算「投递过」，失败不落标记（spec 0065）。
      this.state.markDelivered(current, messages.map((m) => m.msg_id));
      const effective = session.cwd || "";
      this.active.set(key, handle);
      handle.done = this.runTurn(handle, {
        chat: current, agent, sid, cwd: effective, message: built.message, ack,
        onSent: built.sent, progress: built.progressCard,
      });
      this.state.save();
      return { ok: true, started: true, turn_id: turnId, state: "running" };
    } catch (e) {
      const reason = typeof e === "string" ? e : (e?.message || e?.name || "wake_failed");
      this.active.delete(key);
      current.wake.active = false;
      current.wake.failed = true;
      current.wake.turn_id = "";
      current.last_turn = { ok: false, reason, at: nowSec() };
      current.last_error = reason;
      this.state.save();
      this.logger.warn?.(`[im-standin] wake ${key}: ${reason}`);
      this.logTurn("wake_failed", current, { turn_id: turnId, reason });
      return { ok: false, reason };
    }
  }

  wakeMessages(chat, batch) {
    const seen = new Set();
    const out = [];
    const add = (m) => {
      const id = String(m?.msg_id || "");
      if (!id || seen.has(id) || !this.hasBody(m)) return;
      seen.add(id);
      out.push(m);
    };
    if (Array.isArray(batch) && batch.length) {
      for (const m of batch) add(m);
    } else {
      for (const m of this.state.pendingMessages(chat)) add(m);
    }
    return out.sort((a, b) => (Number(a.ts_epoch) || 0) - (Number(b.ts_epoch) || 0));
  }

  imageLimits() {
    const lim = this.attachments?.imageLimits || {};
    const maxOne = Number(lim.maxImageBytes) || 10 * 1024 * 1024;
    return {
      maxImages: Number(lim.maxImagesPerMessage) || 4,
      maxOne,
      maxTotal: Number(lim.maxMessageImageBytes) || maxOne,
      mediaTypes: Array.isArray(lim.mediaTypes) ? lim.mediaTypes : null,
    };
  }

  existingFiles(row) {
    const out = [];
    for (const p of (row?.media_paths || [])) {
      try {
        if (fs.statSync(p).isFile()) out.push(p);
      } catch { /* 已清理/手删，下面重下 */ }
    }
    return out;
  }

  kindForPath(file, msgType) {
    if (imageMediaType(file)) return "image";
    if (msgType === "audio" || msgType === "voice") return "audio";
    if (msgType === "media" || msgType === "video") return "video";
    return "file";
  }

  infoFromPaths(message, row, paths) {
    const msgType = String(row.msg_type || message.msg_type || "");
    const files = paths.map((p) => {
      let size = 0;
      try { size = fs.statSync(p).size; } catch { /* size unknown */ }
      return {
        path: p, kind: this.kindForPath(p, msgType), name: path.basename(p),
        size, attached: false, reason: "",
      };
    });
    return {
      status: "ok", files,
      fp: (String(message.platform || "") === "wecom" || String(row.platform || "") === "wecom")
        && String(message.msg_id || "").startsWith("fp_"),
    };
  }

  /** 4 张图 / 10MB 上限（优先用 DSH attachments.imageLimits）；超出的只给路径。 */
  applyBudget(files, budget, limits, candidates) {
    for (const f of files) {
      if (f.kind === "image") {
        if (budget.images >= limits.maxImages) f.reason = "over_limit";
        else if (f.size > limits.maxOne) f.reason = "too_large";
        else if (budget.imageBytes + f.size > limits.maxTotal) f.reason = "over_limit";
        else {
          budget.images += 1;
          budget.imageBytes += f.size;
          candidates.push(f);
        }
      }
      budget.totalBytes += f.size;
    }
    if (budget.totalBytes > limits.maxTotal * 2) budget.exhausted = true;
  }

  async modelSupportsImages(agent) {
    if (!this.llm?.resolveModelInfo) return false;
    let sel = null;
    // 首选 DSH 给这个 agent 装配 prompt 时用的 exact selection；新建会话也拿得到。
    try {
      const picked = this.sessionController?.selectionFor?.(agent)?.current;
      if (picked?.provider && picked?.model) sel = { provider: picked.provider, model: picked.model };
    } catch { /* fall through */ }
    if (!sel) {
      try {
        const header = agent?.session?.requestHeader?.();
        const cfg = header?.config;
        if (cfg?.provider && cfg?.model) sel = { provider: cfg.provider, model: cfg.model };
      } catch { /* fall through */ }
    }
    if (!sel) {
      try {
        const dm = this.ctx?.get?.("agentDefaultModel");
        const picked = dm?.currentSelection?.();
        if (picked?.provider && picked?.model) sel = { provider: picked.provider, model: picked.model };
      } catch { /* fall through */ }
    }
    if (!sel) return false;
    try {
      const info = await this.llm.resolveModelInfo(sel.provider, sel.model);
      return Array.isArray(info?.inputModalities) && info.inputModalities.includes("image");
    } catch {
      return false;
    }
  }

  async admitImages(candidates, agent) {
    if (!candidates.length) return [];
    if (!this.attachments?.admitPromptContent) {
      for (const f of candidates) f.reason = "no_attachments";
      return [];
    }
    if (!(await this.modelSupportsImages(agent))) {
      for (const f of candidates) f.reason = "model_no_image";
      return [];
    }
    const limits = this.imageLimits();
    const parts = [];
    for (const f of candidates) {
      const mediaType = imageMediaType(f.path);
      if (!mediaType || (limits.mediaTypes && !limits.mediaTypes.includes(mediaType))) {
        f.reason = "unsupported_format";
        continue;
      }
      let data;
      try {
        data = fs.readFileSync(f.path).toString("base64");
      } catch {
        f.reason = "missing_file";
        continue;
      }
      try {
        const admitted = await this.attachments.admitPromptContent([{
          type: "image", mediaType, data, name: f.name,
        }]);
        const image = (admitted || []).find((p) => p?.type === "image");
        if (!image) throw new Error("no_image_part");
        parts.push(image);
        f.attached = true;
      } catch (e) {
        f.reason = "admit_failed";
        this.logger.warn?.(`[im-standin] image admit failed: ${e?.message || e}`);
      }
    }
    return parts;
  }

  /**
   * 只处理本次唤醒要交给 agent 的消息：sticker 只标表情；适配类型下载并
   * 复用已有 media_paths；未适配/失败只留标记。图片在模型支持时转成
   * DSH image block，其余给本地路径。
   */
  async resolveMedia(chat, messages, agent) {
    const map = new Map();
    const list = (messages || []).filter((m) => m && m.msg_type && m.msg_type !== "text");
    if (!list.length) return { map, parts: [] };
    const limits = this.imageLimits();
    const budget = { images: 0, imageBytes: 0, totalBytes: 0, exhausted: false };
    const candidates = [];
    let changed = false;
    for (const m of list) {
      const msgType = String(m.msg_type || "");
      if (msgType === "sticker") {
        map.set(m.msg_id, { sticker: true });
        continue;
      }
      const row = chat.recent.find((x) => x.msg_id === m.msg_id) || m;
      const fp = chat.platform === "wecom" && String(m.msg_id || "").startsWith("fp_");
      if (!MEDIA_ADAPTERS[chat.platform]?.types.includes(msgType)) {
        map.set(m.msg_id, { status: "unsupported", fp });
        continue;
      }
      const existing = this.existingFiles(row);
      if (existing.length) {
        if (existing.length !== (row.media_paths || []).length) {
          row.media_paths = existing;
          changed = true;
        }
        const info = this.infoFromPaths(m, row, existing);
        info.fp = fp;
        this.applyBudget(info.files, budget, limits, candidates);
        map.set(m.msg_id, info);
        continue;
      }
      if (budget.exhausted) {
        map.set(m.msg_id, { status: "failed", fp, error: "budget" });
        continue;
      }
      const download = await this.im?.downloadMedia?.(chat.platform, chat.chat_id, m, {
        timeoutMs: 20000,
      }) || { ok: false, files: [], error: "im_unavailable" };
      if (download.sticker) {
        map.set(m.msg_id, { sticker: true });
        continue;
      }
      if (download.no_media) continue; // 纯文字 post：不下载也不提示 CLI
      if (download.unsupported) {
        map.set(m.msg_id, { status: "unsupported", fp, error: download.error });
        continue;
      }
      if (!download.ok || !download.files?.length) {
        map.set(m.msg_id, { status: "failed", fp, error: download.error });
        continue;
      }
      const files = download.files.map((f) => {
        let size = 0;
        try { size = fs.statSync(f.path).size; } catch { /* unknown */ }
        return { ...f, size, attached: false, reason: "" };
      });
      this.applyBudget(files, budget, limits, candidates);
      const info = { status: "ok", files, fp, error: download.error || "" };
      map.set(m.msg_id, info);
      row.media_paths = files.map((f) => f.path);
      changed = true;
    }
    if (changed) this.state.save();
    const parts = await this.admitImages(candidates, agent);
    return { map, parts };
  }

  async agentFromCreated(created) {
    // sessionController.create() 公开面返回 {sessionId}，不直接给 agent；
    // 内部 commands.create 才返回 agent。统一再 resolve 一次拿 live agent。
    const sid = String(created?.sessionId || created?.agent?.id || created?.agent?.session?.id || "");
    let agent = created?.agent || null;
    if (!agent && sid) {
      const resolved = await this.sessionController.resolveAgent(sid);
      if (resolved?.error) {
        throw new Error(resolved.error.message || resolved.error.code || "session_resolve_failed");
      }
      agent = resolved?.agent || null;
    }
    if (!agent) throw new Error("create_failed: sessionController 没有返回 agent");
    return { agent, sessionId: sid || agent.id || agent.session?.id || "" };
  }

  async resolveSession(chat) {
    const raw = String(chat.workspace || "").trim();
    let effective = "";
    let entity = null;
    if (chat.session_pinned) {
      const sid = String(chat.dsh_session || "");
      if (!sid) throw new Error("session_pinned_missing");
      let resolved;
      try {
        resolved = await this.sessionController.resolveAgent(sid);
      } catch (e) {
        const code = e?.code || "";
        if (code === "session/not-found") throw new Error("session_pinned_missing");
        if (code === "session/writer-held") throw new Error("session_locked_other_host");
        throw new Error(`${e?.name || "Error"}: ${e?.message || e}`);
      }
      if (resolved && resolved.error) {
        const code = resolved.error.code || "";
        if (code === "session/not-found") throw new Error("session_pinned_missing");
        if (code === "session/writer-held") throw new Error("session_locked_other_host");
        throw new Error(resolved.error.message || code || "session_resolve_failed");
      }
      const agent = resolved?.agent;
      if (!agent) throw new Error("session_pinned_missing");
      // 固定会话的工作区跟随会话本身：不因 chat.workspace 不同就丢掉绑定。
      const cwdRaw = agent.session?.header?.cwd || agent.session?.cwd || agent.cwd || "";
      const cwd = cwdRaw ? workspaces.normalize(cwdRaw) : "";
      if (!cwd) {
        throw new Error(`workspace_missing: ${cwdRaw
          ? "固定会话的工作区不存在：" + cwdRaw
          : "固定会话没有可用工作区"}`);
      }
      if (chat.workspace !== cwd) chat.workspace = cwd;
      try { entity = await this.registry?.resolveByPath(cwd); } catch { entity = null; }
      if (entity && Array.isArray(entity.sessionIds) && !entity.sessionIds.includes(sid)) {
        try { await entity.attachSession(sid); } catch { /* cwd mismatch or already gone */ }
      }
      return { agent, sessionId: sid, cwd };
    }
    if (raw) {
      effective = workspaces.normalize(raw);
      if (!effective) {
        throw new Error(`workspace_missing: 工作区不存在：${raw}`);
      }
      try { entity = await this.registry?.resolveByPath(effective); } catch { entity = null; }
      // 目录存在但 DSH 没登记：仍然可以跑（create 用 cwd），但不能因此
      // 丢掉已有的 dsh_session —— 先按下面的正常流程尝试恢复。
    } else {
      const def = workspaces.defaultPath();
      if (def) {
        effective = def;
        try { entity = await this.registry?.resolveByPath(def); } catch { entity = null; }
      }
    }

    let sid = String(chat.dsh_session || "");
    let agent = null;
    if (sid) {
      let resolved;
      try {
        resolved = await this.sessionController.resolveAgent(sid);
      } catch (e) {
        const code = e?.code || "";
        if (code === "session/not-found") {
          resolved = null;
          chat.last_reset = { at: nowSec(), reason: "missing" };
        } else if (code === "session/writer-held") throw new Error("session_locked_other_host");
        else throw new Error(`${e?.name || "Error"}: ${e?.message || e}`);
      }
      if (resolved && resolved.error) {
        const code = resolved.error.code || "";
        if (code === "session/not-found") {
          sid = "";
          chat.last_reset = { at: nowSec(), reason: "missing" };
        } else if (code === "session/writer-held") {
          throw new Error("session_locked_other_host");
        } else {
          throw new Error(resolved.error.message || code || "session_resolve_failed");
        }
      } else if (resolved?.agent) {
        agent = resolved.agent;
      }
      if (agent && effective) {
        const cwd = agent.session?.header?.cwd || agent.session?.cwd || agent.cwd || "";
        const norm = cwd ? workspaces.normalize(cwd) : "";
        if (norm && norm !== effective) {
          // 绑定工作区变过：旧 session 在别的 cwd，丢掉绑定，按新工作区开新会话。
          agent = null;
          sid = "";
          chat.last_reset = { at: nowSec(), reason: "workspace" };
        }
      }
    }

    if (!agent) {
      const req = entity ? { workspaceId: entity.id } : (effective ? { cwd: effective } : {});
      const made = await this.agentFromCreated(await this.sessionController.create(req));
      agent = made.agent;
      sid = made.sessionId;
    }
    if (entity && sid && Array.isArray(entity.sessionIds) && !entity.sessionIds.includes(sid)) {
      try { await entity.attachSession(sid); } catch { /* cwd mismatch or already gone */ }
    }
    return { agent, sessionId: sid, cwd: effective };
  }

  /** 只解析已绑定的会话，不新建；会话不在或工作区不符都返回 null。 */
  async resolveExisting(chat) {
    const sid = String(chat.dsh_session || "");
    if (!sid || !this.hostReady()) return null;
    let resolved;
    try {
      resolved = await this.sessionController.resolveAgent(sid);
    } catch (e) {
      if (e?.code === "session/not-found") return null;
      throw e;
    }
    if (!resolved || resolved.error || !resolved.agent) return null;
    const agent = resolved.agent;
    const effective = workspaces.resolveForChat(chat).path || "";
    if (effective) {
      const cwd = agent.session?.header?.cwd || agent.session?.cwd || agent.cwd || "";
      const norm = cwd ? workspaces.normalize(cwd) : "";
      if (norm && norm !== effective) return null;
    }
    return { agent, sessionId: sid, cwd: effective };
  }

  /**
   * 值守心跳：在已绑定的会话里跑一轮维护（续上下文缓存 + 按 skill 归并画像）。
   * 不新建会话、不计入 session_turns、不推进真实 turn 的时钟；真实消息到达时会被取消。
   * 启动阶段与 wake() 共用 starting 串行：真实消息先到就让它赢，别把心跳插在前面。
   */
  async warm(chat) {
    if (!this.hostReady()) return { ok: false, reason: "host_unavailable" };
    const current = this.state.getChat(chat.platform, chat.chat_id) || chat;
    if (current.session_pinned) return { ok: false, reason: "session_pinned" };
    const key = chatKey(current.platform, current.chat_id);
    if (!current.watching || current.blocked) return { ok: false, reason: "not_watching" };
    if (!current.dsh_session) return { ok: false, reason: "no_session" };
    // 首轮完整载荷还没被消费过：让真实唤醒先把 skill 入口送进去，别让保温轮当首轮。
    if (current.prompt_session !== current.dsh_session) return { ok: false, reason: "no_prompt_session" };
    if (this.active.has(key) || this.starting.has(key)) return { ok: false, reason: "running" };
    const token = { cancelled: false };
    this.warming.set(key, token);
    const run = (async () => {
      try {
        const existing = await this.resolveExisting(current);
        if (token.cancelled || this.active.has(key)) return { ok: false, reason: "cancelled" };
        if (!existing) return { ok: false, reason: "no_session" };
        const { agent, sessionId: sid, cwd } = existing;
        // 会话里可能有插件之外的轮次在跑（人在 DSH 面板里直接发消息 / goal 驱动）。
        // 保温是后台维护，不该为它打断人的活，也不该把心跳排到别人后面等一轮。
        if (agent.status === "running") return { ok: false, reason: "running" };
        this.applySessionPermission(agent);
        // 心跳的记忆文件与真实轮一致：群两层，单聊只有对方的人物档案。
        const selfId = this.selfIdFor(current.platform);
        const memory = this.profiles.memoryFor(current.platform, current, selfId);
        const legacyPath = memory.single
          ? this.profiles.legacyBookFor(current.platform, current, selfId) : "";
        const legacyHistory = legacyPath ? this.profiles.historyPathFor(legacyPath) : "";
        // 心跳只整理「最近 10 条里不同发言人」的人物档案（≤3），没发言人就不给档案块；
        // 单聊只有一份档案，不走这个块。
        const people = memory.single ? [] : this.peopleFor(current.platform, current, current.recent, {
          cap: 3, p2pFallback: false,
        });
        const seenWarm = this.peopleSeenFor(current.platform, current.chat_id, sid);
        for (const p of people) seenWarm.add(p.id);
        const lastReal = Math.max(Number(current.last_turn?.at) || 0,
          Number(current.session_bound_at) || 0);
        const idleMin = lastReal ? Math.round((nowSec() - lastReal) / 60) : 0;
        const closeAfterDays = Math.max(0,
          Number(this.state.data.config?.duty?.close_after_days) || 0);
        const memorySync = prepareMemoryInjection({
          state: this.state, profiles: this.profiles, chat: current, agent,
          selfId, messages: current.recent, cap: 5,
        });
        const memoryFlags = this.promptMemoryFlags(memory, current, memorySync.presentKeys, people);
        const prompt = buildWarmPrompt(current.platform, current.name, current.chat_id, {
          bookPath: memory.path, single: memory.single, legacyPath, legacyHistory, people, idleMin,
          closeAfterDays, ...memoryFlags,
        });
        const message = await makeUserMessage(prompt);
        // 构造载荷期间可能已有真实消息进来：再确认一次，别把心跳插到真实回复后面。
        if (token.cancelled || this.active.has(key)) return { ok: false, reason: "cancelled" };
        const turnId = crypto.randomUUID();
        const handle = {
          turnId, platform: current.platform, chatId: current.chat_id,
          cancelled: false, state: "warm", since: nowSec(), startedAt: nowSec(),
          lastOk: null, lastReason: "", lastAt: 0, promptId: message.id, agent, done: null,
          warm: true,
        };
        this.active.set(key, handle);
        this.logTurn("warm", current, { turn_id: turnId, state: "warm" });
        handle.done = this.runTurn(handle, {
          chat: current, agent, sid, cwd, message, warm: true,
        });
        this.state.save();
        return { ok: true, started: true, turn_id: turnId, state: "warm" };
      } catch (e) {
        const reason = typeof e === "string" ? e : (e?.message || e?.name || "warm_failed");
        this.logger.warn?.(`[im-standin] warm ${key}: ${reason}`);
        return { ok: false, reason };
      } finally {
        if (this.warming.get(key) === token) this.warming.delete(key);
      }
    })();
    this.starting.set(key, run);
    try {
      return await run;
    } finally {
      if (this.starting.get(key) === run) this.starting.delete(key);
    }
  }

  runTurn(handle, { chat, agent, sid, cwd, message, warm = false, desk = false, progress = false, ack = [], onSent = null }) {
    return new Promise((resolve) => {
      const key = chatKey(chat.platform, chat.chat_id);
      // 停滞超时（默认 600s）+ 单轮总上限兜底（默认 3600s，0 = 不限），见 spec 0034。
      const cfgDsh = this.state.data.config?.dsh || {};
      const timeoutSec = Math.max(120, Number(cfgDsh.timeout) || 600);
      const capSec = Math.max(0, Number(cfgDsh.turn_cap_sec ?? 3600) || 0);
      const startedAt = Date.now();
      let promptSeen = false;
      const warmTexts = [];
      let lastTurnStart = null;
      let turnStarted = false;
      let turnNumber = null;
      let progressArmed = false;
      let progressStarted = false;
      let settled = false;
      let watchdog = null;
      let stop = () => {};
      // 插话停在 inbox：等 DSH 起续轮后再收口（spec 0081）。
      let waitingSteer = false;

      const settle = (result) => {
        if (settled) return;
        settled = true;
        if (watchdog) watchdog.stop();
        try { stop(); } catch { /* listener already gone */ }
        resolve(result);
      };

      const finish = (result) => {
        this._clearSteerTimer(handle);
        // 排队载荷被撤回重发（spec 0081）：不记轮次成败，只停监听。
        if (result?.superseded) {
          if (this.active.get(key)?.turnId === handle.turnId) this.active.delete(key);
          this.logTurn("turn_end", chat, {
            turn_id: handle.turnId, ok: false, reason: "superseded",
            ms: Date.now() - startedAt,
          });
          settle({ ok: false, reason: "superseded" });
          return;
        }
        if (!warm && !desk && progress) {
          // 有在飞子 agent（spec 0081）时先不收口：等最后一个子任务结束再收。
          this.progressCards.finish(chat.platform, chat.chat_id, handle.turnId, result, {
            pending: this.pendingSubtasks(chat),
          });
          if (!progressStarted) {
            this.progressCards.abortHandoff(chat.platform, chat.chat_id, result);
          }
        }
        if (handle.cancelled && !handle.timedOut) {
          const wasActive = this.active.get(key)?.turnId === handle.turnId;
          if (wasActive) {
            this.active.delete(key);
            if (!warm && !desk) {
              chat.wake.active = false;
              chat.wake.failed = false;
              chat.wake.turn_id = "";
              this.state.save();
            }
          }
          this.logTurn(warm ? "warm_end" : "turn_end", chat, {
            turn_id: handle.turnId, ok: false, reason: "cancelled",
            ms: Date.now() - startedAt,
          });
          settle({ ok: false, reason: "cancelled" });
          return;
        }
        if (this.active.get(key)?.turnId !== handle.turnId) {
          settle(result);
          return;
        }
        this.active.delete(key);
        if (desk) {
          const ds = this.state.data.desk || (this.state.data.desk = {});
          ds.session_turns = Math.max(0, Number(ds.session_turns) || 0) + 1;
          ds.last_turn = {
            ok: !!result.ok,
            reason: result.ok ? "" : (result.reason || "turn_failed"),
            at: nowSec(),
          };
          ds.last_error = result.ok ? "" : (result.reason || "turn_failed");
          this.state.save();
          this.logTurn("desk_end", chat, {
            turn_id: handle.turnId, ok: !!result.ok,
            reason: result.ok ? "" : (result.reason || "turn_failed"),
            ms: Date.now() - startedAt,
          });
          settle(result);
          return;
        }
        if (warm) {
          // 保温轮不是真实工作：只记自己的结果，不碰 session_turns / last_turn / wake，
          // 否则闲置时钟会被每小时一次心跳推后，3 小时重开永远不触发。
          chat.last_warm_at = nowSec();
          chat.last_warm_ok = !!result.ok;
          handle.lastOk = !!result.ok;
          handle.lastReason = result.ok ? "" : (result.reason || "turn_failed");
          handle.lastAt = nowSec();
          if (result.ok && chat.watching && !chat.blocked &&
              this.state.pendingCount(chat) === 0) {
            const days = Math.max(0, Number(this.state.data.config?.duty?.close_after_days) || 0);
            const reason = days > 0 ? duty.parseClosingMarker(warmTexts.join("\n")) : "";
            if (reason && duty.markClosing(chat, { reason, now: nowSec(), days })) {
              this.logger.info?.(`[im-standin] task-done closing marked: ${key}`);
            }
          }
          this.state.save();
          if (!result.ok) {
            this.logger.warn?.(`[im-standin] warm turn ${key}: ${handle.lastReason}`);
          }
          this.logTurn("warm_end", chat, {
            turn_id: handle.turnId, ok: !!result.ok, reason: handle.lastReason,
            ms: Date.now() - startedAt,
          });
          settle(result);
          return;
        }
        if (result.ok) {
          // turn 成功说明 prompt 已被消费；事件漏掉时也补一次。
          if (chat.prompt_session !== sid) {
            chat.prompt_session = sid;
          }
          this.state.bumpTurn(chat, true);
          handle.lastOk = true;
          handle.lastReason = "";
          handle.lastAt = nowSec();
          // 跑完立刻补拉一次：把 agent 自己发出的消息收回来，pending 才能闭合。
          setTimeout(() => {
            const poll = this.poller?.pollChat;
            if (typeof poll !== "function") return;
            Promise.resolve(poll.call(this.poller, chat.platform, chat.chat_id, { force: true }))
              .catch((e) => this.logger.warn?.(`[im-standin] post-turn poll: ${e?.message || e}`));
          }, 1500).unref?.();
        } else {
          const reason = result.reason || "turn_failed";
          this.state.bumpTurn(chat, false, reason);
          handle.lastOk = false;
          handle.lastReason = reason;
          handle.lastAt = nowSec();
          this.logger.warn?.(`[im-standin] turn ${key}: ${reason}`);
        }
        this.logTurn("turn_end", chat, {
          turn_id: handle.turnId, ok: !!result.ok,
          reason: result.ok ? "" : (result.reason || "turn_failed"),
          ms: Date.now() - startedAt,
        });
        settle(result);
      };

      const cancel = () => {
        if (settled) return;
        handle.cancelled = true;
        this.cancelHandle(handle);
        finish({ ok: false, reason: "cancelled" });
      };
      handle.cancel = cancel;
      // 载荷还没进上下文就被撤回重发：只停监听，不动 agent（spec 0081）。
      handle.abandon = (reason = "superseded") => {
        if (settled) return;
        finish({ ok: false, reason, superseded: true });
      };

      const armProgress = () => {
        if (warm || desk || !progress || progressArmed || !promptSeen || !turnStarted) return;
        progressArmed = true;
        this.progressCards.arm(chat.platform, chat.chat_id, handle.turnId, turnNumber);
      };

      const collect = (event) => {
        const type = event?.type;
        armProgress();
        if (!warm && !desk && progress && progressArmed) {
          this.progressCards.note(chat.platform, chat.chat_id, event, handle.turnId);
        }
        if (type === "assistant/message" && warm) {
          const text = assistantText(event.data);
          if (text.trim()) {
            warmTexts.push(text);
            if (warmTexts.length > 6) warmTexts.shift();
          }
        }
        if (type === "user/message") {
          if (event?.data?.id && event.data.id === handle.promptId) {
            promptSeen = true;
            handle.promptSeen = true;
            // 这一轮的载荷已经进 agent 的上下文：之后只追加新消息。
            if (!desk && chat.prompt_session !== sid) {
              chat.prompt_session = sid;
              this.state.save();
            }
            // DSH 在轮次边界先发 turn/start，再提交 user/message。
            // 监听挂晚的两种情况：
            // · DSH 没发 turn/start（手动 steer 进已在跑的轮）→ 认作当前唯一在跑的轮；
            // · turn/start 比 user/message 晚到 → 下面 turn/start 分支补上。
            if (!turnStarted) {
              if (lastTurnStart != null) {
                turnStarted = true;
                turnNumber = lastTurnStart;
              } else if (!warm || desk) {
                turnStarted = true;
                turnNumber = null; // 轮号未知，turn/end 不再比对
                handle.adopted = true;
              }
            }
            armProgress();
            this.logTurn("prompt_seen", chat, {
              turn_id: handle.turnId, wait_ms: Date.now() - startedAt,
              adopted: !!handle.adopted,
            });
          }
          // 插话进了上下文：撤销 3 分钟兜底（spec 0081）。
          if (event?.data?.id && (handle.steers || []).includes(String(event.data.id))) {
            this._consumeSteer(handle);
          }
          return;
        }
        if (type === "turn/start") {
          lastTurnStart = event.data?.turn ?? null;
          if (waitingSteer) {
            // 插话停在 inbox：DSH 在本轮结束后自动起续轮，换到续轮再收口（spec 0081）。
            waitingSteer = false;
            turnNumber = lastTurnStart;
            this._consumeSteer(handle);
            if (watchdog) watchdog.touch();
            return;
          }
          if (promptSeen && !turnStarted) {
            turnStarted = true;
            turnNumber = lastTurnStart;
          }
          armProgress();
          return;
        }
        if (type === "turn/end") {
          if (!turnStarted) return;
          if (turnNumber !== null && event.data?.turn !== turnNumber) return;
          const reason = event.data?.reason || { kind: "completed" };
          const kind = reason.kind || "completed";
          // 插话还停在 inbox：DSH 会为它起续轮，别在这里把本轮判完（spec 0081）。
          if (kind === "completed" && this.hasParkedSteer(agent, handle) &&
              (handle.steerDeferrals || 0) < 3) {
            handle.steerDeferrals = (handle.steerDeferrals || 0) + 1;
            waitingSteer = true;
            this.logTurn("steer_wait", chat, { turn_id: handle.turnId, count: handle.steerDeferrals });
            if (watchdog) watchdog.touch();
            return;
          }
          if (kind === "completed") {
            finish({ ok: true, reason: "", session_id: sid, cwd, ms: Date.now() - startedAt });
          } else if (kind === "error") {
            const error = reason.error?.message || reason.error?.code || "error";
            finish({ ok: false, reason: `error: ${error}`, session_id: sid, cwd, ms: Date.now() - startedAt });
          } else {
            finish({ ok: false, reason: kind, session_id: sid, cwd, ms: Date.now() - startedAt });
          }
        }
      };

      try {
        stop = this.ctx.on("session/event", (session, event) => {
          if (agent.session && session !== agent.session && session?.id !== agent.session?.id) return;
          // 只有本轮载荷已进会话，这个会话的事件才算本轮活着（spec 0038）。
          // 载荷还排在 next-turn 时，别人的轮次事件不能给这轮续命，否则永远不超时。
          if (watchdog && promptSeen) watchdog.touch();
          collect(event);
        });
      } catch (e) {
        finish({ ok: false, reason: `listener_failed: ${e?.message || e}` });
        return;
      }

      if (handle.cancelled) {
        finish({ ok: false, reason: "cancelled" });
        return;
      }
      // 先挂等待期再 followup：DSH 可能同步回放 turn/start，不能等 followup 返回才建 tracker。
      if (!warm && !desk && progress) {
        progressStarted = !!this.progressCards.begin({ chat, turnId: handle.turnId });
      }
      try {
        agent.followup(message);
      } catch (e) {
        finish({ ok: false, reason: `followup_failed: ${e?.message || e}` });
        return;
      }
      this.logTurn(warm ? "warm_sent" : "followup", chat, { turn_id: handle.turnId });
      // 载荷确实送进会话后才记账（口径按 DSH 会话记住，spec 0045）；记账失败不拖垮本轮。
      if (onSent) {
        try { onSent(); } catch { /* 记账失败下一轮再补声明一次 */ }
      }
      // 会话已启动、载荷已送出：现在才点回执；失败不影响本轮。
      if (!desk) this.sendAck(chat, ack);
      watchdog = turnWatchdog({
        stallSec: timeoutSec,
        capSec,
        onTimeout: (reason) => {
          if (settled) return;
          handle.cancelled = true;
          handle.timedOut = true;
          this.cancelHandle(handle);
          finish({ ok: false, reason, session_id: sid, cwd, ms: Date.now() - startedAt });
        },
      });
      watchdog.start();

      (async () => {
        try {
          const flushed = await this.sessions.flush(agent.session);
          if (flushed === false) {
            finish({ ok: false, reason: "flush_failed" });
          }
        } catch (e) {
          finish({ ok: false, reason: `flush_failed: ${e?.message || e}` });
        }
      })();
    });
  }

  cancelHandle(handle) {
    if (!handle) return;
    // 还停在 inbox 的插话一并撤回，别让它们在旧轮取消后又被续轮消费（spec 0081）。
    for (const id of [...(handle.steers || [])]) {
      try { handle.agent?.inbox?.remove?.(id); } catch { /* already consumed */ }
    }
    handle.steers = [];
    handle.steerMsgs = [];
    this._clearSteerTimer(handle);
    if (handle.promptId && handle.agent?.inbox?.remove) {
      try { handle.agent.inbox.remove(handle.promptId); } catch { /* already consumed */ }
    }
    try {
      handle.agent?.cancel?.({ kind: "user" }, { keepInbox: true });
    } catch { /* best effort */ }
  }

  cancel(platform, chatId, reason = "cancelled") {
    const key = chatKey(platform, chatId);
    const handle = this.active.get(key);
    if (!handle) return false;
    handle.cancelled = true;
    this.cancelHandle(handle);
    if (handle.cancel) handle.cancel();
    else {
      this.active.delete(key);
      const chat = this.state.getChat(platform, chatId);
      if (chat) {
        chat.wake.active = false;
        chat.wake.failed = false;
        chat.wake.turn_id = "";
        this.state.save();
      }
    }
    const chat = this.state.getChat(platform, chatId) || { platform, chat_id: chatId };
    this.logTurn("cancel", chat, { turn_id: handle.turnId, owner: "plugin", reason });
    this.logger.info?.(`[im-standin] cancel ${key}: ${reason}`);
    return true;
  }

  stopAll() {
    this.progressCards?.stopAll();
    for (const handle of this.active.values()) {
      handle.cancelled = true;
      this.cancelHandle(handle);
      if (handle.cancel) handle.cancel();
    }
    this.active.clear();
    this.state.save();
  }
}
