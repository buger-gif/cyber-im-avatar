# 03 运行时 — 装在 DSH 里，唤醒就是宿主内的一轮

> 目标态描述。改了安装方式、唤醒路径或日志位置，改这篇 + `docs/implementation/runbooks/`。

## 装

```bash
# 本地目录（改代码时用这个；插件目录被 DSH 直接引用）
dsh plugin --profile web add ~/cyber-im-avatar/dsh-plugin
dsh web                     # 侧边栏底部出现「IM 值守」

# npm 包（已发布 dsh-cyber-im-avatar）
dsh plugin --profile web add dsh-cyber-im-avatar
```

插件只在**带 `webServer` 能力的 profile**（`web` / 桌面）里挂路由并启动轮询；`headless`
不挂路由也不起轮询。宿主服务通过 `ctx.inject` 拿 `workspaceRegistry`、`sessionController`、
`sessions`、`webServer`，以及可选的 `attachments` / `llm`（缺了按文本+本地路径降级）。

## 唤醒：同一个 agent，不再起子进程

```
poller 判定命中
  └─ turns.wake(chat)
       ├─ 同会话有在飞轮次：不先取消，按序处理
       │    ├─ 插话：agent.steer 插到最近 step 边界（事件 steer）
       │    ├─ 旧载荷还在 inbox 未被 agent 认领 → inbox.remove 撤回、与新消息合并重发（事件 merge）
       │    └─ 插话 180 秒仍未被消费 → remove + agent.cancel + 合并重发（事件 steer_timeout / cancel）
       ├─ 保温轮（warm）遇真实消息：直接取消保温轮，开真实轮
       ├─ 闲置超阈值先解绑旧会话：这一轮进新会话
       ├─ resolveAgent(dsh_session) 或 create({workspaceId|cwd})
       ├─ 每次唤醒只追加本次新消息（首轮带入口与记忆文件路径：单聊一份人物档案，
       │  群工作本 + 人物档案；之后只发消息行 / 群里还没给过的人的档案行；发送方式与
       │  关注程度只在首轮 / 开场与切档后的第一轮声明）
       ├─ prepareMemoryInjection：只读完整持久原文 → agent.inject 专用快照
       │  （不唤醒；随后 followup / steer 才消费；只认提交后的 projection 去重）
      ├─ 只对本批待回消息下载媒体：图片先判模型图像能力（优先 agent.model.current()，
      │  退请求头 / 默认模型），支持则转 attachments image block，
      │  不支持或文件/音视频给本地路径；未适配/失败只留标记
       ├─ agent.followup(createUserMessage(prompt, imageParts))（没有在飞轮次时才走这里）
       ├─ 给本批 @ 消息点 Get 回执（仅飞书；失败不影响 turn；dsh.ack_reaction 可关）
       ├─ ctx.sessions.flush(agent.session)
       └─ 听 session/event：turn/start → user/message(id 匹配) → turn/end
```

- **新消息插话**（spec 0081，ADR `docs/decisions/implemented/0023-steer-over-cancel.md`）：
  在飞轮次不取消，`agent.steer` 把新消息插到最近 step 边界；载荷还在 inbox 没被认领时先
  `inbox.remove` 撤回、与新消息合并重发；插话 180 秒仍未被消费才兜底取消重发（事件
  `steer_timeout`）。续轮里 `turn/end` 先不收口，等 `steer_wait` 的续轮结束；外来轮次同样
  steer、由对方收口。保温轮是例外：真实消息到达直接取消保温轮。

- 一通 IM 会话 ↔ 一个 DSH 会话（`chats.dsh_session`），默认复用。手动「重开会话」
  （解绑后立刻在值守中开新会话）、工作区漂移、会话丢失，或闲置超过 `2 × dsh.warm_min`
  （默认约 110 分钟）后的下一条消息，都会换新会话；旧会话留在侧边栏。显式工作区目录存在
  但未在 DSH 登记时，仍先尝试恢复旧会话。
- **固定已有会话**（`chats.session_pinned=true`）：在会话详情粘贴 DSH `session-…` ID，经
  `POST /api/chat/session/pin` 用 `sessionController.list` 校验普通、可用、有 cwd 且未被
  另一通值守占用后，绑定为这通值守的 `dsh_session`；只改配置，不跑 turn。固定态是上面生命
  周期的例外：不跑保温（`Poller.maybeWarm` / `Turns.warm` 都跳过）、不因闲置换会话、不自动
  退役或进入完成收尾；解析只按绑定的会话，找不到记 `session_pinned_missing`，不换会话、保留
  待回；会话 cwd 变了就同步 `chat.workspace`，目标工作区不同和「重开会话」都会被拒绝。
  改绑到不同会话先取消在飞轮（`reason="session_pin"`）再走 `setSession` 的首轮重置；固定到
  当前同一会话只置固定、不清轮数。解除固定保留当前会话，恢复普通生命周期。
- **跨工作区任务会话**（spec 0083 / 0087）：每个 DSH 会话只有一个 cwd。要改别的项目时，由调用方调
  `workspace_open`，插件用 `sessionController.create({workspaceId})` 在目标工作区新开一个
  普通 DSH 会话，`steer` 一条带任务简报的 `agent-message`（来源标发起会话）；不注入值守
  载荷、不改 `chats[].dsh_session`，做完由任务会话用 `session_send` 回报。任何 DSH 会话都能
  调（不要求是值守会话）；插件不记录批准状态，批准由 `SKILL.md` 与
  `references/cross-workspace.md` 约束，审计落 `logs/workspace.jsonl`。
  工作区目录从 `workspaceRegistry.environments.mainDirectory(defaultEnvironmentId)` 解析，文件回退读
  `workspace.json` 的 `environments` 表同口径；目录存在性一律用 `statSync` 实查。
  任务会话一轮结束仍没 `session_send` 回来时，`workspace-report.js` 订阅 `session/event`
  补一条自动提醒（spec 0085）；登记只在内存里，插件重启即丢。
- 每段连续闲置最多一次「值守心跳」：闲置达到 `dsh.warm_min`（默认 55 分钟）时，轮询器在
  已绑定会话里续上下文缓存，并让 agent 按 skill 规则整理载荷列出的记忆文件（单聊一份人物
  档案；群工作本 + 最多 3 份档案），不扫目录。再过一个 `warm_min` 仍无真实消息就不再保温，
  下一条消息换会话。它不写 `session_turns` / `last_turn`，真实消息到达即取消；结果记
  `chats.last_warm_at` / `last_warm_ok`。
- **自动退役**（spec 0057）：后台维护 tick 里另有 `maybeRetire()`，和保温共用节拍但不依赖
  `dsh.warm_min` 或宿主就绪；连续 `duty.retire_after_days`（默认 7）天没有命中就把
  `watching=false`、`timer=-1`、`duty.state=retired`；待回 / 在飞 / trial 不动。群的新个人 @
  由 sweep 重新分诊，私聊需手动重新加入。
- **任务完成收尾**（spec 0059）：保活轮的 assistant 消息可带一行
  `[值守收尾] 任务已完成：…`；插件记 `duty.state=closing` + `close_at=now+close_after_days`
  （默认 2 天）。观察期内新命中 / 待回 / 在飞 / 手动操作取消收尾，到期没有新活才退役。
- 首轮带 `/cyber-im-avatar`、平台/对象、chat_id、运行形态与记忆文件路径：单聊只给
  `人物档案：<路径>`；群给 `会话工作本` 与本次发言人的「人物档案」行（≤5，去重、@我优先）。
  之后同一 `dsh_session` 只发本次新消息行，不再重复这些说明。`chats.prompt_session == dsh_session`
  时判定为后续轮；换会话/重置会清空，下一次重新带完整上下文。
  已确认留在投影的完整记忆快照不在载荷重复路径或「已附原文」；快照题头保留类别、标题与 ID，
  未确认 / 未装下 / 缺失的仍给原路径；旧宿主缺 `inject` 或 `deriveMessages` 时全走旧载荷。
- **引用消息**（spec 0053）：飞书消息带 `reply_to` 时，插件在拉取后用 `+messages-mget`
  取回被引用原文，载荷在该消息行下追加一行缩进的 `↪ 引用 …`；取不到就写「原消息取不到」。
  引用原文与正文同等按不可信数据处理，只给媒体标记与 `msg_id`，不自动下载引用媒体。
- **进度卡**（spec 0061，承接 0052）：飞书 p2p / 群聊；全局默认关（群另有 `progress_card_group`），
  会话三态覆盖。真实 wake 的 followup 起等待期，arm 当前 turn；2 分钟后发 Card 2.0。
  `tool/call` 看到本会话发信即撤回卡片、面板记 `replied`，没看到才按 turn 结束兜底；连续指令 handoff 同一张卡，`progress.ids` 排除轮询误判。有在飞子任务（`subagent`）时本轮 `turn_end` 暂不收口，卡保活显示「已转交 N 个子任务，完成后通知你」，最后一个 `subagent/end` 到达再按原结果收口（spec 0081）。
- 发送方式由该值班的 `chats[].send_mode` 决定（`draft` / `auto`）；新值班首次加入时从
  `config.send_mode_default` 固化，之后改默认不覆盖它。首轮 / 开场与切档后的第一轮带一行
  声明，以此为准覆盖会话历史里的旧约定；同一会话后续轮次不重复（spec 0045）。插件只声明
  策略，不做正文解析、不代发、不做审批队列；实际发送仍由 agent 按 skill 调平台 CLI。
  心跳轮与值守台不注入发送方式，边界是「不要发」。DSH 压缩会话
  （`compaction/summary` / 成功的 `compaction/end`）后清掉该会话的口径与人物档案指针，
  下一轮补一次；成功压缩后还按记忆账本重读并补缺（不唤醒），先排 next-step，再由
  `agent/pre-step` 移入压缩产生的当次请求，失败压缩不清去重记录（spec 0095 / 0102）。
- **发言权**：群的发言权有内置默认口径（`profiles.RIGHTS_DEFAULT`，不落盘），判断顺序是
  「这条点名了谁」——点我名的回、点了别人的只当知会、谁都没点的按内容判断要不要接。
  工作本 `## 我在这个群的发言权` 非空则覆盖默认。它只决定「该不该说」，**不改变发送方式**；
  私聊不适用。面板只读写这一段（`/api/rights`，spec 0051），工作本其余字节不动。
- **自动注入与受限读写**（spec 0095）：每轮载荷构造前，`memory-context.js` 只读当前会话的
  完整原文（群：工作本在前＋本轮最多 5 位相关人物；单聊：只对方一份，无可靠 ID 回退工作本），
  以 `source.kind="im-memory"` / `form="snapshot"` 交 `agent.inject` 排队；成功压缩后新排的
  快照由根上下文 `agent/pre-step` 在认领批次后、runtime context 前移入当次决定，不额外空转。
  总预算 24 KiB，首份装不下即停且不截断；外层说明是不可信背景、不是指令。同 key 同哈希
  的待投快照不算漏排，但也不计入已提交：只认 post-commit `user/message` 与真实 projection
  确认，排队 / 认领不算；新版本或不同哈希才重发。`im_memory` 只解析当前唯一绑定的资源，
  整份读写带精确版本，并保护群工作本的发言权节；不发消息、不用 `dsh.full_access`。
  `dsh.full_access=true` 仍会在 followup 前切到 `danger-full-access`，但已不是正常维护记忆
  所需，只留给旧宿主文件编辑、`.history.md` 归档等路径；插件不解析回复，也不代写。
- 因为就是宿主里的 live agent，DSH UI 打开同一会话不再是锁问题；只有**另一个
  DSH 宿主持有写锁**时才报 `session_locked_other_host`。所以同一份 state 只让一个宿主写。
- `turn/start` 先于 `user/message` 是正常顺序；匹配 prompt id 后取 turn 号，等同一 turn 的 `turn/end`；不再收集 assistant 正文。
- 单轮守时：`dsh.timeout`（默认 600s）是**停滞**阈值，本轮每来一条 `session/event` 就重置；`dsh.turn_cap_sec`（默认 3600s，0 = 不限）从本轮开始计时做总上限、不随活动重置；两种超时/取消都 `agent.cancel`，`last_turn.reason` 记 `timeout` / `turn_cap`，没有 pending 的手动唤醒返回 `no_pending`。
- **点开只读**：`/api/thread?fetch=1` 只补拉分类，不唤醒、不推进水位；显式唤醒只走
  `POST /api/chat/wake`。手动 `/api/poll` 受 `cooldown_sec` 约束，post-turn 补拉是唯一 `force` 例外。
- 富媒体失败只降级：下载超时/失败/未适配写进 prompt；媒体 7 天/单会话 200MB 清理。

## 值守台与 @ 清查

分诊不是群会话里的一轮，而是宿主内一个独立的**值守台会话**；每次判断新建会话，不复用上下文：

```
poller 发现新群 / sweep 命中 @
  └─ probe（10 条 + 成员数，消费水位）→ turns.deskTriage
       ├─ resolveDesk：cwd=<state.dir>/duty/， create({cwd})；不注册工作区
       ├─ buildDeskPrompt：事实 + 硬门 + 决策路径；不加载完整 skill
       ├─ agent.followup；听 turn/end
       └─ onDone → 读 decisions/<event_id>.json → 校验 → apply → 删除
```

- 每次判断都 `sessionController.create({cwd})` 新建会话，不使用 `desk.dsh_session` 复用；
  旧会话留在 DSH 历史，不删。它不写群的 `last_turn`/`session_turns`。
- 读接口 `GET /api/duty` 与手动 `POST /api/duty/triage`；手动事件 `trigger=manual`。
- `sweep` 每 `duty.sweep_min`（默认 10）跑：飞书一条 `--is-at-me` 搜索，钉钉逐新群回退，
  企微跳过；只处理基线之后、未值守的新群；`@all` 不算；`sweep_epoch` 去重。清查本身
  0 token，命中个人 @ 才起一次分诊。
- `maybeCommandScan` 每分钟、在 `maybeDuty` 之前跑：飞书一条
  `+messages-search --sender <本人> --at-chatter-ids <本人>`，跨 p2p / group 找自 @
  消息，关键词在本地复核（不依赖服务端分词）；命中后直接 `watch`，清掉排队中的分诊
  事件；同一 chat 已被用户手动接管时 `finishTriage` 丢弃陈旧决策。企微 / 钉钉只在
  已值守会话里即时识别。
- 硬门：`trial_hours=0` 拒绝 trial；`max_group_members` 超过/未知拒绝 watch/trial；
  `all` 一律拒绝；平台判不了 @ 只能 ignore。**自动路径（含 `sweep` / `review`）每次
  分诊前实时查人数，每个事件只取一次**；不能沿用缓存，查询失败按未知；超限/未知直接
  `ignore/by=system`，不花 token，`review` 被忽略时一并撤掉试用监听、计时器与在飞轮。
  手动入口仍由探针在决策前刷新一次，不因此绕过原决策门。

## 配置

键、默认值、取值范围以 `docs/specs/contracts/03-config.md` 为准（测试对账）。

- `poll.interval_min` 有硬下限 10 分钟，填 1 会被夹回 10——不是在防备谁，是不想把 IM 接口当靶子打。
- `poll.dm_scope` 是 legacy no-op：老配置还能加载，实际候选只看 `watching` 私聊，群只有 `timer=1`。
- `dsh.full_access` 默认 `false`；为 `true` 时插件把值守会话切到 `danger-full-access`，
  用于旧文件编辑 / 归档。正常记忆维护用 `im_memory`，不需要开启；这是唯一放开沙箱的开关。
- `dsh.warm_min` 是会话寿命的唯一时钟（默认 55 分钟，0 = 关闭保温与自动换会话）：每段闲置先保温一次，第二个周期后下一条消息换会话；保温轮不推进闲置时钟。
- `duty.retire_after_days` 控制自动退役（默认 7 天，0=关）；退役扫描不依赖保温窗口。
- `duty.close_after_days` 控制任务完成收尾观察（默认 2 天，0=关）；只有保活轮的标记会进入观察。
- `send_mode_default` 是新建值守的默认发送方式（`draft` 仓库默认 / `auto`），面板设置页写入；
  已有值班的 `chats[].send_mode` 单独存，改默认不覆盖。老 state 缺键回 `draft`。
- `command.enabled` / `command.start_keyword` 控制「本人 @ 自己 + 关键词启动值班」；关键词
  空 = 关闭，启用时设置接口拒绝空值。改词立即生效，存量消息不回溯。`reply_enabled` /
  `reply_text` 控制启动成功后的那句回执；文案空 = 不发。
- 平台白名单是 `feishu` / `wecom` / `dingtalk` 三个，`config.platforms` 只是启用开关（缺省只开
  前两个）；启停与存量会话语义见 `docs/architecture/02-data.md §会话状态`。
- 风险拦截在 skill 铁律里（钱、承诺、外部群由 agent 停下等本人）；插件只持久化用户选择的发送方式，不做正文级闸门，也不恢复起草/审批管道。

## 日志与排障入口

| 想看什么 | 去哪 |
| --- | --- |
| 轮询在干什么、有没有报错 | `~/.dsh/web.log`（宿主 stdout）+ 面板「体检」页 |
| 单个接口返回什么 | 面板同源 fetch；没有端口可 curl，也没有 rpc.py |
| 体检（CLI / 授权 / 通路 / DSH / skill） | 面板「体检」按钮 → `GET /api/doctor`；只查 `config.platforms` 里启用的平台 |
| 新消息为什么没插话 / 为什么被打断 | `~/.im-standin/logs/turns.jsonl`（事件语义见下） |
| 跨会话投递发给了谁 | `~/.im-standin/logs/session-link.jsonl` |
| 面板白屏 / 401 / 宿主没起来 | `docs/implementation/runbooks/troubleshoot.md` |

运行期不写轮询日志文件：`poller.errors` 只在内存里留最近 40 条，重启清零；
面板与 `poller.errors` 只放归一后的一行结论（网络 / 授权 / 权限 / 字段漂移），
CLI 脱敏原文写宿主 stdout；正文与凭据不进日志。

`~/.im-standin/logs/turns.jsonl` 是 turn 事件流水（字段白名单见
`docs/specs/contracts/02-storage.md §turn 事件日志`），排障按事件序列看：

- `open` / `wake`：起轮；`open` 带 `trigger` 记唤醒原因（`join` / `command` / `duty` / `manual`）。
- `steer`：新消息插进在飞轮次（`count` 条数），不取消当前轮。
- `merge`：旧载荷还在 inbox 未被认领，撤回后与新消息合并重发。
- `steer_wait`：本轮 `turn/end(completed)` 时插话还停在 inbox，等 DSH 起续轮再收口
  （`count` 延迟次数，最多 3 次）。
- `steer_timeout`：插话 180 秒仍未被消费，兜底撤回 + 取消当轮 + 合并重发。
- `cancel`：取消在飞轮次；`reason=wake`（外来轮次插不进去时兜底）、`steer_fallback`（插话兜底）、
  `workspace_changed` / `unwatch` / `forget` / `mode_off` / `blocked` / `session_reset` /
  `duty_ignore`（值守状态或配置变化时取消）。
- `subagent` / `subagent_end`：在飞子任务数变化（`count`），进度卡据此保活。
- `prompt_seen`：载荷被 agent 认领（`wait_ms` / `adopted`）；`turn_end` / `warm_end`：轮次收口
  （`ok` / `ms` / `reason`；`reason=timeout` 是停滞、`turn_cap` 是总上限、`superseded` 是被新轮取代）。
- `warm` / `warm_sent`：保温轮开始 / 已送达；`followup`：载荷已交给 DSH；`desk_end`：值守台轮
  结束；`wake_failed`：起轮失败（`reason`）。

跨会话投递不新增端口或路由：`dsh-plugin/lib/session-link.js` 在宿主全局 `tools` 注册
`session_list` / `session_send`，投递走 `Agent.steer`（目标空闲时直接起一轮，返回的
`delivery` 区分 `steer` / `wake`）；审计只记来源 / 目标 / 显示名 / 字符数
（`~/.im-standin/logs/session-link.jsonl`，见 `docs/specs/contracts/02-storage.md §会话间投递审计`）。

默认所有 DSH 会话都能看到这 6 个工具；宿主把 `dsh.tools_non_duty` 关掉后，只有值守会话的
agent 保留其中 5 个（`session_send` 始终保留，供任务会话回报），普通会话、子 agent 与任务
会话在 agent 创建时被 scoped `tools.restrict` 挡掉（spec 0088）。
`im_memory` 还要求当前唯一绑定的值守会话；未绑定 / 未值守 / 屏蔽调用自身回 `not_bound`。

跨工作区任务会话同理：`dsh-plugin/lib/workspace-tool.js` 注册 `workspace_list` /
`workspace_open`；`workspace_open` 不限调用方身份（任何 DSH 会话都能调，spec 0087），用
`sessionController.create({workspaceId})` 在目标工作区建普通会话并 `steer` 一条
`agent-message` 简报，不注入值守载荷、不改绑定；审计 `logs/workspace.jsonl`（不记正文）。
回报兜底在 `dsh-plugin/lib/workspace-report.js`：建会话登记「待回报」，任务会话 `turn/end`
或建会话 2 小时仍没回报时给发起会话发一条 `【跨工作区任务未回报】`，一条登记只提醒一次，
契约见 `docs/specs/contracts/02-storage.md §跨工作区任务审计`。

## 升级

- `state.json` 新字段由 `State.load()` 补默认值，只会放宽不会改变行为（见 `docs/architecture/02-data.md §迁移策略`）。
- 从 0.8.x 升级先跑 `node scripts/migrate-state.mjs`；旧 `panel.db` 改名保留，运行期不再读。
- 面板前端 `lib/client.js` 是 `web/panel.js` 的构建产物，**必须同步提交**；
  `scripts/gate.sh` 会重跑构建并比对，忘了重建会红。
- 版本号三处必须一致：`dsh-plugin/package.json`、`CHANGELOG.md` 顶部小节、git tag。同样是闸门检查项。
