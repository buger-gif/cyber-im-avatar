import assert from "node:assert/strict";
import test from "node:test";

const { GATED_TOOL_NAMES, PLUGIN_TOOL_NAMES, createToolAccess } = await import("../lib/tool-access.js");

function fakeAgent(id, known = PLUGIN_TOOL_NAMES) {
  const active = [];
  const agent = {
    session: { id },
    ctx: {
      tools: {
        restrict(filter) {
          const name = filter.deny?.[0];
          if (!known.includes(name)) throw new Error("unknown tool");
          active.push(name);
          return () => {
            const at = active.indexOf(name);
            if (at >= 0) active.splice(at, 1);
          };
        },
      },
    },
    active,
  };
  return agent;
}

function fakeHost(agents) {
  const listeners = {};
  return {
    agents,
    listeners,
    get(name) {
      if (name === "agents") return { list: () => agents };
      return undefined;
    },
    on(event, fn) {
      listeners[event] = fn;
      return () => { delete listeners[event]; };
    },
    emit(event, payload) { listeners[event]?.(payload); },
  };
}

function makeState({ chats = {}, toolsNonDuty = true } = {}) {
  return {
    data: {
      config: { dsh: { tools_non_duty: toolsNonDuty } },
      chats,
    },
  };
}

test("default on: 非值守会话不限制工具", () => {
  const duty = fakeAgent("sess-user");
  const host = fakeHost([duty]);
  const gate = createToolAccess({ ctx: host, getState: () => makeState() });
  gate.refreshAll();
  host.emit("agent/created", { agent: duty });
  assert.deepEqual(duty.active, []);
  gate.dispose();
});

test("off: 普通会话在创建时被逐个 deny，值守会话不受限", () => {
  const plain = fakeAgent("sess-plain");
  const duty = fakeAgent("sess-duty");
  const host = fakeHost([plain, duty]);
  const state = makeState({
    toolsNonDuty: false,
    chats: { oc_duty: { watching: true, blocked: false, dsh_session: "sess-duty" } },
  });
  const gate = createToolAccess({ ctx: host, getState: () => state });
  gate.refreshAll();
  assert.deepEqual([...plain.active].sort(), [...GATED_TOOL_NAMES].sort());
  assert.deepEqual(duty.active, []);
  gate.dispose();
});

test("off: 会话后绑定到值守时解除限制，解绑后 refresh 再收紧", () => {
  const plain = fakeAgent("sess-a");
  const host = fakeHost([plain]);
  const chats = { oc_a: { watching: true, blocked: false, dsh_session: "" } };
  const state = makeState({ toolsNonDuty: false, chats });
  const gate = createToolAccess({ ctx: host, getState: () => state });
  gate.refreshAll();
  assert.equal(plain.active.length, GATED_TOOL_NAMES.length);

  chats.oc_a.dsh_session = "sess-a";
  gate.refresh("sess-a");
  assert.deepEqual(plain.active, []);

  chats.oc_a.dsh_session = "";
  gate.refresh("sess-a");
  assert.equal(plain.active.length, GATED_TOOL_NAMES.length);
  gate.dispose();
});

test("off→on: 配置切换后 refreshAll 恢复所有会话", () => {
  const plain = fakeAgent("sess-plain");
  const host = fakeHost([plain]);
  const state = makeState({ toolsNonDuty: false });
  const gate = createToolAccess({ ctx: host, getState: () => state });
  gate.refreshAll();
  assert.equal(plain.active.length, GATED_TOOL_NAMES.length);
  state.data.config.dsh.tools_non_duty = true;
  gate.refreshAll();
  assert.deepEqual(plain.active, []);
  gate.dispose();
});

test("off: agent 销毁时清账；dispose 恢复全部限制", () => {
  const plain = fakeAgent("sess-plain");
  const agents = [plain];
  const host = fakeHost(agents);
  const state = makeState({ toolsNonDuty: false });
  const gate = createToolAccess({ ctx: host, getState: () => state });
  gate.refreshAll();
  assert.equal(plain.active.length, GATED_TOOL_NAMES.length);
  agents.pop();
  gate.refreshAll();
  assert.deepEqual(plain.active, []);
  gate.dispose();
});

test("off: session_send 始终保留，不进入 deny 名单", () => {
  const plain = fakeAgent("sess-plain");
  const host = fakeHost([plain]);
  const gate = createToolAccess({ ctx: host, getState: () => makeState({ toolsNonDuty: false }) });
  gate.refreshAll();
  assert.ok(!plain.active.includes("session_send"));
  assert.deepEqual([...plain.active].sort(), [...GATED_TOOL_NAMES].sort());
  gate.dispose();
});

test("off: 只 deny 已知的工具名；未知名字抛错时不影响其余", () => {
  const agent = fakeAgent("sess-plain", ["im_watch", "workspace_open"]);
  const host = fakeHost([agent]);
  const state = makeState({ toolsNonDuty: false });
  const gate = createToolAccess({ ctx: host, getState: () => state });
  gate.refreshAll();
  assert.deepEqual([...agent.active].sort(), ["im_watch", "workspace_open"]);
  gate.dispose();
});

test("dispose 之后不再响应新 agent", () => {
  const host = fakeHost([]);
  const gate = createToolAccess({ ctx: host, getState: () => makeState({ toolsNonDuty: false }) });
  gate.dispose();
  assert.equal(host.listeners["agent/created"], undefined);
  const late = fakeAgent("sess-late");
  gate.refreshAll();
  assert.deepEqual(late.active, []);
});
