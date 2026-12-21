// 工具可见性：开关 dsh.tools_non_duty 关闭时，只让值守会话的 agent 看到插件工具。
//
// 注册仍是全局的；这里在 agent 创建后按会话身份决定是否对其 scope 加 restrict。
// 非值守会话（普通会话、子 agent、workspace_open 派出的任务会话、桌面判断会话）受限；
// 值守会话（chats[] 里 watching && !blocked 且绑定 dsh_session）不受限。
// session_send 不在限制名单里：任务会话要靠它回报发起会话，任何 agent 都保留。
// 限制按工具名逐个 deny：某个名字不在这台 agent 的工具集里时只跳过它。

export const PLUGIN_TOOL_NAMES = Object.freeze([
  "im_watch",
  "session_list",
  "session_send",
  "workspace_list",
  "workspace_open",
  "im_memory",
]);

// 关掉开关后仍然保留的工具：跨区任务会话要用它把结论回报给发起会话。
export const ALWAYS_AVAILABLE_TOOL_NAMES = Object.freeze(["session_send"]);
export const GATED_TOOL_NAMES = Object.freeze(
  PLUGIN_TOOL_NAMES.filter((name) => !ALWAYS_AVAILABLE_TOOL_NAMES.includes(name)),
);

function noop() {}

export function createToolAccess({
  ctx,
  toolNames = GATED_TOOL_NAMES,
  getState = () => null,
  logger = console,
} = {}) {
  const restrictions = new Map(); // session_id -> disposer[]
  let disposed = false;

  const agentsOf = () => {
    try {
      return ctx?.get?.("agents", false)?.list?.() || [];
    } catch {
      return [];
    }
  };
  const sessionIdOf = (agent) => String(agent?.session?.id || agent?.id || "");
  // 开 = 所有会话照旧可见；关 = 只有值守会话保留。
  const injectEverywhere = () => {
    const cfg = getState()?.data?.config;
    return !(cfg && cfg.dsh && cfg.dsh.tools_non_duty === false);
  };
  const dutySessions = () => {
    const out = new Set();
    const chats = getState()?.data?.chats;
    if (!chats || typeof chats !== "object") return out;
    for (const chat of Object.values(chats)) {
      if (!chat || !chat.watching || chat.blocked) continue;
      if (chat.dsh_session) out.add(String(chat.dsh_session));
    }
    return out;
  };

  function lift(sid) {
    const offs = restrictions.get(sid);
    if (!offs) return;
    restrictions.delete(sid);
    for (const off of offs.reverse()) {
      try { off?.(); } catch { /* noop */ }
    }
  }

  function restrict(agent) {
    const sid = sessionIdOf(agent);
    if (!sid || restrictions.has(sid) || !agent?.ctx?.tools?.restrict) return;
    const offs = [];
    for (const name of toolNames) {
      try {
        offs.push(agent.ctx.tools.restrict({ deny: [name] }));
      } catch {
        // 该工具本来就不在这个 agent 的工具集里；跳过。
      }
    }
    if (offs.length) restrictions.set(sid, offs);
  }

  function refresh(sid) {
    if (disposed) return;
    sid = String(sid || "");
    if (!sid) return;
    const agent = agentsOf().find((a) => sessionIdOf(a) === sid);
    if (!agent) {
      lift(sid);
      return;
    }
    if (injectEverywhere() || dutySessions().has(sid)) lift(sid);
    else restrict(agent);
  }

  function refreshAll() {
    if (disposed) return;
    const live = new Set(agentsOf().map(sessionIdOf).filter(Boolean));
    for (const sid of [...restrictions.keys()]) if (!live.has(sid)) lift(sid);
    for (const agent of agentsOf()) {
      const sid = sessionIdOf(agent);
      if (!sid) continue;
      if (injectEverywhere() || dutySessions().has(sid)) lift(sid);
      else restrict(agent);
    }
  }

  function restore() {
    for (const sid of [...restrictions.keys()]) lift(sid);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const off of [stopCreated, stopDisposed]) {
      try { off?.(); } catch { /* noop */ }
    }
    restore();
  }

  let stopCreated = noop;
  let stopDisposed = noop;
  try {
    stopCreated = ctx?.on?.("agent/created", ({ agent }) => {
      if (!agent) return;
      const sid = sessionIdOf(agent);
      if (!sid) return;
      if (injectEverywhere() || dutySessions().has(sid)) return;
      restrict(agent);
    }) || noop;
    stopDisposed = ctx?.on?.("agent/disposed", ({ agent }) => {
      const sid = sessionIdOf(agent);
      if (sid) lift(sid);
    }) || noop;
    refreshAll();
  } catch (e) {
    logger?.warn?.(`[im-standin] tool access unavailable: ${e?.message || e}`);
  }

  return { refresh, refreshAll, restore, dispose };
}
