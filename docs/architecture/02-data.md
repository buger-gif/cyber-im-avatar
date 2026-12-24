# 02 数据与会话状态 — 谁被拉、拉到什么、存哪

> 目标态描述。改 `state.json` 字段必须同步 `docs/specs/contracts/02-storage.md`，
> 否则 `tests/test_docs.py` 会红。

## 落盘位置

```
~/.im-standin/            目录 0700
├── state.json            唯一状态：配置 / 值守名单 / 最近 10 条指针（0600）
├── state.json.bak        上一次写入的备份
├── env.json              各平台 CLI 路径、本人身份（只读，插件与旧版脚本共用）
├── panel.db.migrated     旧 SQLite，只作迁移证据，运行期不再读
├── profiles/people/<platform>/<person_id>.md  人物档案（跨会话，键＝消息发送者 ID；单聊只有这一份）
├── profiles/<platform>/<chat_id>.md           会话工作本（仅群：本群成立的规矩与上下文）
├── duty/                 私有值守台：policy.md（初始版本）+ decisions/<event_id>.json
├── digest/               每日关注摘要（一个日期一份，agent 整理、用户可在面板改）
├── media/                唤醒时取回的媒体（7 天 / 单会话 200MB 清理）
├── states/*.pos          监听水位（旧版 Skill 脚本形态）
└── logs/
    ├── turns.jsonl       turn 事件流水（唤醒 / 打断 / 插话 / 结束；无正文）
    └── session-link.jsonl 会话间投递审计（来源 / 目标 / 字符数；无正文、无轮转）
```

消息正文**只在待回时**落本机：`recent[].content` 不上传、不进日志；处理完/知会/已发只留指针，
历史正文回平台在线查。

`logs/turns.jsonl` 只记事件名（唤醒 / 打断 / 插话 `steer` / 子任务 `subagent` / 结束）、
平台 / 会话 ID、turn ID、耗时与原因，**不记正文、发送者与聊天名**；
512 KiB 轮转为 `turns.1.jsonl`，写失败只降级，不影响值守。`logs/session-link.jsonl` 记每次
跨会话投递的 `at` / 来源会话 / 目标会话 / 显示名 / 字符数，同样不记正文；无轮转（量级很小）。
两者都是排障流水，不是消息历史。

## 一个文件，几层记录

| 层 | 一行是什么 | 关键字段 |
| --- | --- | --- |
| `config` | 插件配置，改动即时生效 | `poll.*`、`platforms`、`send_mode_default`、`dsh.timeout`、`dsh.full_access`、`dsh.warm_min` |
| `chats` | 一个会话（一个人或一个群） | `watching`、`timer`、`wake_mode`、`send_mode`、`blocked`、`last_msg_id`、`last_epoch`、`dsh_session`、`prompt_session`、`last_warm_at`、`last_reset` |
| `desk` | 全局值守台（一个会话） | `workspace`、`dsh_session`、`baseline_at`、`last_sweep_at`、`session_turns` |
| `chats[].duty` | 一个会话的分诊记录 | `state`（含自动退役 `retired`、任务完成观察 `closing`）、`trigger`、`event_id`、`member_count`、`sweep_epoch`、`review_at`、`last_hit_at`、`close_at` |
| `chats[].recent` | 最近 10 条消息**指针** | `kind`(dm/mention/fyi/out)、`state`(new/opened/replied/ignored)、`msg_id`、`msg_type`、`app_link`、`media_id`、`media_paths` |

`recent` 不是聊天记录库：最多 10 条、最新在前，`content` 只在 `new`/`opened` 的私聊与 @我 上保留；
`fyi`/`out` 与处理完的行正文为空；超过 10 条裁最旧，更早正文回平台查。指针不按时间删——
去重与待回状态靠 `msg_id`，否则同一消息再次进入拉取窗口会重新变待回。

## 画像文件

Markdown，都不在 `state.json` 里。**群两层，单聊一份**：

| 适用 | 路径 | 四段 | 放什么 |
| --- | --- | --- | --- |
| 人物档案（群 + 单聊） | `profiles/people/<platform>/<person_id>.md` | 身份与角色 / 沟通偏好 / 在意与忌讳 / 历史结论 | 跨会话稳定的人物评价、称呼与忌讳、与我的往来和承诺；**单聊的全部记忆** |
| 会话工作本（仅群） | `profiles/<platform>/<chat_id>.md` | 这个会话是什么 / 群内工作要求 / 成员与角色 / 本会话结论与待办 | 群目的、群规、回复口径、成员指针（名字 → 人物档案路径）、本群待办 |

- **归属判据**：单聊一律写对方的人物档案（只在这条私聊成立的备注用「私聊：」开头）；
  群按「换一个会话遇到这个人还成立吗」分——成立写档案，只在群里成立写工作本，
  两边都成立则档案写结论、工作本只留指针。
- **人物 ID**：消息里稳定的发送者 ID（飞书 `open_id` / 企微 `userid` / 钉钉 `senderId`），
  原样保留、不 lower、不用显示名；为空（系统消息）不建档案。单聊优先取最近一条非本人
  消息的发送者，无消息时按平台形态用 `chat_id` 兜底；钉钉推不出就退回会话工作本。
  文件名沿用 `safePart`（trim → 非法连续段替 `_` → 去首尾 `._-` → 前 80 字符）。
- **谁读谁写**：`memory-context.js` 每轮只读当前会话的完整持久原文，经专用快照自动附给
  agent（顺序、预算与确认边界见
  `docs/architecture/03-runtime.md §唤醒：同一个 agent，不再起子进程`）；不总结、不筛选、
  不截断。agent 优先用 `im_memory` 按当前绑定与精确版本整份写回（无路径参数，发言权节受
  保护）；工具不可用 / 旧宿主 / `.history.md` 归档和旧画像迁移仍按载荷路径走文件工具。
  面板走 `/api/persons` 与 `/api/targets/profile` 读写同一批文件，写人物档案带
  `base_mtime`（不一致回 `stale`，不覆盖 agent 刚写的内容）。`dsh.full_access=true` 会切到
  `danger-full-access`，但只兼容旧文件编辑，正常记忆维护不再需要它。
- **上限与整理**：每份软 8KB / 硬 12KB（超限拒写、不截断），目录 700、文件 600、
  临时文件 + rename；`历史结论` >20 条或日期流水 >8 条时必须整理，缩小时旧全文归档到
  `<文件>.history.md`。
- **索引**：`env.json` 只读，旧版独立脚本形态单聊目标的 `profile_file` 也指向人物档案；不写人物索引。
  `target` 标记的服务对象一定有记忆文件，但不一定有单独的工作本。
- **删除与迁移**：`DELETE /api/forget` 只删旧工作本与会话状态，人物档案跨会话保留；
  删人物走 `DELETE /api/persons`。旧私聊工作本在新版第一次被碰到时整文件搬进人物档案，
  已有档案时留给 agent 按载荷合并归档；旧群画像懒拆分（旧全文归档 `.history.md`，
  确认不了 ID 的条目留在工作本 `## 待归人物`）。

## 每日关注摘要

`digest/YYYY-MM-DD.md` 由 agent 按 `SKILL.md §值守日报` 维护：整份覆盖写、一个会话一行、
问题消失行就消失、跨天把未结项带过来。插件不解析、不统计，判断归 agent（`AGENTS.md §设计铁律`
第 8 条）：`GET /api/digest` 把文件原样读给面板；用户在面板点保存时走 `POST /api/digest`
整份覆盖写（`base_mtime` 与磁盘不一致——含新建 / 删除——回 `stale`，空内容删文件，超 256KB 拒绝编辑）。格式见
`SKILL.md`，只读的取舍见 `docs/specs/archive/0019-daily-digest.md`，编辑见
`docs/specs/archive/0050-关注页可编辑日报.md`。

## 会话状态

```
                         ┌── watching=1 ────────────────▶ 定时轮候选（私聊）
发现（refresh_chatlist）─┤
                         ├── watching=1, group, timer=1 ─▶ 定时轮候选（群）
                         └── blocked=1 ─────────────────▶ 不拉、不计数、不唤醒
```

四个独立开关，别当成一个状态机去理解：

| 字段 | 取值 | 语义 | 谁改 |
| --- | --- | --- | --- |
| `target` | 0/1 | 服务对象（有记忆文件：单聊人物档案 / 群工作本） | 加入值守自动置 1 |
| `watching` | 0/1 | 用户显式加入值守 | 面板 / `/api/watch` |
| `timer` | -1 / 0 / 1 | -1 明确不拉；0 跟随默认；1 强制定时拉 | 面板 / `/api/chat/timer` |
| `blocked` | 0/1 | 屏蔽 = 不同步 | 面板 / `/api/chat/block` |

`blocked` 优先级最高：`candidates()` 先过滤，`pollChat()` 再兜一次，
所以「定时 / 点开补拉 / 手动单会话」三条路都进不来。屏蔽不删消息——
只是把该会话 `new/opened` 的待回标成 `ignored`，取消屏蔽后指针仍在。
唯一例外是本人 @ 自己 + 启动关键词（最强操作）：跨会话自 @ 扫描不跳过 blocked 会话，
命中先解除屏蔽再照常启动；没有跨会话搜索的企微需先取消屏蔽。

插件壳支持 `feishu` / `wecom` / `dingtalk`，`config.platforms` 是启用开关（默认前两个）。
没启用的平台不跑 `whoami`、不轮询；存量 `dingtalk` 会话保留在 state，启用后照常拉取。

## 值守分诊：已判断游标 + @ 事件流

- 第一次成功刷会话列表按平台建 `desk.baselines.<platform>`；那一刻已在的群是**存量**，之后不读、
  不分诊、不清查。首轮/0.18.0 升级会做一次**完整分页**，把第一页之后的旧群也先登记成存量；
  否则旧群今天才出现会被误当新群。钉钉不借用飞书的基线。基线之后真正新出现的群才进
  `chats[].duty`，第一次判一次；之后只有**新的个人 @** 才判第二次；没有 @ 不跑模型。
- 分诊探针 = 最近 10 条上下文 + 从 `duty.sweep_epoch` 起的个人 @ 候选。飞书用
  `im +messages-search --is-at-me --chat-type group --chat-id <本群>`；`--is-at-me` 会带
  @all/@everyone，插件必须再用 `isMention` 过滤。钉钉用 `chat +at-me --days`，服务端已按个人
  @ 过滤（结果带 `server_at_me`），本地再按时间窗裁。企微没有 mentions，只能把最近 10 条里的
  个人 @ 当窗口候选，载荷写明窗口外不可知。
- 候选不采样：按时间升序取前 40 条，余量写进载荷；`duty.seen_ids` 保存最近 100 个已判断 ID，
  游标前 120 秒重叠窗靠它去重。`duty.sweep_epoch` 只在决策落盘后推进，探针 / 清查 / ignore
  前的路径都不写；`maybeSweep()` 只发现、入队，不推游标。
- 判定不放在群会话：cwd 固定 `<state.dir>/duty/`，每次判断**新建值守台会话**（一次性、无历史），
  只写 `decisions/<event_id>.json`；插件校验后执行。`policy.md` 在插件安装/启动时写入初始版本
  （缺/空才补，已有内容不覆盖），agent 可自行维护。旧值守台会话留在 DSH 历史，不删。
  群会话仍在原工作区。
- 自动开监听一律 `mention`；`duty.max_group_members`（默认 10，只数人）是硬门：超过或
  人数未知只能 `ignore`，手动入口另有强制开启路径。**每次自动分诊（`added` / `mentioned` /
  `sweep` / `review`）在起值守台前实时查人数**，每个事件只取一次；缓存非零不跳过，
  取不到按未知写入 0，不能沿用旧值。超限/未知直接 ignore，不拉消息、不花 token；`review`
  被忽略时同步撤掉试用监听与计时器，手动分诊仍由探针在决策前刷新一次。已经在值班的群
  后来变大不自动停。飞书看 `truncations[]`，钉钉看 `counts.users` +
  `buckets.users.complete`，企微没有成员列表，自动只能忽略。

## IM 启动指令：自 @ + 关键词

- 本人 @ 自己且正文含 `config.command.start_keyword`（默认「启动」）时，插件在当前会话
  启动值班：写入 `watching/target/timer`、固化发送方式、按加入默认落工作区，再开一场
  开场 turn。命中关键词的这条 `cmd` 被开关消费，不再作为普通指令交给 agent。
- 已值守会话在快车道下一轮识别；未值守的飞书 / 钉钉会话由 `maybeCommandScan` 每分钟各发一条
  搜索覆盖 p2p / group（含存量群），本地再用 `isMention` 与关键词复核。钉钉用
  `+search-msg --senders --at-ids`，服务端结果带 `server_at_me`；同一 `msg_id` 幂等。
- 同一 `platform:chat_id` 只允许一个值班：已有 `dsh_session` → `already`，正在启动 →
  本次不重复启动；`watching` 但绑定为空只补开。企微没有跨会话搜索，只在已值守会话里即时识别。
- 启动成功后插件在该会话回一条 `config.command.reply_text`（默认开，空 = 不发）：只认
  `started`，`already / blocked / failed` 不发；失败只写 `chats[].command.reply`，不回滚值班。
- 成本：飞书 / 钉钉每分钟各 1 条窄搜索（本人发送 + @本人，关键词本地复核；只取一页），
  不逐会话轮询；搜索失败只记 `lastCommandScan`，不影响轮询。

## 拉取节奏：快慢两条车道，三条按需路径

| 路径 | 触发 | 冷却 | 额外约束 |
| --- | --- | --- | --- |
| 快车道 | 每 `fast_sec`（默认 60 秒，`0` 关） | `cooldown_sec` | 飞书 / 钉钉各发**一条**账号级消息流（按值守会话列表收窄），其它平台逐会话区间读；不刷会话列表 |
| 慢车道 | 每 `interval_min`（≥10 分钟） | — | `whoami` + 刷会话列表（发现新会话）+ **对账**：按 `verified_at` 轮转做区间完整读（`VERIFY_BUDGET_MS` 45 秒预算内核完，超出的顺延到下一轮），补流漏掉的 |
| 点开会话 | 面板进详情 | 20 秒 | **只读**：补拉/分类，不唤醒、不推进游标 |
| 手动 | 「立即拉一轮」/ 单会话「拉一次」 | 20 秒 | 整轮/单会话都进 `last_result`，不绕过冷却 |
| post-turn | turn 成功后 | 无 | 唯一 `force` 例外，用来闭合 agent 刚发出的消息 |

**为什么快车道是一条流**（spec 0065）：逐会话采样成本跟会话数成正比，且「窗口就是全部」——
刷屏超过 10 条就漏 @。飞书 `+messages-search` / 钉钉 `+search-msg` 都只给时间窗与 `--chat-id`
列表，一次返回这些会话的新消息（带 `complete` / `has_more`），请求从 O(会话数) 降到 O(1)。

漏读的兜底：慢车道每 10 分钟做区间完整读（`complete`）补投，重叠区间靠 `seen` 环去重；截断追加
一次 `--is-at-me` / `+at-me` 只兜 @，流失败当轮降级为逐会话区间读；企微保持区间读 / 采样。

**时间窗按实测索引延迟定尺寸**（spec 0093）：飞书搜索索引延迟实测 30 秒–7 分钟（2026-12-16：
10:51 的消息 10:56–10:57 才可检索，10:36 的群 @ 到 10:43 才可检索），所以快车道每跳重读最近
**15 分钟**、触发时间窗 **30 分钟**（对账一轮 10 分钟 + `VERIFY_BUDGET_MS` 顺延，留两轮余量）。
消息早于 `last_epoch` 时，只要没被 `seen` 见过、且还在触发窗内，照常分类——否则同会话后一条先到
会把水位抬过去，迟索引的 @ 就永久进不来。更早的历史仍不回溯：窗口外只留 `skip="out-of-window"`
记录（正文保留，面板可人工补投），不进批次、不建会话。`seen`（200 个 ID）是触发过的持久记录，
重载 / 重读靠它去重、老 state 用 `recent` 播种；区间读最多回看 10 分钟，更早记 `gap`。

**停机追平窗 2 小时**（spec 0094）：15 分钟重读窗只盖得住「一跳内的索引延迟」。宿主睡眠 / 插件
重载后 `since` 会停在十几分钟前，若把起点夹到 `now-15min`，停机 20 分钟叠加 7 分钟索引延迟就整段
掉出窗外、永久读不到。所以起点是 `max(since-900, now-7200)`，两小时内恢复整段追平；落后超过一个
重读窗的那一跳把 `page-limit` 从 4 放到 12，避免翻不完退化成逐会话补拉。超过两小时才记
`truncated_at` 并走 `@我` 兜底。稳态请求量不变（一跳一次、一页）。

`candidates()` 的选中规则（**这就是成本模型**）：

```
平台在 platforms 里 且 blocked=0 且 watching=1，然后：
  私聊：timer=-1 → 跳过；否则拉
  群聊：只有 timer=1 才拉（默认 -1，一个都不拉）
```

群默认不拉：500 人群进快车道等于用你的账号做全量监听，既贵又不合适；要群客服就把关注程度切到
「只盯 @我」/「全部消息」。私聊「只认 @」只决定叫不叫醒，非 @ 记 `fyi` / `ignored`，不落正文、
不算待回，所以闲聊不花 turn、也不占计数。

## 消息分类与去重

| kind | 判据 | 算待回 |
| --- | --- | --- |
| `dm` | 单聊里别人发的（私聊「只认 @」时仅 @ 我的那条） | ✅ |
| `mention` | 群里 @我（匹配 `self_names`） | ✅ |
| `fyi` | 群里没 @我 / 私聊「只认 @」时的非 @ 消息，但会话在盯 | ❌（只在 `/api/inbox?filter=all` 里） |
| `out` | 我自己发的（防回环），不含 @ 自己的指令 | ❌ |
| `cmd` | 我自己 @ 自己（私聊或群聊，对替身说话，spec 0029 / 0039） | ❌（只在 `/api/inbox?filter=all` 里） |

分类在 `poller.process()` 里**只判一次**，判完写进 `recent`，前端不再重算。
去重靠 `msg_id` + `last_msg_id`：消息按最新在前遇到水位 ID 停止，同秒多条不再漏；
水位掉出拉取窗口时回退 `last_epoch`。同一批里出现本人消息时，更早的待回直接标 `replied`
（本人 @ 自己的指令除外：下指令不等于已经回复了对面）。

**待回闭环**：拉取时看到本人（或 agent 代发）的新消息，会把该会话里
**严格早于**它的待回标成 `replied`——不会留下永远消不掉的「待回」。
严格小于是有意的：同一秒到达的新消息宁可留在待回里，也不静默吞掉。

## 媒体取回与清理

只在**命中唤醒**时取本批待回消息的媒体，定时轮/点开/fyi/out 都不下载。
`im.js` 的 `MEDIA_ADAPTERS` 决定适配类型：飞书 image/file/audio/media/post，
企微 image/file/voice/video，钉钉 image/file/audio/video；sticker 只标 `[表情]`，
其余类型在 prompt 标“未适配”。

- 图片下载后经 `attachments.admitPromptContent()` 变成 DSH image block，随 user message
  交付；模型不支持图片输入、附件服务缺失或超限时降级为文本 + 本地路径。
- 文件/语音/视频落 `~/.im-standin/media/<platform>/<chat>/<msg>/` 并在 prompt 给路径；
  `state.json` 只存 `media_paths`，不存二进制。
- 单批上限 4 张图 / 合计 10MB（优先读 DSH `attachments.imageLimits`）、单条 20 秒；
  失败只降级，不阻断 turn。
- 启动时与每日清理 7 天前文件、单会话超过 200MB 从最旧删；清理后回写 `media_paths`。

## 待回聚合（`inbox`）

`state.inbox()` 与 `/api/inbox` 从 `recent` 现算，不落第二份索引：按 `(platform, chat_id)`
聚合，`count` = 该会话命中的条数，`unread` = 其中 `new`，排序键是会话最后一条消息时间。
每组带 3 条预览；`?group=msg` 退回逐条模式（排障用）。屏蔽会话在派生时直接排除。
面板自 spec 0032 起不再渲染收件箱页；这份派生仍供 `/api/status` 计数、`/api/thread`
与排障使用，接口形状见 `docs/specs/contracts/01-api.md`。

## 迁移策略

一次性脚本 `node scripts/migrate-state.mjs`：读旧 `panel.db` 的 chats +
每会话最新 10 条消息 + `panel.json` 配置 + `env.json` 目标索引，写 `state.json`；
旧库改名 `panel.db.migrated`，运行期不再读 SQLite。

原则：**迁移只能放宽，不能改变行为**。存量群 `timer=0`（旧语义=不拉）统一成 -1；
私聊保留原 timer；`blocked`/`watching`/工作区/DSH 会话原样搬；正文按新规则清理。
一次升级让用户突然多出几十个群的轮询，是不可接受的。
字段以 `docs/specs/contracts/02-storage.md` 为准，测试会拿真实 `State` 对账。
