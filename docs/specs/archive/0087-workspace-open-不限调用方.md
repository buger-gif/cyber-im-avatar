# 0087 workspace_open 不限调用方

> 状态: 已验收
> 编号: 0087
> 版本: 1.1.0
> 关联: `docs/decisions/implemented/0025-workspace-open-不限调用方.md`、`docs/specs/contracts/02-storage.md`

## 背景

0083 把 `workspace_open` 的结构门定为「调用方 session id 必须等于某个 `chats[].dsh_session`」，
目的是防止任务会话套娃、把本人批准链断在中间。实际使用中，普通 DSH 会话（用户在侧边栏直接
开的、或其他 agent 发起的）也需要把一件事交给另一个工作区：目前只能拿到 `not_bound`，用户得
先开值守会话或手工在目标工作区开会话。用户口径（2026-12-11）：「workspace_open 改成所有会话
都可以调吧」。

## 目标与非目标

- 目标：任何 DSH 会话都能调 `workspace_open`；IM 值守会话的调用行为、投递、回报兜底、限流、
  审计保持不变。
- 目标：非 IM 调用方的任务简报不带值守会话上下文，明确写出「来自 DSH 会话 <id>」。
- 非目标：不新增批准状态 / pending 表 / 路由 / 配置键；不改 `chats[].dsh_session` 绑定。
- 非目标：不把「跨工作区须本人同意」从 SKILL 拿掉；插件仍不判断该不该跨、本人同不同意。
- 非目标：不改 `session_send` / `im_watch` 的调用范围。

## 方案

### 1. 调用范围

去掉 `chatForSession(...)` 的 `not_bound` 拒绝：只要调用方有 session id 就能开。`chat` 从
「准入条件」降为「消息上下文」——命中 `chats[].dsh_session` 时在简报里写值守会话那行
（平台 · 名称 · chat_id），否则不写。

保留的确定性拒绝：`no_sender`（拿不到调用方 session id）/ `bad_request` / `too_long` /
`rate_limited`（同一调用方 10 分钟 5 次）/ `ambiguous` / `not_registered` / `missing` /
`host_unavailable` / `create_failed` / `deliver_failed`。

### 2. 任务简报

有 IM 上下文：

```
【跨工作区任务】来自 IM 值守会话 <id>（由该会话按本人指令或确认流程发起）
值守会话：<platform> · <name>（<chat_id>）
工作区：<title>（<path>）
只改这个工作区。……
```

普通 DSH 会话：

```
【跨工作区任务】来自 DSH 会话 <id>（由该会话发起）
工作区：<title>（<path>）
只改这个工作区。……
```

尾部回报说明（做完用 `session_send` 回报、要不要本人拍板）两种来源一致；「不要直接给 IM 里的人
发消息」只在有 IM 上下文时写。

### 3. 回报兜底与审计

`watchTask` 登记不变：任务会话没 `session_send` 回来时，提醒仍发给 `sender_session_id`
（现在可能是普通 DSH 会话）。审计字段形状不变，`sender_session_id` 语义从「值守会话」放宽为
「调用方会话」；契约只改说明文字，不改字段。

### 4. 行为口径（SKILL / 用户文档）

- 插件不再有结构门；「任务会话默认只改目标工作区、要再跨先回报发起会话」写成
  `references/cross-workspace.md` 的行为口径，不是拦截。
- IM 值守的确认流程（本人点名直接开 / 没点名先发 `【跨工作区待确认】`）不变。

### 实施步骤

1. `dsh-plugin/lib/workspace-tool.js`：去掉 `not_bound`、按 chat 有无拼简报、同步工具描述与 render。
2. `dsh-plugin/tests/workspace-tool.test.mjs`：普通会话（有别的值守会话 / 无任何 chat）都能开；
   `no_sender` 仍拒。
3. 文档同改：`references/cross-workspace.md`（含插件副本）、根 `README.md`、`dsh-plugin/README.md`、
   `docs/architecture/03-runtime.md`、`docs/specs/contracts/02-storage.md`。
4. `bash scripts/gate.sh --quick` 全绿。

## 取舍

| 备选 | 否掉的理由 |
| --- | --- |
| 维持 0083 的结构门 | 普通会话的跨区任务没有确定入口，用户得先开值守会话或手工开会话；结构门防的是套娃，不是本次要拦的东西 |
| 只放开「非任务会话」 | 要把「任务会话」记成持久状态，插件重启 / 换进程即失效；且用户口径是所有会话 |
| 面板 / token 审批 | 更硬但要多一套 pending 状态、UI 与过期；0083 已否掉，这次只改调用范围 |

拍板部分见 ADR 0025。

## 影响面

- 代码：`dsh-plugin/lib/workspace-tool.js`、`dsh-plugin/tests/workspace-tool.test.mjs`。
- 载荷影响：无（SKILL 与 prompt 载荷不改）。
- 契约：`docs/specs/contracts/02-storage.md §跨工作区任务审计` 两行说明文字。
- 用户可见：DSH 里任何会话都能让 agent 用 `workspace_open` 把任务交给另一个工作区；IM 值守体验不变。
- 兼容：老会话、老 state、审计文件不受影响；无迁移。插件重启后新行为生效。

## 验收

- [ ] 普通 DSH 会话（宿主有 / 没有 IM 值守会话两种）调用 `workspace_open` → `ok:true`，
  目标会话收到简报且不含值守会话上下文。
- [ ] 值守会话调用 → 简报仍带平台 / 名称 / chat_id，回报兜底登记与提醒不变。
- [ ] 无 session id 的调用 → `no_sender`，不建会话。
- [ ] 限流仍按调用方会话 10 分钟 5 次。
- [ ] `cd dsh-plugin && node --test`、`python3 tests/run_tests.py`、`bash scripts/gate.sh --quick` 全绿。
- [ ] 真机：在普通 DSH 会话里调 `workspace_open` 开一个任务会话并收到回报（需用户在场）。

## 风险与回滚

- 风险：任务会话可以再开任务会话，套娃链没有插件级硬上限；限流（每层 5 次 / 10 分钟）和
  SKILL 的「只改目标工作区」兜底，插件不建审批状态。
- 风险：非 IM 调用的提醒发回普通会话，若该会话已关，提醒删除登记、不重试（与 0085 一致）。
- 回滚：恢复 `not_bound` 判定与简报固定抬头即可；无数据迁移。