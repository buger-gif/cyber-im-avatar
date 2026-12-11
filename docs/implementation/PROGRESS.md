# PROGRESS — 当前断点

> **新会话第一读取点。** 这份文件只回答三个问题：现在到哪了、什么被挂起了、下一步动哪里。
> 写法见 `docs/AGENTS.md`：活文档，就地改写，不做历史（历史在 `docs/implementation/log/`）。

## 更新时间

2026-12-11 — 1.0.1 复审修正：对 1.0.0 的插件与 skill 做交叉复审，收紧硬门例外粒度（必须
「本人当轮就这件事」明确要求）、跨区简报不再替本人背书、`session_send` 来源行防伪并恢复发送方
纪律；`SKILL.md` 删「自动学习风格 / 故障自愈」，`references/memory.md` 删旧 persona 学习区；
根 README / 插件 README / 架构 01/02 把 Skill 标为旧版并对齐跨工作区口径；归档发布态、市场
介绍与 `CHANGELOG` 收口到 1.0.1。插件 576 绿、skill 205 绿、全量 gate 通过；publish run
48740368637（3m23s）成功，npm latest 1.0.1，tag `v1.0.1`，索引已指向。
1.0.0（0083–0086）已于同日发布：npm latest 1.0.0、tag `v1.0.0`、publish run 48731629311 成功。

## 最近批次

| 日期 | 主题 | 证据 |
| --- | --- | --- |
| 2026-12-11 | 1.0.1 复审修正：硬门例外收紧到「本人当轮就这件事」；`workspace_open` 简报去掉「本人已同意」；`session_send` 显示名去换行、恢复发送方纪律；SKILL 描述与 memory 删旧学习区；旧形态 / 跨区 / 发布态文档对齐；576 + 205 绿、full gate 通过 | `dsh-plugin/lib/{prompt,workspace-tool,session-link}.js`、`dsh-plugin/tests/{prompt-rules,workspace-tool,session-link,turns}.test.mjs`、`SKILL.md`、`references/{memory,shell}.md`、`README.md`、`dsh-plugin/README.md`、`docs/architecture/{01-shape,02-data}.md`、`docs/AGENTS.md`、`CHANGELOG.md` |
| 2026-12-11 | 1.0.0 发布（0083–0086）：跨工作区任务会话 / 回报兜底 / SKILL 分层 / 跨会话口径一起进正式版，接口与 state 进入稳定承诺；npm latest 1.0.0、tag `v1.0.0`、市场索引与介绍同批更新；publish run [48731629311](https://github.com/buger-gif/cyber-im-avatar/actions/runs/48731629311) 成功（2m54s） | `CHANGELOG.md`、`dsh-plugin/package.json`、`dsh-plugin/market/index.json`、`dsh-plugin/scripts/make-market-index.mjs`、`docs/specs/archive/0083-跨工作区任务会话.md` 等 |
| 2026-12-11 | 跨会话消息口径去矛盾（0086，已进 1.0.0）：`session_send` 固定标注删掉「不是本人指令」，改为标明来源 + 本人原话以原消息为准 + 高影响动作先核实；`references/shell.md` 补转述纪律（只写原话 / 时间 / 来源，不替本人写「已授权」）；投递机制 / 限流 / 审计不变；576 + 205 绿、quick gate 通过 | `dsh-plugin/lib/session-link.js`、`dsh-plugin/tests/session-link.test.mjs`、`references/shell.md`、`CHANGELOG.md` |
| 2026-12-11 | 任务会话回报兜底（0085，已进 1.0.0）：`workspace_open` 成功建会话后登记「待回报」，任务会话 `turn/end` 或建会话 2 小时仍没 `session_send` 回来时，给值守会话发一条 `【跨工作区任务未回报】`；一条登记只提醒一次、失败删登记，`logs/workspace.jsonl` 记 `report_missing` 不记正文；登记只在内存，插件重启即丢；576 + 205 绿、quick gate 通过 | `dsh-plugin/lib/{workspace-report,workspace-tool,session-link,index}.js`、`dsh-plugin/tests/{workspace-report,workspace-tool}.test.mjs`、`docs/specs/contracts/02-storage.md`、`docs/architecture/03-runtime.md`、`references/cross-workspace.md`、`docs/specs/archive/0085-任务会话回报兜底.md`、`CHANGELOG.md` |
| 2026-12-11 | SKILL 分层与口径治理（0084，已进 1.0.0）：`SKILL.md` 393→167，加「场景 → 读哪份」索引；记忆 / 日报 / 发言权 / 跨工作区 / 壳内机制 / 媒体拆到 `references/` 六份；删 `standalone.md` 与 skill 包脚本安装（skill 只服务 DSH 壳内）；统一自 @ 例外、投递边界、读 vs 执行、外部群与术语；565 + 205 绿 | `SKILL.md`、`references/{memory,digest,speech,shell,media,cross-workspace}.md`、`dsh-plugin/lib/{prompt,skill-install}.js`、`dsh-plugin/scripts/bundle-skill.mjs`、`dsh-plugin/tests/fixtures/prompt/`、`tests/run_tests.py`、`docs/AGENTS.md`、`README.md`、`docs/specs/archive/0084-SKILL分层与口径治理.md`、`CHANGELOG.md` |
| 2026-12-11 | 跨工作区任务会话（0083，已进 1.0.0）：`workspace_list` / `workspace_open` 两个工具 + IM `【跨工作区待确认】` 确认门 + poller 排除标记；任务会话在目标工作区建、简报交接、`session_send` 回报；只有值守会话能开；不记批准状态、不加 state/路由/配置/载荷；565 + 217 绿、quick gate 通过 | `dsh-plugin/lib/{workspace-tool,index,poller}.js`、`dsh-plugin/tests/{workspace-tool,poller}.test.mjs`、`SKILL.md`、`dsh-plugin/README.md`、`docs/architecture/{01-shape,03-runtime}.md`、`docs/specs/archive/0083-跨工作区任务会话.md`、`docs/decisions/implemented/0024-跨工作区任务会话.md`、`CHANGELOG.md` |
| 2026-12-11 | 工具结果渲染契约修复（0082 补丁）：`im_watch` / `session_list` / `session_send` 的
`output.render` 原先返回字符串，DSH 要求 `ContentBlock[]`，调用时报 `content.some is not a
function`；改为返回文本块并补契约测试；558 + 217 绿、quick gate 通过；宿主重启后真机复测
`session_list` / `session_send`（wake + not_found）通过；插件 README 补「不打断」三件套
（插话 / 子任务 / 跨会话） |
`dsh-plugin/lib/{index,session-link}.js`、`dsh-plugin/tests/tool-render.test.mjs`、`CHANGELOG.md` |
| 2026-12-10 | 审查整改（0081 / 0082 同批）：插话兜底按认领重置计时、纯媒体消息不丢、子任务计数按 `runId` 清干净、保温轮遇真实消息取消、进度卡「已回复」收口不残留、`session_send` 回执区分 `steer` / `wake`、审计 600 权限与限流清理；契约补 turn 事件字段表与会话间投递审计；补 ADR 0023，用户文档 / 架构 / 归档勘误同步；555 + 217 绿、quick gate 通过 | `dsh-plugin/lib/{turns,progress,prompt,session-link}.js`、`dsh-plugin/tests/{turns,progress,session-link}.test.mjs`、`docs/specs/contracts/02-storage.md`、`docs/architecture/{01-shape,02-data,03-runtime}.md`、`docs/decisions/implemented/0023-steer-over-cancel.md`、`README.md`、`SKILL.md`、`dsh-plugin/README.md`、`references/`、`CHANGELOG.md` |
| 2026-12-10 | 跨会话消息（0082，已进 1.0.0）：插件注册 `session_list` / `session_send` 两工具，向同宿主、同一本人的另一个 DSH 会话投递，运行中插到下一步（`agent.steer`）、空闲直接起一轮，来源标「来自另一个 DSH 会话，不是本人指令」；同发送者 60 秒 10 条限流，审计不记正文；只在本人明确要求时用，群里第三方要求先记 P1；547 + 217 绿、quick gate 通过 | `dsh-plugin/lib/{session-link,index}.js`、`dsh-plugin/tests/session-link.test.mjs`、`SKILL.md`、`dsh-plugin/README.md`、`docs/specs/archive/0082-跨会话消息.md`、`CHANGELOG.md` |
| 2026-12-10 | 插话不打断与子任务委派（0081，已进 1.0.0）：在飞轮次收到新消息改 `agent.steer` 插到最近 step 边界、不取消当前 turn；载荷还在 inbox 未消费时撤回旧载荷、与新消息合并重发一次（`steer` / `merge`）；插话 180 秒没进上下文由插件打断当轮并合成重发（`steer_timeout`）；`SKILL.md` 加「长任务默认开子 agent」「插话不是新指令」；子任务在飞时进度卡保活显示「已转交 N 个子任务」；540 + 217 绿、quick gate 通过 | `dsh-plugin/lib/{turns,progress,prompt}.js`、`dsh-plugin/tests/{turns,prompt-rules,prompt-snapshot}.test.mjs`、`dsh-plugin/tests/fixtures/prompt/`、`SKILL.md`、`CHANGELOG.md`、`docs/specs/archive/0081-插话不打断与子任务委派.md`、`scripts/doc_budgets.json` |
| 2026-12-10 | 全自动发出后回显原文（0080，已进 1.0.0）：载荷 auto 行改「发完回显『发给谁 + 原文』」，`SKILL.md` 铁律「发送方式」定格式（多条一段、不缩写、别只说「已发送」），`dsh-plugin/README.md §发送方式` 同步；534 + 217 绿、quick gate 通过 | `dsh-plugin/lib/prompt.js`、`dsh-plugin/tests/turns.test.mjs`、`dsh-plugin/tests/fixtures/prompt/`、`SKILL.md`、`dsh-plugin/README.md`、`CHANGELOG.md`、`docs/specs/archive/0080-发出消息回显会话.md` |
| 2026-12-09 | 对账一轮全覆盖 + 心跳显示（0079，已发布 0.35.0）：慢车道核对去掉每轮 30 个固定上限，改 45 秒预算一轮核完、超出顺延并记 `last_result.deferred`；`publicChat()` 加 `last_msg_at` / `streamed`；面板头部「检查于」取快车道、底栏「慢车道对账 核对 n/targets · 顺延 k」、会话卡「最近消息 / 上次读取」；534 + 217 绿、full gate 通过、构建产物 201144 bytes；publish run 48264956642 成功，npm latest 0.35.0，tag `v0.35.0`，市场索引指向 | `dsh-plugin/lib/{poller,app}.js`、`dsh-plugin/web/panel.js`、`dsh-plugin/lib/client.js`、`dsh-plugin/tests/stream.test.mjs`、`docs/specs/contracts/01-api.md`、`docs/architecture/02-data.md`、`CHANGELOG.md`、`docs/specs/archive/0079-核对全覆盖与心跳.md` |
| 2026-12-09 | 0.34.0 发布（0078 值守分诊不漏点名进版）：探针改为“最近 10 条上下文 + 从 `duty.sweep_epoch` 起的个人 @ 候选”，飞书按本群 `--is-at-me` 搜、钉钉本地裁、企微 window 显式限制；候选前 40 + 余量，`seen_ids` 120 秒重叠去重；游标只在决策落盘后推进，搜索失败不 ignore；首轮把旧 ignore / failed 游标压回 24 小时前；532 测试绿；Trusted Publishing run [48252092600](https://github.com/buger-gif/cyber-im-avatar/actions/runs/48252092600) 成功（3m1s），npm latest 0.34.0，tag `v0.34.0`，市场索引已指向 | `dsh-plugin/lib/{poller,duty,prompt,turns,state}.js`、`dsh-plugin/tests/{poller,prompt-rules}.test.mjs`、`dsh-plugin/tests/fixtures/prompt/`、`dsh-plugin/market/index.json`、`docs/specs/contracts/02-storage.md`、`docs/architecture/02-data.md`、`CHANGELOG.md`、`docs/specs/archive/0078-值守分诊不漏点名.md` |
| 2026-12-08 | 0.32.1 发布（0077 工具开值班绑工作区进版）：Trusted Publishing run [48036471053](https://github.com/buger-gif/cyber-im-avatar/actions/runs/48036471053) 成功（4m4s），npm latest 0.32.1，tag `v0.32.1`，市场索引指向 0.32.1 | `CHANGELOG.md`、`dsh-plugin/package.json`、`dsh-plugin/market/index.json`、`docs/specs/archive/0077-工具开值班绑工作区.md` |
| 2026-12-08 | 工具开值班绑加入工作区（0077，已归档）：`im_watch` 开的首个值守会话改按 `resolveJoinDefault` 绑加入默认工作区（与面板「加入值守」/ IM「启动」/ 自动分诊同序）；已绑定的不覆盖、空串不写绑定 | `dsh-plugin/lib/watch-tool.js`、`dsh-plugin/tests/watch-tool.test.mjs`、`docs/specs/archive/0077-工具开值班绑加入工作区.md`、`CHANGELOG.md` |
| 2026-12-07 | 拉取抖动 + 状态两轮瘦身（0074 / 0075 / 0076，已归档）：流截断时平台游标钉在窗口起点、按会话 `fetchSince` 补拉、`capEpoch` 把会话水位钉回未读起点；state 紧凑 + 省略默认值 + 非值守会话不落 `recent` / `seen` + `.bak` 节流 + 30 天 / 2000 修剪；再只给值守会话留指针、飞书链接存 `position`、基线群存 `group_hash_blob`；副本 2,474,785 B → 392,880 B（chats 470 → 295），往返一致 | `dsh-plugin/lib/{poller,state,im}.js`、`dsh-plugin/tests/{stream,state,poller,im,migrate}.test.mjs`、`docs/specs/contracts/02-storage.md`、`docs/specs/archive/{0074-拉取抖动兜底,0075-状态文件瘦身,0076-值守状态再瘦身}.md`、`CHANGELOG.md` |

## 当前断点

- **1.0.1 已发布（2026-12-11）**：复审修正进 PATCH；不改路由 / state / 配置键，只收紧
  安全口径、防伪与文档。publish run 48740368637（3m23s）成功，npm latest 1.0.1、tag
  `v1.0.1`、市场索引已指向；真机项仍挂账。
- **1.0.0 已发布（2026-12-11）**：0083–0086（跨工作区任务会话 / 回报兜底 / SKILL 分层 /
  跨会话口径）一起进第一个正式版；`/api/*` 路由、`state.json` 字段与配置键进入稳定承诺
  （不兼容改动进 MAJOR）；npm latest / tag `v1.0.0` / 市场索引同批指向；publish run
  48731629311（2m54s）success，真机项仍挂账。
- **0086 已进 1.0.0**：`session_send` 先去掉了「不是本人指令」（与本人转达自相矛盾）；
  1.0.0 发布后按本人要求把尾部说明整个去掉——正文只留首行来源，不追加核实 / 授权说明，
  本人转达的内容直接执行、不再二次确认。`references/shell.md` 同步；投递机制 / 限流 /
  审计不变；576 + 205 绿、quick gate 通过。
- **0085 已进 1.0.0**：跨工作区任务会话的回报兜底——建会话后登记「待回报」，任务会话
  `turn/end` 或建会话 2 小时仍没 `session_send` 回来时，给值守会话发一条
  `【跨工作区任务未回报】`自动提醒；一条登记只提醒一次、投递失败删登记，审计
  `logs/workspace.jsonl` 记 `report_missing` 不记正文；登记只在内存（不写 state），插件重启
  即丢；576 + 205 绿、quick gate 通过；真机挂账。
- **0084 已进 1.0.0**：`SKILL.md` 393→167 行，顶部「场景 → 读哪份」索引，细则拆到
  `references/` 六份（记忆 / 日报 / 发言权 / 跨工作区 / 壳内机制 / 媒体）；删独立形态
  `standalone.md` 与 skill 包脚本安装（仓库旧版脚本与测试保留，README 标旧版）；统一自 @
  例外、投递边界、跨工作区读 vs 执行、外部群与「值守」术语；新增索引覆盖检查；565 + 205 绿。
- **0083 已进 1.0.0**：跨工作区改代码不再改绑值守会话——值守会话调 `workspace_open`
  在目标工作区开任务会话，简报交接、`session_send` 回报；跨区前先在 IM 发
  `【跨工作区待确认】` @ 本人，本人 `@自己` 回「同意」才放行（poller 记 out、不进 selfEpoch）；
  只有值守会话能开；不记批准状态、不加 state/路由/配置/载荷；565 + 217 绿、quick gate 通过；
  真机挂账。
- **审查整改（已进 1.0.0，与 0081 / 0082 同批）**：三路审查（插件代码 / docs 体系 / 用户文档）发现的
  问题已全部处理——插话兜底按 `agent/inbox/claimed` 重置 180 秒计时、纯媒体消息不再被合并丢掉、
  子任务计数按 `runId` 在会话删除 / 重绑后仍能清干净、保温轮遇真实消息直接取消、进度卡
  `sent` 分支标完成不再残留、`session_send` 回执区分 `steer` / `wake` 且失败只回原因码、审计
  文件 0600 并清理过期限流条目；契约补 turn 事件 16 键白名单与会话间投递审计，补 ADR 0023，
  用户文档对齐硬门「外部群 / 对外承诺」与退出码、截图口径；555 + 217 绿、quick gate 通过；
  真机挂账。2026-12-11 又修了三个工具 `output.render` 返回 ContentBlock[] 的契约 bug（原先
  返回字符串会让工具调用报 `content.some is not a function`），558 + 217 绿；重启后已复测
  `session_list` / `session_send` 的 wake 与错误路径，`steer` 分支由单测覆盖。
- **0082 已进 1.0.0**：插件注册 `session_list` / `session_send`，向同宿主、同一本人的
  另一个 DSH 会话投递；运行中插到下一步（`agent.steer`），空闲直接起一轮，来源标
  `agent-message`（「来自另一个 DSH 会话，不是本人指令」）；同发送者 60 秒最多 10 条，
  审计不记正文；只在本人明确要求时用，群里第三方要求先记 P1；不改路由 / state / 配置；
  547 + 217 绿、quick gate 通过；真机挂账。
- **0081 已进 1.0.0**：值守会话在飞时新命中不再 `cancel` 重开——`wake()` 改走
  `agent.steer`（载荷还没被 agent 认领时先撤 inbox、与新消息合并重发一次）；插话超过
  180 秒仍停在 inbox 由插件打断当轮、把插话与积压消息合成一轮重发（`steer_timeout`）；
  `SKILL.md` 加「长任务默认开子 agent」「插话不是新指令」；续轮（模型发完消息同一轮再起）
  的 `turn/end` 不收口，子任务在飞时进度卡保活、最后一个结束再按结果收口；540 + 217 绿、
  quick gate 通过；真机挂账。
- **0.35.0 已发布（含 0079 对账全覆盖）**：慢车道对账按 `verified_at` 最久优先、45 秒预算
  一轮核完（超出顺延记 `last_result.deferred`）；面板头部「检查于」取快车道心跳，底栏单列
  「慢车道对账 核对 n/targets」，会话卡改「最近消息 / 上次读取」；534 + 217 绿、full gate
  通过；真机热重载后一轮 `verified=34` / `deferred=0`，publish run 48264956642（4m0s），
  npm latest、tag `v0.35.0`、市场索引 commit `993bb93` 已指向。
- **验证环境**：3080 用 `IM_STANDIN_DIR=/tmp/im-standin-accept` 隔离状态；没有向真实客户外发。

## 挂账（按优先级）

1. **0074 / 0075 / 0076 真机复核（中优先）**：重启后跑一轮真实截断（停 >10 分钟），确认
   `runtime.streams.feishu.backfilled` +1、`overflow_ok=true`、私聊 @ 不丢、面板显示新字段；state 降到 0.4MB 量级、
   `.bak` 不重拷、飞书消息链接在面板仍可点开。
2. **0081 真机（中优先）**：值守群连发新消息看 `turns.jsonl` 记 `steer` 而非 `cancel`、
   `merge` / `steer_timeout` 按预期出现；长任务确认走 `subagent`、子任务在飞时进度卡显示
   「已转交 N 个子任务」并最终收口。
3. **0082 真机（部分已验，剩一项）**：2026-12-11 重启后已验——两个工具出现在列表、
   `session_list` 含 `running` 过滤、空闲目标 `delivery=wake` 且目标起轮、目标不存在回
   `not_found`、审计新增行；15:02 值守会话向运行中的目标发真实提醒，回执「下一步前插入」，
   目标在本轮内继续——`delivery=steer` 与发送方真实提醒已验；剩：限流回执。
4. **0065 真机复核（中优先）**：①水群 @ 自己后刷 300 条，120 秒内起 turn、载荷含该 @ 且只一次，计数降到个位数；
   ②停进程 10 分钟再启只补最近 10 分钟（`out-of-window` + `seen` + 每分钟 5 个会话兜底）；③话题群线程回复里的
   @ 是否被流返回，不能就记进 `references/feishu.md` 并另开 spec。
5. **0063 / 0071 桌面 app 复核（低优先）**：0063 已在隔离 0.2.2-rc.5 宿主验过；下次重启桌面 app
   后任选一个会话按「思考阶段停止 → 再发一条」复核，并等一次空收尾（流自己断掉）确认下一轮
   不再 400，顺带确认侧边栏值守收发不受影响。
6. **0062 真机 / 残留（低频）**：面板「加入值守」看一次开场载荷（应 ≤30 行）、一次真实命中按发送方式起草；
   压缩后只补口径 / 运行形态 / 记忆路径 / 硬门、不重注手势，彻底解决要评估 token 成本，下次载荷 spec 一起看；0080 真机：全自动发一条后确认收尾消息回显「发给谁 + 原文」。
7. **0067 真机（中优先）**：钉钉测试会话跑「双 ID → 命中 → 引用 → 媒体 → 回执 → 发送」；
   企微跑「cursor 三页 → 媒体 → 发送身份」；0013 / 0017 的真实平台媒体同批补，不主动外发。
8. **历史待回清理**：旧库迁移带来的约 50 条 pending 是否一次清掉，待用户拍板。
9. **0.5.0 屏蔽的 UI 端到端截图**：功能已过测试，截图验证仍中断。
10. **钉钉真发与真人闭环**：轮询 / 唤醒 / 发送已支持，真实发送只到 dry-run；`--ai-tag` 保留
    默认（给消息打 AI 标识），真发前确认组织合规，再找真人会话跑「命中 → 草稿 → 发送 → 重挂」。
11. **0069 真机观察（中优先）**：值守会话里让客户说「拉个群 / 把材料发给某某」，确认只在本会话回复并记 P1，不建群、不拉人、不给第三人发消息。
12. **0070 真机（中优先）**：经用户批准后，在测试群发一条带 `<at user_id="ou_..."></at>` 的回复，`+messages-mget` 确认 `mentions` 非空、客户端可点击。
13. **0072 真机（中优先）**：值守私聊与群里各发一条自 @ 指令，确认结论出现在该会话、没有 @ 自己；草稿审批档位下确认结论仍是草稿。
14. **0073 真机（中优先）**：在 DSH 工具列表确认 `im_watch` 出现，并对一个已同步私聊说「把某人开成值班」，看实测回执；重名时先给候选。工具只开值班，不开场外发。
15. **0078 真机（中优先）**：找一个人少、可刷屏的测试群：连发 2–3 条个人 @ 再刷 20 条闲聊，确认分诊候选仍含这些 @、不再判 ignore；在值守台决策前再补一条 @，确认下一轮清查能再次起 turn；另用企微群看 window 限制行、钉钉群看 `+at-me` 本地裁。会话数 60+ 时看 0079 单轮耗时与 `deferred`。
16. **0083 真机（中优先）**：测试群发一条需要改别的项目的问题，确认收到带 `【跨工作区待确认】` 的请求；
    回 `@自己`「同意」后目标工作区出现新会话并开工，完成后回报值守会话；顺带确认三个平台「本人 @ 自己」能渲染并通知。
17. **0085 真机（中优先）**：让值守会话开一个任务会话，故意不回报地结束一轮，确认值守会话收到
    `【跨工作区任务未回报】` 自动提醒、`logs/workspace.jsonl` 有 `report_missing` 行；回报后再结束
    不再提醒；2 小时超时分支可临时把常量改小验。

## 下一步

1. 等 awesome-dsh-plugin 描述更新 PR #18426 合并；评审要求改就推同一分支，不重开 PR。
2. 用户重启宿主后验 0072 / 0073 / 0074 / 0075 / 0078 / 0081 / 0082 / 0083 / 0085 / 0086 真机项，验完回填「挂账」。
3. 等真实客户消息 / 媒体命中；只观察，不主动给真实客户或会话外的人发消息。
4. 用户确认后清理历史待回；钉钉补真人闭环；补 0.5.0 屏蔽 UI 端到端截图。
5. S3 机制（本地 skill 源优先 bundled、doctor 不校验 hash）待小提交，旧 `dist/` 打包前重建。

## 规则性提醒

- 改路由 / state 字段 / 配置键 → 同 commit 改 `docs/specs/contracts/`，否则测试红。
- spec 先于代码；active 至多 2 项，实现 + 自动测试绿就归档，真机项进挂账。
- 收尾跑 `bash scripts/gate.sh --quick`；发版跑全量。
- 版本号三处一致：`dsh-plugin/package.json`、`CHANGELOG.md` 顶部、git tag。
- 一个 DSH 宿主写 state；别同时开桌面 app 与 3080 值守同一批会话。
- 公开仓库不写真实消息、真实 ID、本机路径与凭据；演练只用合成夹具。