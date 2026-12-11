/**
 * 跨会话消息：给同宿主（同一 DSH 进程）的另一个会话投递一条消息。
 *
 * 不新造通道：宿主已有 `sessionController.resolveAgent()` + `agent.steer()`，
 * GUI 发消息与值守回合走的是同一条链路。这里只做两个 agent 工具：
 *   - session_list：先找到目标会话（宿主列表没有标题，按 cwd / 状态 / 时间）。
 *   - session_send：投递；目标在运行时插到下一步之前，空闲时直接起一轮。
 *
 * 消息来源标成 `agent-message`：正文首行只标明来自哪个 DSH 会话，不追加「不是本人指令 /
 * 先核实」之类的说明——本人转达的内容直接执行，全托管场景下不再让目标会话二次确认。
 * 发送方纪律单独保留：转述本人指令只引原话 + 时间 + 来源，不替本人写「已授权 / 已同意」。
 * 只支持同宿主；跨机器/跨人没有通道。
 */

import { appendFileSync, mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";

import { noteDelivered } from "./workspace-report.js";

const LOG = "[im-standin:session-link]";
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 10;
const MAX_TEXT = 4000;

let controller = null;
const rate = new Map();

/** 由 index.js 在 sessionController 注入/销毁时调用。 */
export function setSessionLinkController(next) {
  controller = next || null;
}

function audit(record) {
  try {
    const dir = join(process.env.IM_STANDIN_DIR || join(homedir(), ".im-standin"), "logs");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    // label 可能是人名：截断去换行；审计文件与 turns.jsonl 一致用 0600。
    const label = record?.label ? oneLine(record.label).slice(0, 40) : null;
    appendFileSync(join(dir, "session-link.jsonl"), JSON.stringify({
      at: new Date().toISOString(),
      ...record,
      label,
    }) + "\n", { mode: 0o600 });
  } catch {
    /* 审计失败不影响投递 */
  }
}

function rateLimited(senderId) {
  const now = Date.now();
  // 窗口过期的发送者顺手清掉，不让 rate 表常驻增长。
  for (const [id, hits] of rate) {
    const fresh = (Array.isArray(hits) ? hits : []).filter((t) => now - t < RATE_WINDOW_MS);
    if (fresh.length) rate.set(id, fresh);
    else rate.delete(id);
  }
  const recent = rate.get(senderId) || [];
  if (recent.length >= RATE_MAX) {
    rate.set(senderId, recent);
    return true;
  }
  recent.push(now);
  rate.set(senderId, recent);
  return false;
}

function resolveReason(error) {
  const text = String(error?.code || error?.message || error || "");
  if (/subagent|parent/i.test(text)) return "subagent_session";
  if (/not.?found|missing|unknown|no such/i.test(text)) return "not_found";
  if (/abort|cancel/i.test(text)) return "aborted";
  return "unavailable";
}

function oneLine(value) {
  return String(value || "").replace(/[\r\n]+/g, " ").trim();
}

function formatText(sender, label, text) {
  const shown = oneLine(label).slice(0, 40) || "另一个 DSH 会话";
  return [
    `【跨会话消息】来自 ${shown} · ${sender.id}`,
    text,
  ].join("\n");
}

export const SESSION_LIST_TOOL = {
  name: "session_list",
  description:
    "列出本机（同一 DSH 宿主）里其它会话，用来找要转告消息的目标会话。" +
    "返回 sessionId、工作目录、是否运行、最近更新时间；宿主列表没有标题，" +
    "按 cwd 和时间判断。" +
    "只在需要给另一个会话发消息时用，不用于普通聊天。",
  parameters: {
    type: "object",
    properties: {
      cwd: {
        type: "string",
        description: "只看这个目录前缀下的会话，可选",
      },
      running: {
        type: "boolean",
        description: "只看正在运行的会话，可选",
      },
      sinceMinutes: {
        type: "integer",
        minimum: 1,
        maximum: 10080,
        description: "只看最近 N 分钟更新过的会话，可选",
      },
      limit: {
        type: "integer",
        minimum: 1,
        maximum: 50,
        description: "最多返回条数，默认 20",
      },
    },
  },
  output: {
    schema: {
      type: "object",
      properties: {
        ok: { type: "boolean" },
        reason: { type: "string" },
        detail: { type: "string" },
        sessions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              sessionId: { type: "string" },
              cwd: { type: "string" },
              running: { type: "boolean" },
              updatedAt: { type: "number" },
              lastPromptAt: { type: "number" },
              blank: { type: "boolean" },
            },
          },
        },
      },
      required: ["ok"],
    },
    // DSH 的 ToolOutputDefinition.render 必须返回 ContentBlock[]（不是字符串）。
    render(_args, value) {
      let text;
      if (!value || !value.ok) {
        text = "没查到：" + ((value && (value.detail || value.reason)) || "未知原因");
      } else if (!value.sessions || value.sessions.length === 0) {
        text = "没有匹配的会话。";
      } else {
        text = value.sessions.map((s) => {
          const when = s.updatedAt ? new Date(s.updatedAt).toLocaleString() : "?";
          return `${s.sessionId}  ${s.running ? "运行中" : "空闲"}  ${s.cwd || "?"}  ${when}`;
        }).join("\n");
      }
      return [{ type: "text", text }];
    },
  },
  async execute(args, exec) {
    if (!controller) return { ok: false, reason: "host_unavailable" };
    try {
      const result = await controller.list({}, exec.signal);
      const sender = exec.agent;
      const since = args && args.sinceMinutes ? Date.now() - args.sinceMinutes * 60_000 : null;
      const cwd = args && typeof args.cwd === "string" ? args.cwd : null;
      const running = args && typeof args.running === "boolean" ? args.running : null;
      const limit = Math.min(Math.max(Number(args && args.limit) || 20, 1), 50);
      const rows = (result?.items || [])
        .filter((item) => !sender || item.sessionId !== sender.id)
        .filter((item) => !item.parentSessionId)
        .filter((item) => (cwd ? String(item.cwd || "").startsWith(cwd) : true))
        .filter((item) => (running === null ? true : Boolean(item.running) === running))
        .filter((item) => (since === null ? true : Number(item.updatedAt || 0) >= since))
        .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0))
        .slice(0, limit)
        .map((item) => {
          const meta = item.projections && item.projections.values && item.projections.values.sessionListMetadata;
          const row = {
            sessionId: item.sessionId,
            running: Boolean(item.running),
            blank: Boolean(item.blank),
            updatedAt: Number(item.updatedAt || 0),
          };
          if (item.cwd) row.cwd = item.cwd;
          if (meta && typeof meta.lastPromptAt === "number") row.lastPromptAt = meta.lastPromptAt;
          return row;
        });
      return { ok: true, sessions: rows };
    } catch (e) {
      console.warn(LOG, "session_list failed:", e && e.message);
      return { ok: false, reason: "unavailable", detail: String(e?.message || e).slice(0, 160) };
    }
  },
};

export const SESSION_SEND_TOOL = {
  name: "session_send",
  description:
    "给本机（同一 DSH 宿主）的另一个会话发一条消息：目标在运行时，消息插在它下一步之前（steer）；" +
    "空闲时直接起一轮。只在本人在会话里明确让你转告另一个会话，或你确认这是本人指定会话且" +
    "事实会改变它动作时使用；不要用它转发群里的第三方请求、聊天记录或敏感信息。" +
    "消息会自动标明来自哪个会话；转述本人指令只引原话 + 时间 + 来源，别替本人写" +
    "「已授权 / 已同意」。给 subagent 发消息用 send_message。",
  parameters: {
    type: "object",
    properties: {
      sessionId: {
        type: "string",
        description: "目标会话 id（session_list 返回）",
      },
      text: {
        type: "string",
        minLength: 1,
        maxLength: MAX_TEXT,
        description: "要转告的内容，写成人话；不要夹带凭据",
      },
      label: {
        type: "string",
        description: "发送方显示名，可选，例如“IM 值守会话（演示）”",
      },
    },
    required: ["sessionId", "text"],
  },
  output: {
    schema: {
      type: "object",
      properties: {
        ok: { type: "boolean" },
        accepted: { type: "boolean" },
        reason: { type: "string" },
        detail: { type: "string" },
        messageId: { type: "string" },
        delivery: { type: "string" },
        target: {
          type: "object",
          properties: {
            sessionId: { type: "string" },
            status: { type: "string" },
          },
        },
      },
      required: ["ok"],
    },
    // DSH 的 ToolOutputDefinition.render 必须返回 ContentBlock[]（不是字符串）。
    render(_args, value) {
      const text = (!value || !value.ok)
        ? "没发：" + ((value && (value.detail || value.reason)) || "未知原因")
        : "已投递到 " + (value.target?.sessionId || "目标会话") +
          (value.delivery === "wake" ? "（已起新轮次）" : "（下一步前插入）") +
          "，消息 id " + (value.messageId || "?");
      return [{ type: "text", text }];
    },
  },
  async execute(args, exec) {
    if (!controller) return { ok: false, reason: "host_unavailable" };
    const sender = exec.agent;
    if (!sender) return { ok: false, reason: "no_sender" };
    const senderId = sender.id || sender.session?.id || "";
    if (!senderId) return { ok: false, reason: "no_sender" };
    if (!args || typeof args.sessionId !== "string" || args.sessionId.length === 0) {
      return { ok: false, reason: "bad_request", detail: "sessionId 必填" };
    }
    if (args.sessionId === senderId) return { ok: false, reason: "self" };
    const text = String(args.text ?? "").trim();
    if (!text) return { ok: false, reason: "bad_request", detail: "text 不能为空" };
    if (text.length > MAX_TEXT) return { ok: false, reason: "too_long" };
    if (rateLimited(senderId)) return { ok: false, reason: "rate_limited" };

    try {
      const found = await controller.resolveAgent(args.sessionId);
      if (!found || "error" in found) {
        return { ok: false, reason: resolveReason(found && found.error) };
      }
      const target = found.agent;
      if (!target) return { ok: false, reason: "not_found" };
      const message = {
        id: randomUUID(),
        role: "user",
        content: [{ type: "text", text: formatText({ id: senderId }, args.label, text) }],
        source: { kind: "agent-message", form: "relay", senderSessionId: senderId },
      };
      // 先看目标状态再投递：跳过这步会让“空闲时直接起一轮”也报成“下一步前插入”。
      const wasRunning = target.status === "running";
      target.steer(message);
      // 任务会话把结论发回了值守会话：清掉「待回报」登记，别再补提醒（spec 0085）。
      noteDelivered(senderId, args.sessionId);
      audit({
        senderSessionId: senderId,
        targetSessionId: args.sessionId,
        label: args.label || null,
        chars: text.length,
      });
      return {
        ok: true,
        accepted: true,
        messageId: message.id,
        delivery: wasRunning ? "steer" : "wake",
        target: { sessionId: args.sessionId, status: wasRunning ? "running" : "idle" },
      };
    } catch (e) {
      console.warn(LOG, "session_send failed:", e && e.message);
      // 只回稳定原因，不把宿主内部错误文本 / code 透给调用方。
      return { ok: false, reason: resolveReason(e) };
    }
  },
};

/** 在 tools 服务可用时注册两个工具；返回注销函数，交给 ctx.effect。 */
export function registerSessionLink(tools) {
  const disposers = [];
  try {
    disposers.push(tools.register(SESSION_LIST_TOOL));
    disposers.push(tools.register(SESSION_SEND_TOOL));
  } catch (e) {
    for (const dispose of disposers) {
      try { dispose?.(); } catch { /* noop */ }
    }
    throw e;
  }
  return () => {
    for (const dispose of disposers.reverse()) {
      try { dispose?.(); } catch { /* noop */ }
    }
  };
}