/**
 * workspace-report.js — 跨工作区任务会话的回报兜底（spec 0085）。
 *
 * 0083 的任务会话靠简报里一句「完成后用 session_send 回报」来收口，这是提示词
 * 驱动的：任务会话忘了发、被中断、崩了，值守会话什么也收不到。这里补一层确定性
 * 兜底——建会话时登记「待回报」，任务会话一轮结束（`session/event` 的
 * `turn/end`）或建会话超过 2 小时仍没回报时，给值守会话发一条自动提醒。
 *
 * 边界（AGENTS.md 铁律 8）：插件只做确定性搬运——不判断任务做得好不好、不转述
 * 任务内容、不重试补发；提醒里只有会话 id、工作区路径与触发原因。登记只在本进程
 * 内存里（0083 的非目标是不写 state.json），插件重启即丢，这是兜底不是账本。
 */
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const LOG = "[im-standin:workspace-report]";
const TTL_MS = 24 * 60 * 60_000;
const TIMEOUT_MS = 2 * 60 * 60_000;
const SWEEP_MS = 10 * 60_000;

/** taskSessionId / agentId → rec（两条 id 可能不同，指同一条登记）。 */
const pending = new Map();

function short(value) {
  return String(value?.message || value?.name || value || "").slice(0, 160);
}

function oneLine(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function audit(record) {
  try {
    const dir = join(process.env.IM_STANDIN_DIR || join(homedir(), ".im-standin"), "logs");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    appendFileSync(join(dir, "workspace.jsonl"),
      JSON.stringify({ at: new Date().toISOString(), ...record }) + "\n", { mode: 0o600 });
  } catch {
    /* 审计失败不影响提醒 */
  }
}

function drop(rec) {
  for (const [key, value] of pending) {
    if (value === rec) pending.delete(key);
  }
}

function keysOf(rec) {
  return [rec.taskSessionId, rec.agentId].filter(Boolean);
}

function findPending(sid) {
  if (!sid) return null;
  return pending.get(String(sid)) || null;
}

/** 登记「这条任务会话还没回报」。steer 成功后调用。 */
export function watchTask({ taskSessionId, agentId, dutySessionId, workspace } = {}) {
  if (!taskSessionId || !dutySessionId) return;
  const now = Date.now();
  for (const rec of new Set(pending.values())) {
    if (now - rec.createdAt > TTL_MS) drop(rec);
  }
  const rec = {
    taskSessionId: String(taskSessionId),
    agentId: String(agentId || taskSessionId),
    dutySessionId: String(dutySessionId),
    workspace: {
      id: String(workspace?.id || ""),
      title: oneLine(workspace?.title),
      path: String(workspace?.path || ""),
    },
    createdAt: now,
    noticedAt: 0,
  };
  for (const key of new Set(keysOf(rec))) pending.set(key, rec);
}

/**
 * 任务会话把消息发回了值守会话：认定已回报，删登记。
 * 只认「发送方是任务会话、目标正是它的值守会话」这一对；其余投递不算。
 */
export function noteDelivered(senderId, targetId) {
  const rec = findPending(senderId);
  if (!rec) return false;
  if (String(targetId || "") !== rec.dutySessionId) return false;
  drop(rec);
  return true;
}

function noticeText(rec, trigger, turnKind) {
  const sid = rec.taskSessionId;
  const where = [rec.workspace.title, rec.workspace.path].filter(Boolean).join(" · ");
  const situation = trigger === "timeout"
    ? "建会话 2 小时了，仍没有收到 session_send 回报。"
    : `这一轮已结束（${turnKind || "completed"}），但没有收到 session_send 回报。`;
  return [
    `【跨工作区任务未回报】任务会话 ${sid}${where ? `（${where}）` : ""}${situation}`,
    `需要结论就用 session_send 问它；找不到它会话时用 session_list cwd=${rec.workspace.path || ""} 重新定位。`,
    "（插件自动提醒，不是任务会话发来的。）",
  ].join("\n");
}

/** 给值守会话发提醒：与 session_send 同一条链路（运行中插到下一步前，空闲起一轮）。 */
async function notify(provider, rec, trigger, turnKind) {
  let app = null;
  try {
    app = provider ? await provider() : null;
  } catch (e) {
    return { ok: false, reason: "host_unavailable", detail: short(e) };
  }
  const sc = app?.turns?.sessionController;
  if (!sc || typeof sc.resolveAgent !== "function") {
    return { ok: false, reason: "host_unavailable" };
  }
  let found = null;
  try {
    found = await sc.resolveAgent(rec.dutySessionId);
  } catch (e) {
    return { ok: false, reason: "resolve_failed", detail: short(e) };
  }
  if (!found || "error" in found || !found.agent) return { ok: false, reason: "not_found" };
  const target = found.agent;
  const message = {
    id: randomUUID(),
    role: "user",
    content: [{ type: "text", text: noticeText(rec, trigger, turnKind) }],
    // 来源标任务会话：值守会话据此知道提醒说的是谁；正文里再写明是插件自动提醒。
    source: { kind: "agent-message", form: "relay", senderSessionId: rec.taskSessionId },
  };
  const wasRunning = target.status === "running";
  try {
    target.steer(message);
  } catch (e) {
    return { ok: false, reason: "deliver_failed", detail: short(e) };
  }
  return { ok: true, delivery: wasRunning ? "steer" : "wake" };
}

async function remind(provider, rec, trigger, turnKind) {
  const res = await notify(provider, rec, trigger, turnKind);
  audit({
    event: "report_missing",
    duty_session_id: rec.dutySessionId,
    target_session_id: rec.taskSessionId,
    workspace_id: rec.workspace.id,
    workspace_path: rec.workspace.path,
    trigger,
    turn_kind: turnKind || "",
    ok: !!res.ok,
    reason: res.ok ? "" : String(res.reason || ""),
  });
  if (!res.ok) {
    // 值守会话没了 / 投递失败：删登记，不重试（人没了就别再喊）。
    drop(rec);
    console.warn(LOG, "notice not delivered:", res.reason, res.detail || "");
  }
  return res;
}

function onTurnEnd(provider, session, event) {
  if (event?.type !== "turn/end") return;
  const rec = findPending(session?.id);
  if (!rec || rec.noticedAt) return;
  rec.noticedAt = Date.now();
  const kind = event?.data?.reason?.kind || "completed";
  void remind(provider, rec, "turn_end", kind);
}

/** 每 10 分钟扫一次：超时没回报、TTL 过期。测试可直接调。 */
export function sweepPending(provider, now = Date.now()) {
  for (const rec of new Set(pending.values())) {
    if (now - rec.createdAt > TTL_MS) {
      drop(rec);
      continue;
    }
    if (rec.noticedAt || now - rec.createdAt < TIMEOUT_MS) continue;
    rec.noticedAt = now;
    void remind(provider, rec, "timeout", "");
  }
}

/**
 * 订阅任务会话的轮次事件。返回注销函数（插件卸载时清订阅、清登记）。
 * 没有 `ctx.on` 时静默降级：工具照常可用，只是没有兜底提醒。
 */
export function watchTaskReports(ctx, provider) {
  let off = null;
  try {
    off = ctx?.on ? ctx.on("session/event", (session, event) => {
      try {
        onTurnEnd(provider, session, event);
      } catch (e) {
        console.warn(LOG, "turn/end handler failed:", e && e.message);
      }
    }) : null;
  } catch (e) {
    console.warn(LOG, "session/event unavailable:", e && e.message);
    off = null;
  }
  const timer = setInterval(() => {
    try {
      sweepPending(provider);
    } catch (e) {
      console.warn(LOG, "sweep failed:", e && e.message);
    }
  }, SWEEP_MS);
  if (timer.unref) timer.unref();
  return () => {
    try { off?.(); } catch { /* noop */ }
    off = null;
    clearInterval(timer);
    pending.clear();
  };
}

/** 测试用：清空内存登记。 */
export function _reset() {
  pending.clear();
}

/** 测试用：当前登记的条数（按登记去重）。 */
export function pendingCount() {
  return new Set(pending.values()).size;
}
