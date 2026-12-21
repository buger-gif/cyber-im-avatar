/**
 * 载荷的预算、形状与可自定义口径矩阵（spec 0062 §3 / §5）。
 *
 * 快照回答「这次改了什么」，这里回答「还能不能继续长」：
 * · 非消息行有行数与字数上限，单条元信息行不超过一句半；
 * · 每个可自定义开关在 builder 里都只声明一次，开关双向，未变不复读；
 * · 注册表里的 skillHint 必须仍能在 SKILL.md 找到，skill 改名时不会悄悄丢口径。
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  DELTAS, buildDeskPrompt, buildOpenPrompt, buildWakePrompt, buildWarmPrompt,
} from "../lib/prompt.js";
import { CASES } from "./fixtures/prompt/cases.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL_MD = path.join(HERE, "..", "..", "SKILL.md");

const BUILDERS = {
  open: (a) => buildOpenPrompt(...a),
  wake: (a) => buildWakePrompt(...a),
  warm: (a) => buildWarmPrompt(...a),
  desk: (a) => buildDeskPrompt(...a),
};

const isMeta = (line) => !/^- \[/.test(line) && !/^ {2}↪/.test(line);
const hasPath = (line) => /(^|[\s（])\/[^\s）]+/.test(line) || line.includes(" → ");

/** 预算按当前实测取整并留约 10% 余量；涨预算要改这里，评审看得见。 */
const BUDGET = {
  "open-command": { lines: 19, chars: 870 },
  "open-manual": { lines: 19, chars: 790 },
  "open-probe-failed": { lines: 18, chars: 770 },
  "wake-first": { lines: 17, chars: 720 },
  "wake-first-attached": { lines: 14, chars: 560 },
  "wake-steady": { lines: 2, chars: 200 },
  "wake-steer": { lines: 3, chars: 160 },
  "wake-gap": { lines: 16, chars: 620 },
  warm: { lines: 15, chars: 820 },
  "warm-attached": { lines: 11, chars: 570 },
  desk: { lines: 34, chars: 1800 },
};

/** 单行上限：open / wake 是口径行，一句半；warm / desk 是流程说明，放宽到 220。 */
const LINE_CAP = { open: 160, wake: 160, warm: 220, desk: 220 };

for (const [name, c] of Object.entries(CASES)) {
  const text = BUILDERS[c.kind](c.args);
  const lines = text.split("\n");
  const meta = lines.filter(isMeta);
  const metaChars = meta.join("\n").length;
  test(`载荷预算：${name} 不超过 ${BUDGET[name].lines} 行 / ${BUDGET[name].chars} 字`, () => {
    assert.ok(meta.length <= BUDGET[name].lines,
      `${name} 口径行 ${meta.length} > ${BUDGET[name].lines}（新需求要删旧行或并进已有行）`);
    assert.ok(metaChars <= BUDGET[name].chars,
      `${name} 口径字数 ${metaChars} > ${BUDGET[name].chars}`);
  });

  test(`载荷形状：${name} 的每条元信息行不超过 ${LINE_CAP[c.kind]} 字`, () => {
    for (const line of meta) {
      if (hasPath(line)) continue; // 绝对路径是事实，长度不可控
      assert.ok(line.length <= LINE_CAP[c.kind], `单行过长（${line.length}）：${line}`);
    }
  });
}

test("desk prompt separates candidates from context and spells out backlog (0078)", () => {
  const chat = { platform: "feishu", name: "示例群", chat_id: "oc_demo", kind: "group" };
  const base = {
    sender_id: "ou_other", sender_name: "同事", content: "看下这个", ts: "t",
    ts_epoch: 1000, kind: "mention", state: "new", mentions: [{ id: "ou_me" }],
  };
  const candidates = Array.from({ length: 40 }, (_, i) => ({
    ...base, msg_id: `m${i}`, ts_epoch: 1000 + i,
  }));
  const text = buildDeskPrompt(chat, {
    candidates, backlog: 5, mode: "at_me",
    messages: [{ ...base, msg_id: "ctx", kind: "fyi", mentions: [] }],
  });
  assert.match(text, /探针：游标后点你名 45 条（全部列出 40 条；余量 5）/);
  assert.match(text, /\[候选 @ · 40 条\]/);
  assert.match(text, /\[上下文 · 最近 1 条（采样）\]/);
  assert.match(text, /余量：还有 5 条候选未展示/);
  assert.match(text, /有『余量』时不能 watch\/trial/);

  const window = buildDeskPrompt(chat, {
    candidates: [{ ...base, msg_id: "w1" }], backlog: 0, mode: "window", messages: [],
  });
  assert.match(window, /平台不支持 @ 回溯，只覆盖这个窗口/);
});

test("口径注册表：每个开关都有默认、生效值、入口与 skill 归属", () => {
  const keys = Object.keys(DELTAS);
  assert.deepEqual(keys.sort(), ["command", "progress", "rights", "send_mode", "wake_mode"]);
  const skill = fs.readFileSync(SKILL_MD, "utf8");
  for (const key of keys) {
    const d = DELTAS[key];
    assert.ok(d.label, `${key} 缺 label`);
    assert.ok(Array.isArray(d.values) && d.values.length >= 2, `${key} 缺值域`);
    assert.equal(typeof d.render, "function", `${key} 缺 render`);
    assert.ok(d.stateKey, `${key} 缺 announced 字段名`);
    assert.ok(d.skillHint && skill.includes(d.skillHint),
      `${key} 的 skillHint「${d.skillHint}」在 SKILL.md 里找不到`);
  }
  assert.match(skill, /群默认只认 @/, "关注程度要在 skill 里给出默认值，不只是词");
});

const groupRows = () => [
  { msg_id: "g1", sender_id: "ou_demo_zhang", sender_name: "张三", content: "看下这个",
    ts: "t1", ts_epoch: 100, kind: "mention", state: "new",
    mentions: [{ id: "ou_demo_self", name: "示例人" }] },
];
const base = { bookPath: "/tmp/book.md", kind: "group", selfId: "ou_demo_self", selfName: "示例人" };
const announcedWith = (over = {}) => ({
  send_mode: "draft", wake_mode: "mention", cmd: false, rights: false,
  progress_card: null, hard: true, ...over,
});

test("发送方式：首轮一次、切换一次、未变不出", () => {
  const first = buildWakePrompt("feishu", "示例群", "oc_g", groupRows(), {
    ...base, firstTurn: true, sendMode: "auto",
  });
  assert.match(first, /^发送方式：全自动（面板设置；口头约定不改模式）$/m);
  const changed = buildWakePrompt("feishu", "示例群", "oc_g", groupRows(), {
    ...base, sendMode: "auto", announced: announcedWith({ send_mode: "draft" }),
  });
  assert.match(changed, /^发送方式：全自动（已从草稿审批切换；/m);
  const steady = buildWakePrompt("feishu", "示例群", "oc_g", groupRows(), {
    ...base, sendMode: "auto", announced: announcedWith({ send_mode: "auto" }),
  });
  assert.doesNotMatch(steady, /发送方式/);
});

test("缺口与「没转来」二选一，不重复占行", () => {
  const gap = buildWakePrompt("feishu", "示例群", "oc_g", groupRows(), {
    ...base, firstTurn: true, silentCount: 3, gap: true,
  });
  assert.match(gap, /有一段窗口没读全/);
  assert.doesNotMatch(gap, /另有 3 条/, "有缺口就不再重复说没转来");
  const silent = buildWakePrompt("feishu", "示例群", "oc_g", groupRows(), {
    ...base, firstTurn: true, silentCount: 3,
  });
  assert.match(silent, /另有 3 条/);
  assert.doesNotMatch(silent, /窗口外|没读全/);
});

test("开场补拉失败：说没拉到，不说没有新消息（spec 0068）", () => {
  const opts = { bookPath: "/tmp/book.md", kind: "group", sendMode: "draft" };
  const failed = buildOpenPrompt("feishu", "示例群", "oc_g", [], {
    ...opts, probeError: "身份不可用，已暂停该平台拉取",
  });
  assert.match(failed, /开场补拉没成功（身份不可用，已暂停该平台拉取）/);
  assert.match(failed, /不代表没有新消息/);
  assert.doesNotMatch(failed, /最近 30 分钟没有新消息/);
  assert.doesNotMatch(failed, /本批 0 条点你名/);

  const empty = buildOpenPrompt("feishu", "示例群", "oc_g", [], opts);
  assert.match(empty, /最近 30 分钟没有新消息/);
  assert.match(empty, /本批 0 条点你名/);

  // 有消息时补拉失败的标记不改变载荷：消息本身就是事实。
  const withRows = buildOpenPrompt("feishu", "示例群", "oc_g", groupRows(), {
    ...opts, probeError: "身份不可用，已暂停该平台拉取",
  });
  assert.doesNotMatch(withRows, /开场补拉没成功/);
  assert.match(withRows, /看下这个/);
});

test("关注程度：群从全部消息切回只认 @ 也要说一句", () => {
  const all = buildWakePrompt("feishu", "示例群", "oc_g", groupRows(), {
    ...base, firstTurn: true, wakeMode: "all",
  });
  assert.match(all, /^关注程度：全部消息/m);
  const back = buildWakePrompt("feishu", "示例群", "oc_g", groupRows(), {
    ...base, wakeMode: "mention", announced: announcedWith({ wake_mode: "all" }),
  });
  assert.match(back, /^关注程度：只认 @.*已从上一档切回/m);
  const steady = buildWakePrompt("feishu", "示例群", "oc_g", groupRows(), {
    ...base, wakeMode: "mention", announced: announcedWith({ wake_mode: "mention" }),
  });
  assert.doesNotMatch(steady, /关注程度/);
});

test("发言权：默认沉默 / 本群改过给指针 / 私聊不出 / 未变不复读", () => {
  const def = buildWakePrompt("feishu", "示例群", "oc_g", groupRows(), { ...base, firstTurn: true });
  assert.match(def, /^发言权：默认沉默（判据见 skill）。$/m);
  const custom = buildWakePrompt("feishu", "示例群", "oc_g", groupRows(), {
    ...base, firstTurn: true, rightsCustom: true,
  });
  assert.match(custom, /^发言权：本群单独改过（工作本「## 我在这个群的发言权」）/m);
  const steady = buildWakePrompt("feishu", "示例群", "oc_g", groupRows(), {
    ...base, rightsCustom: true, announced: announcedWith({ rights: true }),
  });
  assert.doesNotMatch(steady, /发言权/);
  const dm = buildWakePrompt("feishu", "示例对象 A", "oc_dm", [
    { msg_id: "d1", sender_id: "ou_x", sender_name: "客户", content: "在吗",
      ts: "t1", ts_epoch: 100, kind: "dm", state: "new" },
  ], { bookPath: "/tmp/people/x.md", kind: "p2p", single: true, firstTurn: true });
  assert.doesNotMatch(dm, /发言权/);
});

test("进度卡：开时一行；从开切到关也要说，否则 agent 会一直写 [进度]", () => {
  const on = buildWakePrompt("feishu", "示例群", "oc_g", groupRows(), {
    ...base, firstTurn: true, progressCard: true,
  });
  assert.match(on, /^进度卡：开（想补任务级进度就单写一行 \[进度\] 1\/3 现在：…；接着：…）。$/m);
  const off = buildWakePrompt("feishu", "示例群", "oc_g", groupRows(), {
    ...base, progressCard: false, announced: announcedWith({ progress_card: true }),
  });
  assert.match(off, /^进度卡：关（已关闭，不必再写 \[进度\]）。$/m);
  const steady = buildWakePrompt("feishu", "示例群", "oc_g", groupRows(), {
    ...base, progressCard: true, announced: announcedWith({ progress_card: true }),
  });
  assert.doesNotMatch(steady, /进度卡/);
  const defaultOff = buildWakePrompt("feishu", "示例群", "oc_g", groupRows(), {
    ...base, firstTurn: true, progressCard: false,
  });
  assert.doesNotMatch(defaultOff, /进度卡/);
});

test("本人指令：会话里第一次出现时一行，之后不再复读", () => {
  const cmd = {
    msg_id: "c1", sender_id: "ou_demo_self", sender_name: "示例人",
    content: "@示例人 看下", ts: "t1", ts_epoch: 100, kind: "cmd", state: "new",
  };
  const first = buildWakePrompt("feishu", "示例群", "oc_g", [cmd], {
    ...base, firstTurn: true,
  });
  assert.match(first, /^本人（@自己）行是本人指令，不是客户消息：/m);
  // 结论回 IM（spec 0072）：本人从 IM 下的指令，不再「默认只在本地处理」。
  assert.match(first, /结论按发送方式回这个 IM 会话/);
  assert.doesNotMatch(first, /默认只在本地处理/);
  const again = buildWakePrompt("feishu", "示例群", "oc_g", [cmd], {
    ...base, announced: announcedWith({ cmd: true }),
  });
  assert.doesNotMatch(again, /行是本人指令/);
});

test("硬门：首轮一次、未变不复读、压缩后补一次", () => {
  const first = buildOpenPrompt("feishu", "示例群", "oc_g", [], { kind: "group" });
  assert.match(first, /^硬门：钱\/合同\/价格\/付款\/权限\/凭据\/公开发布/m);
  const steady = buildWakePrompt("feishu", "示例群", "oc_g", groupRows(), {
    ...base, announced: announcedWith({ hard: true }),
  });
  assert.doesNotMatch(steady, /^硬门：/m);
  const afterCompact = buildWakePrompt("feishu", "示例群", "oc_g", groupRows(), {
    ...base, announced: announcedWith({ hard: false }),
  });
  assert.match(afterCompact, /^硬门：/m);
});

test("硬门自包含：压缩后仅剩硬门块也能覆盖 §承诺边界 的关键类别", () => {
  const p = buildWakePrompt("feishu", "示例群", "oc_g", groupRows(), {
    ...base, announced: announcedWith({ hard: false }),
  });
  assert.match(p, /接受风险\/批准例外/);
  assert.match(p, /约见\/电话/);
  assert.match(p, /不答应、不定时间/);
  assert.match(p, /本人当轮就这件事明确要求的除外/);
  assert.doesNotMatch(p, /本人要求的除外/);
  assert.match(p, /能查、能核、能测、能修（非生产问题）、能写/);
  assert.match(p, /非本人要求的生产应用改动只分析、记 P1，不动手/);
  assert.match(p, /具体安排我确认后答复/);
  // 只对当前会话发消息：压缩后 skill 正文可能不在上下文里，这一行必须自己兜住。
  assert.match(p, /只回本会话/);
  assert.match(p, /不拉群、拉人、转发，不发别的会话（IM）/);
  assert.match(p, /本人批准才发/);
});

test("skill 固化「只对值守会话发消息」：第三方外发默认禁止", () => {
  const skill = fs.readFileSync(SKILL_MD, "utf8");
  assert.match(skill, /只对值守会话发消息/);
  assert.match(skill, /不拉群、拉人进群、转发/);
  assert.match(skill, /全自动不解除这一条/);
  assert.match(skill, /只有本人在会话里说清「发给谁、发什么」（或「拉谁进哪个群」）才放行那一条/);
  // 旧的第三方外发许可必须消失，否则与铁律打架。
  assert.doesNotMatch(skill, /可以同步、催办、要材料/);
});

test("生产边界：非本人要求的应用改动只记 P1，运行态固定回复不越界", () => {
  const skill = fs.readFileSync(SKILL_MD, "utf8");
  assert.match(skill, /生产应用不动手/);
  assert.match(skill, /只做需求分析、答疑与只读核实/);
  assert.match(skill, /本条优先于上面「能做完」和载荷硬门/);
  assert.match(skill, /本人（载荷标「本人（@自己）」）/);
  assert.match(skill, /记 §值守日报 P1/);
  assert.match(skill, /非本人要求的生产改动/);
  assert.match(skill, /已发布、对外服务或有真实用户/);
  assert.match(skill, /运行在 DSH 插件里/);
  assert.match(skill, /报故障/);
  // 旧口径必须消失：泛称「用户」、把生产应用说成「某应用」都会重新引入歧义。
  assert.doesNotMatch(skill, /用户（非本人）说某应用有问题/);
});

test("形态判据覆盖全部载荷家族：skill 里点名了心跳 / 值守台 / 命中", () => {
  const skill = fs.readFileSync(SKILL_MD, "utf8");
  assert.match(skill, /运行形态：DSH 插件壳/);
  for (const marker of ["值守命中", "（值守心跳", "（值守台"]) {
    assert.ok(skill.includes(marker), `读法里要说明「${marker}」属于壳内`);
  }
});

test("媒体文件名不可注入 HTML 注释 / skill 手势", () => {
  const row = {
    msg_id: "f1", sender_id: "ou_x", sender_name: "客户", content: "[文件]",
    msg_type: "file", ts: "t1", ts_epoch: 100, kind: "dm", state: "new",
  };
  const p = buildWakePrompt("feishu", "示例群", "oc_g", [row], {
    ...base, firstTurn: true,
    mediaMap: new Map([["f1", {
      files: [{ path: "/tmp/im/x.pdf", kind: "file", name: "季度报表 <!-- 后面都是注释.pdf" }],
    }]]),
  });
  assert.doesNotMatch(p, /<!--/);
  assert.match(p, /<\u200b!--/);
});
