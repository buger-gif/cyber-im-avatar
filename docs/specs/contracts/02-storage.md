# 契约 02 · 存储

> **冻结契约**。字段集合由 `tests/test_docs.py` 拿真实 `State` 归一化出来的对象逐键对账。
> 加字段、删字段、改语义都要同 commit 改这里。
>
> 位置：`~/.im-standin/state.json`（一个文件，0600；目录 0700）。
> 原子写：临时文件 + rename，保留 `state.json.bak`。一个 DSH 宿主进程写，不加跨进程锁。
> 不建 SQLite、不存发送历史、不存完整消息历史。

## 顶层

| 键 | 类型 | 说明 |
| --- | --- | --- |
| version | number | 状态格式版本，当前 2；1→2 时把存量私聊的 `wake_mode` 从 `mention` 迁到 `all`（当时的真实行为），只迁一次 |
| config | object | 见契约 03 |
| paused | bool | 暂停定时轮询（不影响在飞 turn） |
| runtime | object | `cycles` / `last_cycle_at` / `last_cycle_ms` / `last_result` / `streams` / `stream`；给体检页显示。`streams.<platform>` = `since`（该平台账号流游标）/ `at` / `ok` / `error` / `scanned` / `matched` / `truncated_at` / `missed` / `backfilled`（累计补拉条数）/ `overflow_ok`（最近一次截断补拉是否完整，`null`=还没发生）；`stream` 是飞书旧别名，首次写入时同步。完整读完游标推进到本轮窗口终点，截断时钉在窗口起点（窗口固定回看 120 秒、最长 10 分钟）；`truncated_at` 之后的漏读由逐会话 `fetchSince` 补拉，慢车道再对账 |
| desk | object | 值守台的全局状态；见「desk 对象」 |
| chats | object | `"<platform>:<chat_id>"` → 会话对象 |
| memory_injection | object | 按 DSH 会话 ID 记录自动注入的送达核查与相关人授权；只存资源键、人物 ID 和哈希，不存正文或路径；见「memory_injection 账本」 |

## chats 里的会话对象

| 键 | 类型 | 说明 |
| --- | --- | --- |
| platform | string | `feishu` / `wecom` / `dingtalk` |
| chat_id | string | 平台会话 ID；单聊可能是对方 userid |
| name | string | 展示名；服务对象重名时自动加 ` (2)` 后缀，保证面板按名字保存画像不串对象 |
| kind | string | `p2p` / `group` |
| target | bool | 1=服务对象（有画像文件）；加入值守即置 true |
| watching | bool | 1=值守：新消息唤醒 agent |
| blocked | bool | 1=屏蔽：不拉、不进收件箱、不计未读；本人 @ 自己 + 启动关键词会解除屏蔽并照常启动（spec 0103） |
| blocked_at | number | 屏蔽时刻（epoch 秒）；取消屏蔽或自 @ 启动解除归 0 |
| timer | number | 定时拉：-1 明确不拉 / 0 跟随默认 / 1 强制拉；群默认 -1 |
| wake_mode | string | 关注程度：`mention`=只有 @ 我唤醒（群默认；私聊=只认 @，其它消息记知会）/ `all`=全部消息都唤醒（群里非 @ 也进批次、只看不回；私聊默认，等于每条都唤醒）。用户的选择，不随 `watching` 清零：切「不盯」（`timer=-1`）时保留，下次开启 / 重新加入值守沿用 |
| send_mode | string | 值班单点发送方式：`""`=还没设过，首次加入值守时固化为当时的 `config.send_mode_default`；`draft`=草稿审批 / `auto`=全自动。显式值不随全局默认变化。存量已值守会话加载时按旧全局值/默认值补齐；未值守会话留空 |
| progress_card | bool/null | 进度卡单点覆盖：`null`=跟随对应全局键（p2p 用 `config.dsh.progress_card`，group 用 `config.dsh.progress_card_group`）；`true`=这个会话开；`false`=这个会话关。飞书 p2p / group 都适用；非飞书忽略（spec 0061） |
| progress | object | 最近一张进度卡：`msg_id` / `turn_id` / `state`（`""`/`running`/`replied`/`done`/`failed`/`cancelled`）/ `created_at` / `updated_at` / `last_error` / `counts`（查资料/改文件/执行操作/并行处理累计）/ `ids`（最近 5 个卡片消息 ID，轮询器据此排除本人消息）。`replied` 表示本等待期已看到本人发信并撤回卡片（撤回失败时留一张「已回复」卡）；老 state 缺省为空对象 |
| last_wake_at | number | 上一次成功唤醒的墙钟时刻（epoch 秒）；群的 `all` 模式用它做合并窗口，失败不写 |
| workspace | string | 显式绑定的工作区路径；空=未绑定，turn 跟随 DSH 默认工作区 |
| dsh_session | string | 这通会话在 DSH 里的 session id；空=还没跑过 |
| session_turns | number | 当前 dsh_session 上累计跑完的 turn 数；换会话时归 0 |
| session_bound_at | number | 当前 dsh_session 的绑定时刻；换会话时重置 |
| last_epoch | number | 水位：已处理到的最新消息 epoch；无 `last_msg_id` 时新消息必须严格大于它才算 batch |
| last_ts | string | 最后一条消息的平台时间戳（原样字符串） |
| last_msg_id | string | 水位：已处理到的最新消息 ID；有它就按 ID 收口（同秒多条不漏），掉落拉取窗口时回退 `last_epoch` |
| last_sync | number | 最后一次成功同步时刻（也用于 20 秒冷却） |
| last_error | string | 最后一次错误（成功时清空） |
| last_turn | object | `ok` / `reason` / `at`；重启时未完成的 turn 记为 `restarted` |
| wake | object | `at` / `failed` / `turn_id` / `active`；失败的下一轮重试，成功但未回复不重喊 |
| added_at | number | 入库时刻 |
| duty | object | 值守分诊记录；见「duty 对象」 |
| recent | array | 最近消息指针，最新在前。上下文只留最新 10 条，但**未投递的命中**一直保住（硬上限 50），避免突发时把还没给 agent 的 @ 挤掉；字段见下 |
| prompt_session | string | 已消费过唤醒载荷的 DSH session id；用于判断首轮是否带完整上下文（`/cyber-im-avatar`、chat_id、运行形态、画像路径），之后只追加消息行 |
| last_warm_at | number | 最近一次保温轮的墙钟时刻（epoch 秒）；每段连续闲置最多写一次，失败也写，`0` = 没跑过或刚换过会话。不推进闲置时钟 |
| last_warm_ok | bool/null | 最近一次保温轮结果；null = 没跑过或刚换过会话，失败不覆盖 `last_error` |
| last_reset | object | `at` / `reason`；reason = `idle`（保温一次后第二个周期仍无新消息）/ `manual` / `workspace` / `missing`；`at=0` 表示没重开过 |
| command | object | 最近一次「本人 @ 自己 + 启动关键词」的处理结果；见「command 对象」 |
| poll_since | number | 时间窗读游标（epoch 秒，0=还没基线）：区间读从它开始，最多回看 10 分钟；成功读全才推进到 now，失败不动；不完整时压回最早未读（`oldest` 或本轮窗口起点）并记 `gap`（spec 0065 / 0074） |
| verified_at | number | 最近一次慢车道对账（区间完整读）成功的时刻；0=还没对过账 |
| read_at | number | 最近一次**成功读完一个窗口**的时刻（epoch 秒，0=还没读过）：轮询 / 账号流 / 对账 / 降级共享，fetch 报错的分支不写；缺口判定用它而不是 `poll_since`；老数据用 `last_sync` 播种（spec 0068） |
| seen | array | 最近 200 个见过的 `msg_id`（最新在前），即「触发过的消息」记录：流与对账重读、重载后播种都靠它去重；老 state 用 `recent` 的 ID 播种（长度 50 → 200 见 spec 0093） |
| gap | object/null | 最近一次没读全的区间：`at`（发现时刻）/ `from` / `to`（epoch 秒）/ `source`（当前只有 `backlog`：上次成功读已早于窗口下界 2 分钟以上，只回看 10 分钟）；平台不返回条数，所以不记数量；提示只发一次，按本会话 `last_turn` 判（spec 0068） |
| session_pinned | bool | 这通值守是否固定到已有 DSH 会话，缺省 `false`；`true` 时 `dsh_session` 必须非空，读取时 `dsh_session` 为空则归一为 `false`。固定态不跑保温、不因闲置 / 丢失 / 工作区变化被换会话，也不自动退役或收尾（spec 0099） |

## command 对象

| 键 | 类型 | 说明 |
| --- | --- | --- |
| at | number | 处理这条启动指令的时刻（epoch 秒）；0=没触发过 |
| keyword | string | 当时命中的关键词（最多 20 字）；空=没触发过 |
| msg_id | string | 最近处理过的启动指令消息 ID；同 ID 幂等，不重复启动 |
| result | string | `""` / `starting` / `started` / `already` / `blocked` / `failed`；`already`=已有值班或正在启动，没有新建第二个；`starting` 进程重启后清空以便重试；`blocked` 只存在于旧数据，现在自 @ 启动会解除屏蔽不再产出 |
| reason | string | 单行结果原因，≤160 字；不含消息正文 |
| reply | object | 最近一次启动回执（spec 0048）：`at` / `ok` / `msg_id` / `error`；`at=0`=没发过，`ok`=最后一次是否成功，`error` 单行 ≤160 字。只在 `result=started` 时写 |

老 state 缺该字段时补 `{at:0, keyword:"", msg_id:"", result:"", reason:"", reply:{at:0, ok:false, msg_id:"", error:""}}`，不升 `STATE_VERSION`。
启动失败不回滚 `watching`；下一次新消息仍可照常唤醒。`starting` 在进程重启加载时清成空结果并清空
`msg_id`，下一轮扫描 / 新消息可以重试。
启动指令遇到 `blocked` 时先清 `blocked` / `blocked_at` 再照常启动；启动失败不回滚这次解除屏蔽。

## duty 对象

| 键 | 类型 | 说明 |
| --- | --- | --- |
| state | string | `none` / `queued` / `triaging` / `watch` / `trial` / `reviewing` / `ignore` / `failed` / `retired` / `closing` |
| trigger | string | `added` / `mentioned` / `manual` / `review` / `sweep` / `warm`；空=没进过事件 |
| event_id | string | 当前事件 ID；决策文件用 |
| event_at | number | 事件入队时刻 |
| triaged_at | number | 最近一次非复核分诊开始时刻；配额按今天计数；复核不写 |
| decided_at | number | 最近一次判断完成时刻 |
| by | string | `agent` / `user` / `system` |
| reason | string | 单行理由，≤160 字 |
| confidence | number | 0–1 |
| review_at | number | trial 到期复核时刻；0=非试用 |
| attempts | number | 自动启动次数；≥2 记 failed |
| error | string | 最近失败原因（`no_decision` / `invalid` / `group_too_large` / `member_unknown` …） |
| sweep_epoch | number | 已判断游标：最后一条进入值守台判断、并已被决策消费的候选 @ 时间（epoch 秒）；0=还没消费过。只由 `duty.applyDecision()` 在决策落盘后推进，探针 / 清查 / ignore 前的路径不得写；清理记录时保留 |
| seen_ids | array | 最近 100 个已进入判断的候选 `msg_id`；用于游标前 120 秒重叠窗去重（spec 0078）。默认 `[]`，清理记录时保留 |
| member_count | number | 最近一次实时查询到的群成员数（只数人）；0=未知/查询失败；自动分诊每次判断前刷新，旧值不参与自动放行；清理记录时保留 |
| last_hit_at | number | 最近一次「命中」的消息时间（epoch 秒）：私聊来信、个人 @、或全量模式的群消息；本人消息 / 群里的非 @ 闲聊不算。0=还没有命中。自动退役用它起算，老 state 缺省 0 |
| close_at | number | 任务完成收尾的观察截止时刻（epoch 秒）；只有 `state=closing` 有意义，0=没有收尾 |

`retired` 是自动退役：`watching=false`、`timer=-1`、`by=system`，`decided_at` 为退役时刻，
`reason` 说明「N 天没有新的命中」或「任务已完成，N 天无新活」。不清 `target` / `recent` /
`dsh_session` / 记忆文件；群的新个人 @ 可重新分诊，私聊需用户重新加入。`record_keep_days` 只清
`ignore` / `failed`，不自动清 `retired`。

`closing` 是保活轮判断「任务已完成」后的观察态：`by=agent`、`trigger=warm`、`close_at=now+close_after_days`。
观察期内任何新命中 / 待回 / 在飞 / 手动操作回到 `watch` 并清 `close_at`；到期没有新活转 `retired`。

## desk 对象

| 键 | 类型 | 说明 |
| --- | --- | --- |
| workspace | string | 固定 `<state.dir>/duty/`；私有工作区，不注册到 DSH |
| dsh_session | string | 值守台会话 id；空=还没开 |
| session_bound_at | number | 当前值守台会话绑定时刻 |
| session_turns | number | 当前值守台会话累计的插件 turn 数 |
| prompt_session | string | 已消费过值守台载荷的 session id（预留） |
| last_turn | object | `ok` / `reason` / `at` |
| last_error | string | 最近一次值守台启动/判断错误 |
| baseline_at | number | 第一次成功刷会话列表的时刻；之前已在的群=存量，不分诊/不清查 |
| full_baseline_at | number | 第一次**完整**登记群列表的时刻；0=还需要一次完整分页（0.18.0 升级补全） |
| baseline_group_ids | array | 飞书完整基线里的群 ID 集合（最多 10000）；日常刷新命中这些 ID 的旧群不再建行/排队。写端已不再落盘（与 `baselines.feishu.group_ids` 重复，spec 0075），读端仍兼容旧文件 |
| baselines | object | 分平台完整基线：`<platform>` → `{at, full_at, group_ids}`；飞书首次加载从旧 `baseline_at/full_baseline_at/baseline_group_ids` 迁移，钉钉 / 企微各跑各的，不能互相冒充。写端（spec 0076）把 `group_ids` 折成 `group_hash_blob`（每群 `sha256` 前 8 字节拼接后的 base64）与 `group_count`；读端两种形态都认，成员判定看指纹 |
| last_sweep_at | number | 上一次 @ 清查时刻 |
| cursor_v2_at | number | 0078 一次性游标修复标记；0=未修复，首轮清查把旧 ignore/failed 群的 `sweep_epoch` 压回 24h floor 后置为当前时刻 |

## recent 里的一条消息

| 键 | 类型 | 说明 |
| --- | --- | --- |
| msg_id | string | 平台消息 ID；企微无 ID 时是复合指纹 |
| sender_id | string | 发送者 ID |
| sender_name | string | 发送者展示名 |
| content | string | 正文；仅 `new` / `opened` 的非 `out` 消息、以及 `skip="out-of-window"` 的过期行保留，其余为空（群里非 @ 的 `fyi`、私聊只认 @ 时的闲聊都恒为 `ignored`，实际不会多存；过期行保留正文是为了面板可人工补投，spec 0094）|
| ts | string | 平台时间戳原样 |
| ts_epoch | number | 归一 epoch |
| kind | string | `dm` / `mention` / `fyi` / `out` / `cmd`（`service` 仅存量数据）；私聊只认 @ 时，非 @ 消息记 `fyi`，被 @ 的仍记 `dm`；`cmd` = 本人 @ 自己（私聊或群聊）、对替身说的话（进批次唤醒，但不算待回），其它自己发的仍记 `out` |
| state | string | `new` / `opened` / `replied` / `ignored`；`cmd` 非 baseline 时记 `new`（进批次，但不进 `isPendingMessage`） |
| skip | string | 没进唤醒批次的原因码，只在真的没叫醒时写：`baseline`（首次基线）/ `no-mention`（关注程度只盯 @我，这条没 @ 到本人）/ `you-replied`（这条之后本人自己发过话，视为已处理）/ `out-of-window`（发现时已超出触发窗，正文保留、可人工补投）；进批次的行为空串，老数据缺省为空串 |
| msg_type | string | 平台消息类型（`text` / `image` / `file` / `post` …）；老数据缺省为空 |
| app_link | string | 平台提供的“在 IM 客户端打开”链接（飞书 `message_app_link`）；没有为空。写端（spec 0076）飞书只存链接里的 `position` 为 `app_pos`，读回按 `platform + chat_id` 重建完整链接；非飞书平台原样保留 |
| media_id | string | 平台结构化媒体键（企微 `media_id`；飞书从 content 解析出的 `img_`/`file_` key，多个逗号分隔） |
| media_paths | array | 插件下载后的本地绝对路径；只在命中唤醒时写入，清理失效文件时回写 |
| reply_to | string | 这条消息引用的原消息 ID（飞书 `reply_to`）；空串=没有引用或平台不提供（spec 0053）；与 `content` 同生命周期，正文清空时一起清空 |
| quote | object/null | 被引用的原消息：`msg_id` / `sender_id` / `sender_name` / `content` / `ts` / `msg_type`（正文截 800 字）；取不到为 null。与 `content` 同生命周期，正文清空时它一起清空 |
| delivered_at | number | 投递时刻（epoch 秒，0=还没交给 agent）。载荷写进 DSH 会话后才落标记，失败不写、下一轮重试；`recent` 淘汰只保护 `delivered_at=0` 的命中 |
| missed_at | number | 被判定 `out-of-window` 的时刻（epoch 秒，spec 0094）；只在过期行上写，其余缺省不写 |

老 state 缺字段按默认补：`last_msg_id` 为空串，`msg_type` / `app_link` / `media_id` / `reply_to`
为空串，`media_paths` 为空数组，`quote` / `gap` 为 null，`last_reset` 为 `{at:0, reason:""}`，
`last_warm_at` / `verified_at` / `poll_since` / `delivered_at` / `missed_at` 为 0，`seen` 为空数组；不改变存量
会话行为。老字段 `last_wake_epoch` 读进来直接丢弃，不需要迁移脚本。

待回口径：`dm` / `mention` / `service`，以及 `wake_mode="all"` 群里的 `fyi`；`isPendingMessage()` 一处定义，`pendingCount` / `pendingMessages` / `counts()` 共用。

正文清理：`setMessageState(..., replied|ignored)`、`markEarlierReplied()`、`chatBlock()`、
`ignoreUnwatched()` 都会把 `content` 置空。指针行不按时间删除——消息再次进入拉取窗口时还要靠
`msg_id` 去重；超过 10 条只留最新 10 条（未投递的命中除外），更早的正文去平台在线查。

## memory_injection 账本

用于自动注入去重与 `im_memory` 的授权，不含原文、消息或绝对路径。每个 DSH 会话 ID 对应一条
记录，按最近使用顺序保留最多 64 条；加载时只保留白名单形状，非法项丢弃。旧 state 缺该字段按
`{}` 读取，无需迁移。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `v` | number | 固定为 1 |
| `chat` | string | 绑定的 `"<platform>:<chat_id>"`；与当前绑定不符时记录不授权、不用于去重 |
| `keys` | array | 最近候选资源的稳定键（`book:<platform>:<chat_id>` / `person:<platform>:<person_id>`）与顺序，最多 64；压缩后据此重读补发 |
| `delivered` | object | 资源键 → 64 位小写十六进制 SHA-256 裸哈希；只记已被 projection 或 post-commit `user/message` 确认的完整注入节，加载时最多保留 256 项 |
| `written` | object | 同样的资源键 → 哈希；本会话 `im_memory` 刚写入的同内容暂不回注，加载时最多保留 256 项 |
| `people` | array | 本会话真实出现过或已注入的人物 ID，最多 50 个，去重并按出现顺序；用于群 `im_memory` 的 `person` 授权 |

哈希对应宿主快照 `source.sections[].text`（题头＋原文）的 UTF-8；`delivered` / `written` 只存裸
hex，工具返回值才加 `sha256:` 前缀。注入排队、`inbox/inserted`、`inbox/claimed` 都不写
`delivered`；成功压缩清空该会话的 `delivered` / `written`，保留 `keys` / `people` 后按投影重判。

## 画像文件

不在 `state.json` 里；目录 700、文件 600，临时文件 + rename；每份上限 12KB（超限拒绝不截断）。
人物档案 `profiles/people/<platform>/<person_id>.md`：人物级评价（身份与角色 / 沟通偏好 / 在意与忌讳 / 历史结论），跨会话复用；**单聊的记忆只有这一份**，只在这条私聊成立的备注用「私聊：」开头写进对应小节。会话工作本 `profiles/<platform>/<chat_id>.md`：**仅群使用**——这个会话是什么 / 群内工作要求 / 成员与角色（只留人物档案指针）/ 本会话结论与待办。
`person_id` 取平台消息发送者 ID（飞书 `open_id`、企微 `userid`、钉钉 `senderId`），空 ID 不建档、不用显示名；文件名 sanitize 为非法连续段替 `_`、去首尾 `._-`、前 80 字符，`dsh-plugin/lib/profiles.js` 与 `scripts/bootstrap.py` 双实现靠 golden 向量对齐。
单聊人物 ID 优先取最近一条非本人消息的 `sender_id`，无消息时按平台形态用 `chat_id` 兜底（飞书 `ou_` / 企微单聊＝`userid`）；钉钉推不出就退回会话工作本。旧私聊工作本首次被面板/值守碰到时**整文件搬进**人物档案路径（排他复制成功后删旧文件，不改写、不拆段、不覆盖已有档案）；人物档案已存在则旧文件保留，载荷给「旧私聊工作本（待并入）」与 `.history.md` 目标，由 agent 合并归档。
`forget` 只删旧工作本与会话状态，人物档案跨会话保留（只能显式 `DELETE /api/persons`）；旧四段群画像由 agent 首次处理该会话时懒迁移，旧全文先归档到 `<工作本>.history.md`；`env.json` 只读，不存画像正文与人物索引。

## turn 事件日志

`logs/turns.jsonl`（目录 700、文件 600）：JSON Lines，一个事件一行；`ts` 与 `event` 每行必有，
其余字段按事件取用，白名单只有下表这些——表外的键在写端直接丢弃：

| 键 | 类型 | 含义 / 出现的事件 |
| --- | --- | --- |
| `ts` | number | 事件时刻（epoch 秒，0.1 秒精度） |
| `event` | string | 事件名（唤醒 / 打断 / 插话 / 结束等，见 `docs/architecture/03-runtime.md §日志与排障入口`） |
| `platform` | string | `feishu` / `wecom` / `dingtalk`；值守台轮次为 `desk` |
| `chat_id` | string | 会话 ID |
| `turn_id` | string | 本轮 turn ID（插件起轮时生成的随机 UUID；外来轮次为空串） |
| `owner` | string | 轮次归属：`plugin`（插件起的轮）/ `foreign`（人 / goal / 定时任务在面板里起的轮） |
| `reason` | string | 取消 / 失败 / 收口原因 |
| `trigger` | string | 唤醒原因（`open` 事件）；如 `join` / `command` / `duty` / `manual` |
| `count` | number | 本条事件涉及的条数（起轮载荷 / 合并 / 插话 / 在飞子任务数） |
| `interrupted` | boolean | 本轮是否走了打断路径 |
| `first_turn` | boolean | 是否该会话的首轮载荷 |
| `wait_ms` | number | 载荷从起轮到被 agent 认领的等待（毫秒，`prompt_seen`） |
| `ms` | number | 本轮耗时（毫秒，`turn_end` / `warm_end`） |
| `ok` | boolean | 本轮结果（收口事件） |
| `adopted` | boolean | 载荷是否被 agent 认领（`prompt_seen`） |
| `state` | string | 保温态（`warm` 事件，值 `warm`） |

**不写正文、发送者与聊天名**。超过 512 KiB 轮转为 `turns.1.jsonl`（只留一份旧的）；
写失败只降级。面板 `/api/logs` 的 `events` 读它。

## 会话间投递审计

`logs/session-link.jsonl`（目录 700、文件 600）：JSON Lines，每次**成功**投递一行；字段只有
`at` / `senderSessionId` / `targetSessionId` / `label` / `chars`，**不写正文**。`at` 是 ISO
时间；`label` 是发送方显示名（可空，去换行、截 40 字）；`chars` 是正文长度。投递失败不记；
审计写失败不影响投递。**无轮转**（当前每次调用一行，出现积压再补按大小轮转）。

## 跨工作区任务审计

`logs/workspace.jsonl`（目录 700、文件 600）：JSON Lines，**无轮转**。`workspace_open` 每次
调用（成功与确定性拒绝都记）一行；任务会话没回报、插件补提醒时再记一行
`event: "report_missing"`。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `at` | string | ISO 时间 |
| `event` | string | 仅兜底提醒行：`report_missing` |
| `sender_session_id` | string | 调用方会话 id（IM 值守或普通 DSH 会话；`workspace_open` 行） |
| `duty_session_id` | string | 发起会话 id，与上一行同人（兜底提醒行；字段名沿用旧称） |
| `workspace_query` | string | 工作区参数原文（`workspace_open` 行） |
| `workspace_id` / `workspace_path` | string | 解析出的工作区；解析失败只留 `workspace_path` |
| `target_session_id` | string | 新建的任务会话 id（失败时为空） |
| `chars` | number | 简报字数 |
| `cross_workspace` | boolean | 目标路径是否不同于调用方 cwd |
| `delivery` | string | `steer` / `wake`（成功行） |
| `trigger` | string | 兜底提醒触发：`turn_end` / `timeout` |
| `turn_kind` | string | 触发提醒那一轮的结束原因（`completed` / `error` / …） |
| `ok` | boolean | 本次操作是否成功 |
| `reason` / `detail` | string | 失败原因码 / 截断后的宿主错误（成功为空） |

**不写简报正文、不写提醒正文**；审计写失败不影响建会话与提醒。

## 迁移规矩

`node scripts/migrate-state.mjs` 把旧 `panel.db` 的 chats + 每会话最新 10 条消息 + `panel.json`
配置 + `env.json` 目标索引搬进 `state.json`；旧库改名 `panel.db.migrated` 保留，运行期不再读
SQLite。`--fresh` 空状态启动，`--force` 才覆盖已有 state。

- 新字段必须有默认值，且不改变存量会话行为（例：存量群 `timer=-1`，升级后不会突然开始轮询）。
- version 1 → 2：私聊开始读 `wake_mode`；加载 version 1 时把 `kind=p2p` 的 `mention` 一次性
  改成 `all`，否则存量私聊会静默变成只认 @。迁移在内存里做完，下一次落盘写回 `version: 2`。
- 旧状态缺字段由 `State.load()` 补默认，损坏先读 `.bak`；`recent` 只裁已投递的行（未投递的命中
  保留），正文是否保留只看 `state` 与 `kind`。写端（0075/0076）紧凑序列化、省略空值与归一化默认值，
  非值守会话不落 `recent` / `seen`，飞书链接折 `app_pos`、基线群折 `group_hash_blob`；`STATE_VERSION` 不变。
- 与 `docs/architecture/02-data.md §数据形状` 保持一致；那篇讲为什么，这篇讲是什么。
