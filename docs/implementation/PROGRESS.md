# PROGRESS — 当前断点

> **新会话第一读取点。** 这份文件只回答三个问题：现在到哪了、什么被挂起了、下一步动哪里。
> 写法见 `docs/AGENTS.md`：活文档，就地改写，不做历史（历史在 `docs/implementation/log/`）。

## 更新时间

2026-12-10（0082 跨会话消息已实现，未发版：插件注册 `session_list` / `session_send` 两工具，向同宿主、同一本人的另一个 DSH 会话投递（运行中插到下一步、空闲起一轮），来源标 `agent-message`；同发送者 60 秒 10 条限流，审计不记正文；547 + 217 绿、quick gate 通过；真机挂账）；2026-12-10（0081 插话不打断与子任务委派已实现，未发版：在飞轮次收新消息改 `agent.steer` 不再取消当前 turn，载荷未被消费时撤回合并重发一次，插话 180 秒没进上下文由插件打断当轮并合成重发；`SKILL.md` 加「长任务默认开子 agent」「插话不是新指令」，子任务在飞时进度卡保活；547 + 217 绿、quick gate 通过；真机挂账）；2026-12-10（0080 全自动回显「发给谁 + 原文」已实现，未发版：534 + 217 绿、quick gate 通过、三类载荷字数仍在预算内；真机待一次全自动发送确认）；2026-12-09（0.35.0 已发布：0079 对账全覆盖上线，真机热重载后一轮 `verified=34` / `deferred=0`，面板「检查于」「慢车道对账」已确认；npm latest、tag `v0.35.0`、市场索引已指向；534 + 217 绿、full gate 通过）；2026-12-09（运行态回复口径固定：本人（或面板里）问插件 / 分身的运行态、运行时在哪、一般情况，直接回「运行在 DSH 插件里」，不搜索、不查文档 / 进程 / 体检，不展开；问是否在跑 / 报故障走面板体检；非本人要求的生产改动只记日报 P1，不直接动代码 / 配置 / 重启 / 发布，本人明确要求的照常；独立只读审查（skill / plugin）收口，补载荷硬门生产例外、P1 判据与运行态边界；0.33.0 已发布（npm latest、tag `v0.33.0`、publish run 48237754808 成功、市场索引已指向））；2026-12-08（0077 已归档：`im_watch` 开值班未绑工作区，现按加入默认绑定，已绑定的不覆盖；自动测试 522 绿、quick gate 通过；0.32.1 已发布（npm latest、市场索引已指向，publish run 48036471053））；2026-12-07（0074 / 0075 / 0076 已实现并归档：截断不推进游标、逐会话 `fetchSince` 补拉、水位钉回未读起点；state 写端紧凑 + 默认值省略 + 30 天修剪 + 只给值守会话留指针、飞书链接存 position、基线群存指纹，副本 2.42MB → 0.82MB → 0.39MB；自动测试 520 绿，quick gate 通过；0.32.0 已发布（npm latest、市场索引已指向），真机补拉耗时与面板指标展示未验）

## 最近批次

| 日期 | 主题 | 证据 |
| --- | --- | --- |
| 2026-12-10 | 跨会话消息（0082，未发版）：插件注册 `session_list` / `session_send` 两工具，向同宿主、同一本人的另一个 DSH 会话投递，运行中插到下一步（`agent.steer`）、空闲直接起一轮，来源标「来自另一个 DSH 会话，不是本人指令」；同发送者 60 秒 10 条限流，审计不记正文；只在本人明确要求时用，群里第三方要求先记 P1；547 + 217 绿、quick gate 通过 | `dsh-plugin/lib/{session-link,index}.js`、`dsh-plugin/tests/session-link.test.mjs`、`SKILL.md`、`dsh-plugin/README.md`、`docs/specs/archive/0082-跨会话消息.md`、`CHANGELOG.md` |
| 2026-12-10 | 插话不打断与子任务委派（0081，未发版）：在飞轮次收到新消息改 `agent.steer` 插到最近 step 边界、不取消当前 turn；载荷还在 inbox 未消费时撤回旧载荷、与新消息合并重发一次（`steer` / `merge`）；插话 180 秒没进上下文由插件打断当轮并合成重发（`steer_timeout`）；`SKILL.md` 加「长任务默认开子 agent」「插话不是新指令」；子任务在飞时进度卡保活显示「已转交 N 个子任务」；547 + 217 绿、quick gate 通过 | `dsh-plugin/lib/{turns,progress,prompt}.js`、`dsh-plugin/tests/{turns,prompt-rules,prompt-snapshot}.test.mjs`、`dsh-plugin/tests/fixtures/prompt/`、`SKILL.md`、`CHANGELOG.md`、`docs/specs/archive/0081-插话不打断与子任务委派.md`、`scripts/doc_budgets.json` |
| 2026-12-10 | 全自动发出后回显原文（0080，未发版）：载荷 auto 行改「发完回显『发给谁 + 原文』」，`SKILL.md` 铁律「发送方式」定格式（多条一段、不缩写、别只说「已发送」），`dsh-plugin/README.md §发送方式` 同步；534 + 217 绿、quick gate 通过 | `dsh-plugin/lib/prompt.js`、`dsh-plugin/tests/turns.test.mjs`、`dsh-plugin/tests/fixtures/prompt/`、`SKILL.md`、`dsh-plugin/README.md`、`CHANGELOG.md`、`docs/specs/archive/0080-发出消息回显会话.md` |
| 2026-12-09 | 对账一轮全覆盖 + 心跳显示（0079，已发布 0.35.0）：慢车道核对去掉每轮 30 个固定上限，改 45 秒预算一轮核完、超出顺延并记 `last_result.deferred`；`publicChat()` 加 `last_msg_at` / `streamed`；面板头部「检查于」取快车道、底栏「慢车道对账 核对 n/targets · 顺延 k」、会话卡「最近消息 / 上次读取」；534 + 217 绿、full gate 通过、构建产物 201144 bytes；publish run 48264956642 成功，npm latest 0.35.0，tag `v0.35.0`，市场索引指向 | `dsh-plugin/lib/{poller,app}.js`、`dsh-plugin/web/panel.js`、`dsh-plugin/lib/client.js`、`dsh-plugin/tests/stream.test.mjs`、`docs/specs/contracts/01-api.md`、`docs/architecture/02-data.md`、`CHANGELOG.md`、`docs/specs/archive/0079-核对全覆盖与心跳.md` |
| 2026-12-09 | 0.34.0 发布（0078 值守分诊不漏点名进版）：探针改为“最近 10 条上下文 + 从 `duty.sweep_epoch` 起的个人 @ 候选”，飞书按本群 `--is-at-me` 搜、钉钉本地裁、企微 window 显式限制；候选前 40 + 余量，`seen_ids` 120 秒重叠去重；游标只在决策落盘后推进，搜索失败不 ignore；首轮把旧 ignore / failed 游标压回 24 小时前；532 测试绿；Trusted Publishing run [48252092600](https://github.com/buger-gif/cyber-im-avatar/actions/runs/48252092600) 成功（3m1s），npm latest 0.34.0，tag `v0.34.0`，市场索引已指向 | `dsh-plugin/lib/{poller,duty,prompt,turns,state}.js`、`dsh-plugin/tests/{poller,prompt-rules}.test.mjs`、`dsh-plugin/tests/fixtures/prompt/`、`dsh-plugin/market/index.json`、`docs/specs/contracts/02-storage.md`、`docs/architecture/02-data.md`、`CHANGELOG.md`、`docs/specs/archive/0078-值守分诊不漏点名.md` |
| 2026-12-09 | 运行态固定回复 + 非本人生产改动只记日报（0.33.0 已发布）：本人（或面板里）问运行态直接回「运行在 DSH 插件里」，不搜索 / 查文档 / 进程 / 体检、不展开，问是否在跑 / 报故障走面板体检；值守会话里的对方（非本人）让改代码 / 配置 / 重启 / 重新发布，只做需求分析、答疑与只读核实，记 §值守日报 P1，不直接动、不发布；本人（载荷标「本人（@自己）」）明确要求的照常；独立只读审查（skill / plugin）收口，补载荷硬门生产例外、P1 判据与运行态边界 | `SKILL.md`、`dsh-plugin/lib/prompt.js`、`dsh-plugin/tests/{prompt-rules,turns}.test.mjs`、`dsh-plugin/tests/fixtures/prompt/`、`dsh-plugin/README.md`、`CHANGELOG.md`、`docs/implementation/log/2026-12-09.md`、`dsh-plugin/market/index.json`、[publish run 48237754808](https://github.com/buger-gif/cyber-im-avatar/actions/runs/48237754808) |
| 2026-12-08 | 0.32.1 发布（0077 工具开值班绑工作区进版）：Trusted Publishing run [48036471053](https://github.com/buger-gif/cyber-im-avatar/actions/runs/48036471053) 成功（4m4s），npm latest 0.32.1，tag `v0.32.1`，市场索引指向 0.32.1 | `CHANGELOG.md`、`dsh-plugin/package.json`、`dsh-plugin/market/index.json`、`docs/specs/archive/0077-工具开值班绑工作区.md` |
| 2026-12-08 | 工具开值班绑加入工作区（0077，已归档）：`im_watch` 开的首个值守会话改按 `resolveJoinDefault` 绑加入默认工作区（与面板「加入值守」/ IM「启动」/ 自动分诊同序）；已绑定的不覆盖、空串不写绑定 | `dsh-plugin/lib/watch-tool.js`、`dsh-plugin/tests/watch-tool.test.mjs`、`docs/specs/archive/0077-工具开值班绑加入工作区.md`、`CHANGELOG.md` |
| 2026-12-07 | 拉取抖动 + 状态两轮瘦身（0074 / 0075 / 0076，已归档）：流截断时平台游标钉在窗口起点、按会话 `fetchSince` 补拉、`capEpoch` 把会话水位钉回未读起点；state 紧凑 + 省略默认值 + 非值守会话不落 `recent` / `seen` + `.bak` 节流 + 30 天 / 2000 修剪；再只给值守会话留指针、飞书链接存 `position`、基线群存 `group_hash_blob`；副本 2,474,785 B → 392,880 B（chats 470 → 295），往返一致 | `dsh-plugin/lib/{poller,state,im}.js`、`dsh-plugin/tests/{stream,state,poller,im,migrate}.test.mjs`、`docs/specs/contracts/02-storage.md`、`docs/specs/archive/{0074-拉取抖动兜底,0075-状态文件瘦身,0076-值守状态再瘦身}.md`、`CHANGELOG.md` |
| 2026-12-07 | 会话内开值班（0073，已归档）：agent 任务里本人说「把某人开成值班」，agent 显式调 `im_watch` 完成；只认本机已同步会话，歧义回候选；发送路径保持原样、不自动改值守；不做自动分诊、不新增发送工具 | `dsh-plugin/lib/{app,turns,turn-log,watch-tool,index}.js`、`dsh-plugin/web/panel.js`、`dsh-plugin/lib/client.js`、`dsh-plugin/tests/{app,turns,watch-tool}.test.mjs`、`docs/specs/contracts/01-api.md`、`SKILL.md`、`dsh-plugin/README.md`、`docs/specs/archive/0073-会话内开值班.md`、`CHANGELOG.md` |
| 2026-12-01 | 0.31.0 发布（0072 指令结论回 IM 进版）：本人从 IM 下的指令，结论按发送方式回到该会话（群里回群），草稿审批仍先留草稿；Trusted Publishing run [46668253467](https://github.com/buger-gif/cyber-im-avatar/actions/runs/46668253467) 成功（4m33s），npm latest 0.31.0，tag `v0.31.0`，市场索引指向 0.31.0 | `CHANGELOG.md`、`dsh-plugin/package.json`、`dsh-plugin/market/index.json`、`docs/specs/archive/0072-指令结论回IM.md` |
| 2026-12-01 | 指令结论回 IM（0072，已归档）：载荷删掉「默认只在本地处理」，本人从 IM 下的指令按发送方式把结论回到那个会话（群里回群）；草稿审批仍是草稿；仍不 @ 本人、不为「收到」发言；ADR 0022 | `dsh-plugin/lib/prompt.js`、`dsh-plugin/tests/{prompt-rules,turns}.test.mjs`、`SKILL.md`、`dsh-plugin/README.md`、`docs/decisions/implemented/0022-指令结论回IM会话.md`、`docs/specs/archive/0072-指令结论回IM.md`、`CHANGELOG.md` |
| 2026-12-01 | 0.30.1 发布（0071 空收尾占位进版）：0063 只认 `interrupted`，流自己断掉按 `completed` 收尾的空 assistant 消息漏网，之后每轮 400；判定放宽到「任何无正文 / tool-call / image 的 assistant 消息」，占位文案改成对两种收尾都成立；Trusted Publishing run [46587280370](https://github.com/buger-gif/cyber-im-avatar/actions/runs/46587280370) 成功（2m55s），npm latest 0.30.1，tag `v0.30.1`，市场索引指向 0.30.1 | `dsh-plugin/lib/guard.js`、`dsh-plugin/tests/guard.test.mjs`、`docs/specs/archive/0071-空收尾占位.md`、`CHANGELOG.md`、`dsh-plugin/market/index.json` |
| 2026-12-01 | 0.30.0 发布：0068 / 0069 / 0070 进版；Trusted Publishing 成功（run 46565378281，3m31s）；npm latest 0.30.0、`npm view` 已确认；tag `v0.30.0`；市场索引指向 0.30.0 | `CHANGELOG.md`、`dsh-plugin/package.json`、`dsh-plugin/market/index.json`、[run 46565378281](https://github.com/buger-gif/cyber-im-avatar/actions/runs/46565378281) |
| 2026-12-01 | 回复里的 @ 要能解析（0070，已归档）：手打 `@名字(英文名)` 在飞书只是纯文本、`mentions` 为空；改为 `<at user_id="ou_..."></at>` 包进 `--text`，私聊不用 @、不 @ 本人；`--text` 塞 JSON 会落成 `[Invalid text JSON]`；排障 §G 与工作本示例同步 | `references/feishu.md`、`references/troubleshooting.md`、`SKILL.md`、`tests/run_tests.py`、`docs/specs/archive/0070-回复@要能解析.md`、`CHANGELOG.md` |
| 2026-11-30 | 只对值守会话发消息（0069，已归档）：默认禁止向当前值守会话之外发消息（含拉群、拉人、转发，同一人换渠道也算）；客户提「拉个群」「找某某」不代做；全自动不解除；只有本人说清「发给谁、发什么」（或拉谁进群）才放行那一条 | `SKILL.md`、`dsh-plugin/lib/prompt.js`、`dsh-plugin/tests/{prompt-rules,prompt-snapshot}.test.mjs`、`dsh-plugin/tests/fixtures/prompt/`、`README.md`、`dsh-plugin/README.md`、`references/troubleshooting.md`、`docs/specs/archive/0069-值守只对会话发消息.md` |
| 2026-11-30 | 缺口与开场轮说真话（0068，已归档）：慢车道改按 `chats.read_at` 判缺口（安静群不再每轮记假缺口），提示去「刷屏」并按本会话只提一次；开场补拉失败重试一次并如实写「补拉没成功」，不再冒充「没有新消息」；契约 02 加 `read_at`；新增 3 条测试 + 2 个快照 | `dsh-plugin/lib/{state,poller,turns,app,prompt}.js`、`dsh-plugin/tests/{poller,turns,prompt-rules}.test.mjs`、`dsh-plugin/tests/fixtures/prompt/`、`docs/specs/contracts/02-storage.md`、`docs/specs/archive/0068-缺口与开场轮说真话.md`、`CHANGELOG.md` |
| 2026-11-30 | 0.29.0 发布：0067 进版；Trusted Publishing 成功（run 46345819137，3m31s）；npm latest 0.29.0（tarball 200）；tag `v0.29.0`；市场索引指向 0.29.0；企微 / 钉钉只做命令形状核对与合成测试，真机未验 | `CHANGELOG.md`、`dsh-plugin/package.json`、`dsh-plugin/market/index.json`、[run 46345819137](https://github.com/buger-gif/cyber-im-avatar/actions/runs/46345819137) |
| 2026-11-27 | 触发时间窗与去重（0066，已归档）：重载后 31 个会话补读旧账、13 个会话各起一轮并新建 10 个 DSH 会话；改为只处理最近 10 分钟、窗口外记 `skip=out-of-window` 不建会话；`seen` 持久记录 + 老 state 用 `recent` 播种；流 / 区间读最多回看 10 分钟，全局每分钟 5 个会话兜底；补 5 组测试 | `dsh-plugin/lib/{poller,state}.js`、`dsh-plugin/web/panel.js`、`dsh-plugin/lib/client.js`、`dsh-plugin/tests/{stream,state}.test.mjs`、契约 02、`docs/specs/archive/0066-触发时间窗与去重.md`、`CHANGELOG.md` |
| 2026-11-27 | 刷屏不漏命中（0065，已归档）：快车道从 30 次逐会话尾部采样改成 1 条账号级消息流（`+messages-search` 按值守会话收窄 + 时间窗 + `has_more`），命中进 `delivered_at` 待投集合、载荷写进会话才落标记；慢车道改为每 10 分钟区间对账补漏（`runtime.stream.missed`）；流截断追加 `@我` 兜底，流失败当轮降级；请求 34→5 次/分钟，触发仍 60 秒；新增 13 条流测试 | `dsh-plugin/lib/{im,poller,state,prompt,turns}.js`、`dsh-plugin/web/panel.js`、`dsh-plugin/lib/client.js`、`dsh-plugin/tests/stream.test.mjs`、契约 02、`docs/architecture/02-data.md §拉取节奏`、`docs/specs/archive/0065-刷屏不漏命中.md`、`CHANGELOG.md` |
| 2026-11-26 | 0.27.1 发布：0064 面板认 DSH 会话进版；Trusted Publishing 成功（run 45780260539，3m23s，版本自检通过）；npm latest 0.27.1；tag `v0.27.1`；市场索引指向 0.27.1 | `CHANGELOG.md`、`dsh-plugin/package.json`、`dsh-plugin/market/index.json`、[run 45780260539](https://github.com/buger-gif/cyber-im-avatar/actions/runs/45780260539) |
| 2026-11-26 | 面板认 DSH 会话（0064，已归档，真机已验）：桌面壳只在启动时取一次 index 注入快照，插件热重载换 token 后已开面板 401；鉴权加 DSH 签名会话（`connection.requestRejection`），token 保留兜底；401 文案去掉 ⌘R；重载后页面未刷新，15:59:38 面板 `/api/status` 走 DSH 会话通过 | `dsh-plugin/lib/panel-auth.js`、`dsh-plugin/lib/index.js`、`dsh-plugin/web/panel.js`、`dsh-plugin/tests/panel-auth.test.mjs`、`docs/specs/archive/0064-面板认DSH会话.md` |
| 2026-11-26 | 0.27.0 发布：0062 载荷瘦身 + 0063 中断收尾保护进版；Trusted Publishing 成功（run 45765790784，2m50s，版本自检通过）；npm latest 0.27.0；tag `v0.27.0`；市场索引指向 0.27.0 | `CHANGELOG.md`、`dsh-plugin/package.json`、`dsh-plugin/market/index.json`、[run 45765790784](https://github.com/buger-gif/cyber-im-avatar/actions/runs/45765790784) |
| 2026-11-26 | 中断收尾保护（0063，已归档，隔离真机已验）：思考阶段停止后只落 reasoning 的 assistant 消息，下一轮会被严格网关 400 卡死；在进程内包 `session.append`，命中时补一个 Markdown 注释形式的占位正文（模型可见、转录不显示），不改事件 / seq / 现有历史；`IM_REASONING_GUARD=0` 可关 | `dsh-plugin/lib/guard.js`、`dsh-plugin/lib/index.js`、`dsh-plugin/tests/guard.test.mjs`、`docs/specs/archive/0063-中断收尾占位.md` |
| 2026-11-25 | 载荷瘦身与防腐（0062，已归档，真机项挂账）：载荷只留事实 / 变化 / 硬门，开场口径 1904 → 706 字；`DELTAS` 口径注册表 + 三个缺口修复；快照 / 预算 / 矩阵测试与 `prompt-stats`；skill 分载到 `references/standalone.md`（532 → 339 行），`AGENTS.md` 加铁律 9 | `dsh-plugin/lib/prompt.js`、`dsh-plugin/lib/turns.js`、`dsh-plugin/tests/{prompt-snapshot,prompt-rules}.test.mjs`、`dsh-plugin/scripts/prompt-stats.mjs`、`SKILL.md`、`references/standalone.md`、`docs/specs/archive/0062-启动载荷瘦身与防腐.md` |
| 2026-11-24 | 0.26.0 发布：0056–0061 进版；Trusted Publishing 成功（run 45343717026，4m39s，版本自检通过）；npm latest 0.26.0（06:57:01Z）；tag `v0.26.0`；市场索引指向 0.26.0；npm / 自托管索引 / awesome 收录三处描述同步 | `CHANGELOG.md`、`dsh-plugin/package.json`、`dsh-plugin/market/index.json`、[run 45343717026](https://github.com/buger-gif/cyber-im-avatar/actions/runs/45343717026)、[awesome PR #18426](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/18426) |
| 2026-11-24 | 进度卡等待期与群聊（0061，已归档，真机已验）：卡片按等待期而非 turn，发信即撤回、面板记 `replied`；连续指令 handoff 同一张卡；开场不建卡；飞书群聊新增默认关闭的独立开关与单群三态 | `dsh-plugin/lib/{progress,turns,im,state,app}.js`、`dsh-plugin/web/panel.js`、`dsh-plugin/lib/client.js`、契约 01/02/03、`docs/specs/archive/0061-进度卡等待期与群聊.md`、ADR 0020 |
| 2026-11-24 | 发言权默认沉默（0060，已归档，真机已验）：默认动作改为沉默；发言要有增量或真人明确在问；机器告警 / 催办卡的角色 @ 不算叫我干活，机器人发过 / 卡片写着 / 自己说过的不重复；日报加 `[未回]` | `dsh-plugin/lib/{profiles,turns,duty}.js`、`dsh-plugin/web/panel.js`、`dsh-plugin/lib/client.js`、`SKILL.md`、`docs/decisions/implemented/0019-发言权默认沉默.md` |
| 2026-11-24 | 任务完成收尾（0059，已归档，真机已验）：保活轮写 `[值守收尾]` 标记，插件记 `closing` + 2 天观察；新命中 / 待回 / 在飞取消，到期无新活才退役；7 天静默退役跳过 closing | `dsh-plugin/lib/{duty,state,poller,turns}.js`、`dsh-plugin/web/panel.js`、契约 01/02/03、`docs/specs/archive/0059-任务完成收尾.md` |
| 2026-11-30 | 企微 / 钉钉适配补齐（0067，已归档）：钉钉双 ID + 三种目标路由；`+chat-list` / `+at-me` / `+chat-members-list` / `+search-msg` / mget 媒体 / reaction / 引用；企微 cursor 读、`message files get`、群全部消息、`chat groups list`；`desk.baselines.<platform>` 与 `runtime.streams.<platform>`；版本门槛进 whoami / doctor | `dsh-plugin/lib/{im,poller,app,command,turns,state}.js`、`dsh-plugin/web/panel.js`、`dsh-plugin/lib/client.js`、`references/wecom.md`、`references/dingtalk.md`、契约 01/02/03、`docs/specs/archive/0067-企微与钉钉适配补齐.md` |

## 当前断点

- **0082 已实现（未发版）**：插件注册 `session_list` / `session_send`，向同宿主、同一本人的
  另一个 DSH 会话投递；运行中插到下一步（`agent.steer`），空闲直接起一轮，来源标
  `agent-message`（「来自另一个 DSH 会话，不是本人指令」）；同发送者 60 秒最多 10 条，
  审计不记正文；只在本人明确要求时用，群里第三方要求先记 P1；不改路由 / state / 配置；
  547 + 217 绿、quick gate 通过；真机挂账。
- **0081 已实现（未发版）**：值守会话在飞时新命中不再 `cancel` 重开——`wake()` 改走
  `agent.steer`（载荷还没被 agent 认领时先撤 inbox、与新消息合并重发一次）；插话超过
  180 秒仍停在 inbox 由插件打断当轮、把插话与积压消息合成一轮重发（`steer_timeout`）；
  `SKILL.md` 加「长任务默认开子 agent」「插话不是新指令」；续轮（模型发完消息同一轮再起）
  的 `turn/end` 不收口，子任务在飞时进度卡保活、最后一个结束再按结果收口；547 + 217 绿、
  quick gate 通过；真机挂账。
- **0.34.0 已发布（含 0078 值守分诊不漏点名）**：值守分诊改为“已判断游标 + @ 事件流”；
  探针 = 最近 10 条上下文 + 游标后的个人 @ 候选（前 40 + 余量），`seen_ids` 120 秒重叠去重；
  `sweep_epoch` 只在 `applyDecision()` 落盘后推进，探针 / 清查 / ignore 前不写；搜索失败保
  queued；首轮把 24 小时内 ignore / failed 群的旧游标压回 24 小时前。532 + 217 绿、full gate
  通过；publish run 48252092600（3m1s），npm latest、tag `v0.34.0`、市场索引已指向；真实飞书群 / 企微窗口 / 钉钉真机挂账。
- **0079 已验收（0.35.0）**：慢车道对账不再每轮只核 30 个，改按 `verified_at` 最久优先、45 秒预算一轮核完（超出顺延记 `last_result.deferred`）；面板头部「检查于」取快车道心跳，底栏单列「慢车道对账 核对 n/targets」，会话卡改「最近消息 / 上次读取」；534 + 217 绿、full gate 通过；真机热重载后一轮 `verified=34` / `deferred=0`，publish run 48264956642（4m0s），npm latest、tag `v0.35.0`、市场索引 commit `993bb93` 已指向。
- **0074 / 0075 / 0076 已归档（已验收）**：截断不推进游标、逐会话 `fetchSince` 补拉、`capEpoch` 钉回未读水位；state 两轮瘦身（省略默认值、非值守不落 `recent` / `seen`、`.bak` 节流、30 天 / 2000 修剪、只给值守会话留指针、飞书链接存 position、基线群存指纹）。520 + 217 绿、quick gate 通过、副本 2.42MB → 0.39MB；真机挂账。
- **0073 已归档（已验收）**：agent 会话里显式调 `im_watch` 开值班，发送不自动改值守；
  `already` 与 `trigger` 已落；512 绿，quick gate 通过，宿主重启后生效，真机工具注册挂账。
- **0072 已归档（已验收）**：本人从 IM 下的指令，结论按发送方式回到指令所在的 IM 会话（私聊回私聊、
  群里回群）；载荷删掉「默认只在本地处理」，仍不 @ 本人自己、不为「收到」发言；502 绿，宿主重启后生效，真机挂账。
- **验证环境**：3080 用 `IM_STANDIN_DIR=/tmp/im-standin-accept` 隔离状态；没有向真实客户外发。

## 挂账（按优先级）

1. **0074 / 0075 / 0076 真机复核（中优先）**：重启后跑一轮真实截断（停 >10 分钟），确认
   `runtime.streams.feishu.backfilled` +1、`overflow_ok=true`、私聊 @ 不丢、面板显示新字段；state 降到 0.4MB 量级、
   `.bak` 不重拷、飞书消息链接在面板仍可点开。
2. **0081 真机（中优先）**：值守群连发新消息看 `turns.jsonl` 记 `steer` 而非 `cancel`（`reason=wake` 应归零）、
   插话 180 秒兜底；长任务确认走 `subagent`、子任务在飞时进度卡显示「已转交 N 个子任务」并最终收口。
3. **0082 真机（中优先）**：宿主重启后确认工具列表出现 `session_list` / `session_send`；
   值守会话向另一个会话发一条提醒，确认目标忙时插到下一步、空闲时起一轮、来源显示
   「来自另一个 DSH 会话，不是本人指令」；确认 `session/agent-busy` 与限流回执符合预期。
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

## 下一步

1. 等 awesome-dsh-plugin 描述更新 PR #18426 合并；评审要求改就推同一分支，不重开 PR。
3. 等真实客户消息 / 媒体命中；只观察，不主动给真实客户或会话外的人发消息。
4. 用户确认后清理历史待回；钉钉补真人闭环；补 0.5.0 屏蔽 UI 端到端截图。
5. 0072 / 0073 / 0074 / 0075 / 0078 真机等用户重启宿主后验；0.34.0 已按 runbook 发版并把 `prompt-stats` 读数抄进当日 log；S3 机制（本地 skill 源优先 bundled、doctor 不校验 hash）待小提交，旧 `dist/` 打包前重建。

## 规则性提醒

- 改路由 / state 字段 / 配置键 → 同 commit 改 `docs/specs/contracts/`，否则测试红。
- spec 先于代码；active 至多 2 项，实现 + 自动测试绿就归档，真机项进挂账。
- 收尾跑 `bash scripts/gate.sh --quick`；发版跑全量。
- 版本号三处一致：`dsh-plugin/package.json`、`CHANGELOG.md` 顶部、git tag。
- 一个 DSH 宿主写 state；别同时开桌面 app 与 3080 值守同一批会话。
- 公开仓库不写真实消息、真实 ID、本机路径与凭据；演练只用合成夹具。
