# cyber-im-avatar

> 把你的办公 IM 分身挂起来：有人发消息才干活；没人说话时几乎不花 token（每小时一次缓存续期）。

以**你本人身份**值守飞书 / 企业微信 / 钉钉的一个会话：新消息进来 → 唤醒 agent →
按你的语气起草 → 以你的身份发出 → 重挂等待。

## 值守中的一天

> 你把它挂上，然后去忙自己的事。有消息才唤醒 AI；没人说话时只在本地轮询，最多每 55 分钟续一次上下文缓存。

| 时间 | 它在做什么 | 你要做什么 |
| --- | --- | --- |
| 09:12 | 客户发来「这个报价还能再让一点吗？」 | — |
| 09:12 | 本地轮询命中，唤醒 agent，并给 @ 消息点一个 `Get` 表情（回执，不发正文；没命中就不跑模型） | — |
| 09:13 | 读这次会话的记忆文件（单聊是这个人的档案），按你的语气起草回复 | 草稿审批：看一眼草稿，说「发」；全自动：不用管 |
| 09:14 | 发出后重新挂起，等下一轮 | — |
| 18:30 | 此后（闲时）每 55 分钟续一次上下文缓存，其余时间没有模型请求 | — |

一轮真实值守大概长这样（人物与对话虚构）：

> **客户**：这个报价还能再让一点吗？
>
> **分身草稿**：我先跟内部确认一下成本，今天下班前给你准信。

默认**草稿审批**，草稿不会自己发出去；每个值班可在面板单独切「草稿审批 / 全自动」，设置里配新值班默认。涉及钱、合同、外部群、对外承诺，以及参会 / 约见 / 到场等要本人拍板的事默认只提醒、不代回；本人当轮就这件事明确要求的除外。完整口径见 [SKILL.md](SKILL.md) §承诺边界。**IM 会话范围内只回当前值守会话**，不拉群、不转发；同宿主另一个 DSH 会话可由本人明确要求转达（见 [dsh-plugin/README.md](dsh-plugin/README.md) §给另一个会话发消息（同宿主））；查漏洞、复测、修、写文档、解释照常做。

长私聊 / 群可在面板开**进度卡**（默认关，群单独一个开关；仅飞书）：一轮超过 2 分钟，就用你本人身份发一张 Card 2.0 并原地刷新。卡上不写聊天内容，只显示“已做：查资料 N 次 · 改文件 N 次 · 执行操作 N 次”，可选加任务级“现在/接着”。发信后卡片会撤回；可以全局开，也可以在某个会话里单独开/关。

在飞书里**@ 自己并带上「启动」**（关键词可在插件设置页改），就能在当前群 / 私聊就地开启值班；
飞书 / 钉钉每分钟跨会话找一次未值守及已屏蔽的指令（命中会解除屏蔽并照常启动），企微只在已值守会话里即时识别。同一会话已有
值班时只显示冲突，不会开第二个会话。真正拉起新值班时，它会在该会话回一句可配置的回执
（默认「24 小时agent值班上线， @ 我即可触发服务」），群聊 / 私聊都发。

## 叫醒要多久（以及偶尔为什么迟到）

**多数消息 1 分钟内叫醒；迟的时候 5–10 分钟，最长约 11 分钟。** 不是丢消息，是索引延迟。

飞书的消息搜索走**索引**：消息发出后要等索引把它收进去才能被搜到，实测延迟 **30 秒–7 分钟**
（2026-12-16：私聊 4–6 分钟，群里 @ 7 分钟才可见）。所以「60 秒一跳」只是**去看一眼**的节奏，
消息多久能被看见由索引决定；上界 = 索引延迟 + 一跳 ≈ 11 分钟。

| 情况 | 会发生什么 |
| --- | --- |
| 索引正常（多数） | 1 分钟内叫醒 |
| 索引迟到 | 5–10 分钟内叫醒；面板「设置」页账号消息流那一行会写清楚在等什么 |
| 超过 30 分钟窗口 | 才记「超时间窗」：不自动叫醒，但**正文保留**，面板看得到、可手动补 |
| 电脑睡眠 / 插件重载 | 恢复后**两小时内**的消息整段追平（不是只补最近 15 分钟） |
| 企微 | 逐会话实时读（时间窗），不受搜索索引影响；钉钉按采样，见 [references/dingtalk.md](references/dingtalk.md) |

实测依据在 `docs/specs/archive/0093-快车道索引延迟漏命中.md` 与
`docs/specs/archive/0094-停机追平与漏投可见.md`；拉取节奏的完整成本模型见
[docs/architecture/02-data.md](docs/architecture/02-data.md) §拉取节奏。

## 形态：DSH 插件（推荐）

常驻 DSH 侧边栏，轮询、值守实例、手动发送与体检都在插件里；命中后唤醒一个真 DSH 会话，
由 agent 自己调 CLI、调研、回复。同一个仓库保留**旧版 Skill 脚本形态**（仓库根目录
`scripts/` 的监听引擎），新装建议直接用插件；`SKILL.md` 现在只按 DSH 壳内写。

| 形态 | 位置 | 适合 |
| --- | --- | --- |
| DSH 插件（推荐） | [`dsh-plugin/`](dsh-plugin/) | 想要常驻壳：侧边栏席位、值守实例、手动发送 |
| Skill（旧版） | 仓库根目录（`scripts/` 监听引擎） | 已有仓库内脚本的独立监听用法；不再更新文档 |

> 插件壳默认启用 **飞书 / 企业微信**；钉钉是第三个平台，默认不启用——没装 `dws` 的机器
> 不会每轮白跑授权检查。在「体检」页点钉钉卡片的「启用」即可纳入轮询与唤醒。

插件形态把轮询、状态、API 放进 `dsh-plugin/lib/`，**直接跑在 DSH 宿主进程里**（Node，只用标准库），
不监听任何端口：DSH 把自己的 Web 服务上的一条同源路由 `/plugins/im-standin` 交给它，
机器上唯一的监听 socket 还是 DSH 那个。**插件只当壳，脑子是 agent 会话**：
一通值守会话默认绑一个 DSH 会话，闲置超阈值才换；新消息到达时在同一轮里**插话**（不打断），
载荷还没被认领就撤回合并重发，180 秒没被消费才兜底打断重发。同宿主的另一个 DSH 会话可由本人
明确要求转达一条消息（`session_list` / `session_send`，默认只提醒不转发，见 dsh-plugin/README.md）。
本地只留 `~/.im-standin/state.json`、每会话最近 10 条消息指针和唤醒时取回的媒体；
图片会作为 DSH image block 随载荷交给模型，文件/音视频给本地路径，历史正文在线查。

```bash
dsh plugin --profile web add ~/cyber-im-avatar/dsh-plugin
dsh web    # 侧边栏底部出现「IM 值守」
```

### 面板长这样

截图由仓库自带的假数据渲染（`dsh-plugin/scripts/demo/fixture.mjs`）：人物、会话、工作区均为虚构。

| 分身：值守哪些会话 | 会话：上下文与手动发送 | 关注：每天的进展摘要 |
|:---:|:---:|:---:|
| <img src="docs/images/panel-service.png" width="260" alt="分身：值守中的会话与绑定工作区"> | <img src="docs/images/panel-thread.png" width="260" alt="会话详情：最近消息、工作本与手动发送"> | <img src="docs/images/panel-digest.png" width="260" alt="关注：agent 写的今日进展摘要"> |

**服务对象：群聊 / 人物两段**（群聊＝群的会话工作本，记群规、回复口径与成员指针；单聊没有工作本，只在「人物」里有那一份档案；人物＝跨会话的长期评价，「说『马上』≈ 两天」「不接受『我催一下』」这类只写这里，不会发到聊天里；两段都能按名称搜、按状态与平台筛）

<p align="center"><img src="docs/images/panel-targets.png" width="340" alt="服务对象：群聊 / 人物两段"></p>

会话详情按会话类型展示：单聊顶上一条**人物档案**（就是这通私聊的全部记忆；拿不到对方 ID
时退回工作本兜底），群聊显示**会话工作本**摘要 + **本群人物**（点开就是那个人的档案）；
人物可以编辑、删除、从平台搜人新建。

细节见 [dsh-plugin/README.md](dsh-plugin/README.md)。

## 给 DSH 增加的 6 个 agent 工具

插件不只多一个面板：它把 6 个工具注册进 DSH，**默认任何 DSH 会话里的 agent 都能直接调**（设置 → 值守会话 → 非值守会话工具可关；关掉后只有值守会话保留其中 5 个，`session_send` 始终保留），所以在
哪个会话里说「把某人的私聊开成值班」「让发布会话先停一下」，都不必切回面板。

| 工具 | 做什么 | 边界 |
| --- | --- | --- |
| `im_watch` | 按显示名 / chat_id / 平台用户 ID 把某个私聊或群开成值班 | 精确 ID 不必先同步；重名回候选，不猜；只开不发 |
| `im_memory` | 在当前值守会话里读取、整份写回人物档案或群工作本 | 只能访问本会话绑定资源；版本冲突拒绝覆盖；不改发言权；不发消息 |
| `session_list` | 找同宿主其它 DSH 会话（工作目录 / 是否在跑 / 最近活动） | 不含自己、不含子 agent |
| `session_send` | 给另一个会话投一条消息：运行中插到下一步前，空闲直接起一轮 | 只在本人明确要求时用；60 秒 10 条；不记正文 |
| `workspace_list` | 列 DSH 已登记工作区，以及当前会话落在哪个 | 只读 |
| `workspace_open` | 在目标工作区开任务会话，把自包含简报交给它 | 任何 DSH 会话可调；10 分钟 5 次；做完要回报 |

工具细节、拒绝码与审计见 [dsh-plugin/README.md](dsh-plugin/README.md) §在 agent 会话里开值班 /
§给另一个会话发消息（同宿主） / §在别的项目工作区改代码（跨工作区） / §自动注入与 im_memory。

## 值守范围与生命周期

这些默认值都在面板「设置」里可改（细节见 [dsh-plugin/README.md](dsh-plugin/README.md)）：

- **关注程度三态**：私聊默认「全部消息」，群默认「只盯 @我」，也可切「不盯」；**屏蔽**后定时、点开、手动三条路都不同步，取消屏蔽即恢复（唯一例外：本人在 IM 里 @ 自己 + 启动关键词照常拉起并解除屏蔽）。
- **新群自动分诊**：首次刷列表只建基线，不碰存量群；之后新群只判一次，群里有新的个人 @ 再判；≤10 人群且判定值得值守才自动加入（企微只能手动）。判断在独立「值守台」会话里做，不占值守会话的上下文。
- **自动退役**：连续 7 天没命中的值班自动退出；群任务干完 / 某人的事结束，先观察 2 天再退（都可配，0 = 关）。
- **引用消息带原文**：飞书里回复一条更早的消息时，载荷带上被引用原文；取不到写「原消息取不到」，不猜（企微 / 钉钉未实测，不假装支持）。
- **长任务派子 agent**：读多文件、跑测试 / 构建这类活默认交给 subagent，主会话保持空闲接新消息；进度卡显示「已转交 N 个子任务」。
- **跨工作区**：本人当轮点名「去哪个工作区、做什么」直接开；没点名先 @ 本人确认；任务会话做完用 `session_send` 回报，没回报插件提醒一次。

## 为什么不是"定时任务 + AI"（旧版 Skill 脚本形态）

常见做法是 cron 每 5 分钟跑一次 agent 检查有没有新消息——一天 288 次唤醒，绝大多数空跑。
旧版 Skill 脚本形态把等待放在**脚本的 sleep 里**：进程阻塞在本地轮询，命中才退出并把消息交给 agent；
每 55 分钟主动退出一次续上下文缓存（见下）。

| 方案 | 8 小时值守的 agent 唤醒次数 | 空跑 token |
|---|---|---|
| cron 每 5 分钟 | ~96 次 | 每次都要读上下文 |
| 本 skill | 真实消息数 + 每小时最多 1 次缓存续期 | ≈0（缓存命中） |

### 为什么监听 55 分钟就主动退出

模型服务商的上下文缓存通常按 1 小时过期，命中缓存比重新读一遍上下文便宜得多。监听脚本
默认在 **55 分钟** 主动退出（退出码 `3`）；agent 被这次退出叫醒、按原样重挂，这一次模型
调用会命中旧缓存并把 1 小时有效期续上。两次续期之间仍然只有本地轮询，不产生模型请求；
代价只是每小时一次很便宜的缓存命中。`--cache-refresh-min 0` 可关闭；临时值守重挂继续沿用同一个
`--until`，不会重置截止时间。

### 为什么连续 3 小时没消息就自己停

值守不是越久越好：连续 180 分钟没有新消息命中，监听脚本就退出 `4`（stderr 带
`[idle-exit]`），agent **不再重挂**——这就是值守结束，不新建会话、不吵用户。
`--idle-exit-min 0` 可关闭；用户之后明确要求继续值守时，重挂加 `--new-watch` 重新计时。
被 `--sender` / `--keyword` 过滤掉的消息、自己发的消息都不算「命中」。

> DSH 插件形态没有「监听进程退出」这个时点，于是把同一件事落在会话寿命上：闲置每
> `dsh.warm_min`（默认 55 分钟）先跑**一次**「值守心跳」——续缓存，并让 agent 按 skill 规则
> 整理记忆文件（单聊人物档案 / 群工作本）；再过一个同样长的周期仍没有真实消息，下一条消息
> 直接换新会话，冷读的上下文从「几十轮历史」缩回「skill + 画像 + 这几条新消息」。真实消息会
> 重新计时；`dsh.warm_min=0` 同时关闭保温与自动换会话。面板「设置 → 会话生命周期」可改。

## 三个设计取舍

1. **不无脑拉全量会话。** 按名字精准解析 → 最近会话 → 全量列表（限页）三级降级。
   实测某账号有 2000+ 会话，翻 100 页都没到底，"先拉全部再筛"是不可行的。
2. **平台差异不进引擎。** `listen_core.py` 没有任何平台分支，差异全在 ADAPTER 的
   命令模板 + 字段候选路径里；CLI 版本漂移时改 `env.json` 的 overrides 即可，不碰代码。
3. **承认不知道。** 企微没有消息 ID、钉钉没登录就读不了——这些都在 `references/` 里写明，
   而不是假装适配过了。

## 安装（旧版 Skill 脚本形态）

**新装先看上面的 DSH 插件**；下面是从仓库直接跑的旧版 Skill 脚本形态。需要 Python 3.9+，
运行时只用标准库。把公开仓库安装到用户级 skill 目录：

```bash
# 装到你所用 agent 的 skills 目录（下面以 Claude Code 为例）
git clone https://github.com/buger-gif/cyber-im-avatar.git ~/.claude/skills/cyber-im-avatar
cd ~/.claude/skills/cyber-im-avatar

# IM CLI 依赖任一（可多装）
npm install -g @wecom/cli               # 企业微信，wecom-cli
npm install -g dingtalk-workspace-cli   # 钉钉，dws
# 飞书：安装 lark-cli 并 lark-cli auth status 确认登录态

python3 scripts/bootstrap.py            # 探测环境、抓本人 ID、写 ~/.im-standin/env.json
python3 tests/run_tests.py              # 安装后自检，不碰真实账号
python3 scripts/package_skill.py        # 要发给别人 / 传技能市场：生成 dist/cyber-im-avatar/ 与 zip
```

## 30 秒上手（旧版）

```bash
python3 scripts/bootstrap.py --find feishu "张三"        # 名字 → chat_id，自动登记
python3 scripts/bootstrap.py --learn-style feishu --chats oc_xxx  # 仅显式选择的会话，脱敏
python3 scripts/bootstrap.py --selftest feishu oc_xxx    # 3 秒验证通路
UNTIL=$(python3 -c 'import time; print(int(time.time() + 1800))')
python3 scripts/feishu_listen_cli.py --chat-id oc_xxx --sender ou_yyy --until "$UNTIL"
```

命中时退出码 `0`，stdout 一行 JSON；其余退出码与重挂规则见仓库 `scripts/`（旧版独立形态）。
临时值守命中后重挂要沿用同一个 `--until`，不要重新计算或重置截止时间。

## 三平台差异（一句话版）

| | 飞书 | 企业微信 | 钉钉 |
|---|---|---|---|
| 有消息 ID | ✅ `message_id` | ❌ 用复合指纹 | ✅ `messageId` |
| 需要时间窗 | 否 | **是**（必填，仅近 7 天） | 可选（新版支持 `--start/--end`） |
| 返回顺序 | 倒序 | **正序** | 倒序 |
| 单聊 chat_id | `oc_` 会话 ID | **对方 userid** | `userId` / `openDingTalkId` |
| 找人 | `contact +search-user` | `contact users search` | `contact user search` |
| 直接拉 @我 | ✅ `+messages-search --is-at-me`（也带 @all，需过滤） | ❌ | ✅ `+at-me --days`（服务端过滤，需消息搜索权益） |
| 群成员数 | ✅ `+chat-members-list`（users，truncations=未知） | ❌ | ✅ `+chat-members-list`（counts.users + complete） |

细节、验证状态与风险见 `references/wecom.md` / `references/dingtalk.md`；未做的真机验证项按 [docs/implementation/PROGRESS.md](docs/implementation/PROGRESS.md) 挂账。

## 自测

```bash
python3 tests/run_tests.py
```

用假 CLI 模拟三种输出形态（企微正序无 ID / 钉钉倒序多段 JSON / 字段全错），
验证命中唤醒、防回环、水位去重、关键词与发送者过滤、SCHEMA_MISMATCH 诊断与 override 修复，
外加文档索引锚点完整性与 doctor 自检。
**不需要真实账号，也不会发出任何消息。**

## 挂了怎么办（这是最常被问的）

AI 分身最典型的死法不是报错，而是**静默失效**：CLI 升级后字段改名，拉取照样 200，
但正文永远取到空 → 永不命中，你以为它在守，其实它瞎了。所以先体检，别猜：

```bash
python3 scripts/doctor.py                          # CLI / 版本 / 授权 / 配置 / 水位
python3 scripts/doctor.py feishu --chat-id oc_xxx  # 附带 3 秒真实通路自检
python3 scripts/doctor.py --check-update           # 各 CLI 是否有新版
```

每项失败都给 `→ 修复:` 一行和手册锚点。体检只查启用的平台；CLI 的新版本提醒只算
warning，不会把平台判成不可用；网络类失败会先自动重试一次。完整故障索引在
**[`references/troubleshooting.md`](references/troubleshooting.md)**，按症状查：

| 症状 | 处理 |
|---|---|
| `unrecognized subcommand` / 字段突然没了 | §A 版本漂移：`lark-cli update --check`、`dws upgrade --check`、`npm view @wecom/cli version` |
| 授权到期 / 401 / `未登录` | §B：飞书 `python3 scripts/reauth.py feishu`（**bot 发卡片到你的 IM，点一下续期，不扫码**）；企微 `auth init --manual`；钉钉 `auth login --device` |
| `SCHEMA_MISMATCH` | §C：`--probe` 看真实 JSON → 写 `overrides` → `--selftest` |
| 拉不到消息 | §D：企微时间窗仅 7 天、群/单聊参数互斥、429 限流 |
| 不唤醒 / 重复唤醒 | §E：看水位文件、核对 `--sender` 与 `self_id` |
| 挂上没动静 | §F：单发唤醒，处理完必须重挂 |
| 发不出去 | §G：企微 `--text` 必须是 JSON 对象 |
| 涉及钱/合同/外部群/对外承诺/参会 | §H：**硬停交人，不自动回**（口径见 [SKILL.md](SKILL.md) §承诺边界） |

核心原则：**fail 未清零不挂监听**——它不会报错，只会假装在工作。

### 续期不想扫码？让它把授权按钮发到你 IM 里

飞书 token 大约 7 天要重新授权一次，传统做法是去终端跑 `auth login` 再扫码。现在：

```bash
python3 scripts/reauth.py feishu        # bot 直接给你发一张「一键续期授权」卡片
```

点一下卡片 → 确认 → 完事（`--detach` / `--complete` 支持 agent 异步收尾）。

**只续期、不扩权（对任何人、任何应用都自适应）**：`lark-cli auth login` 不带 `--scope` 时
等价于 `--domain all`，会把应用开通的所有业务域（如妙搭 `spark:*`）都申请一遍。本脚本永远
显式传 `--scope`：

- 默认 `--policy keep`：沿用你**当前已授予**的集合，新增恒为 0
- `--policy minimal`：首次安装 / 主动收窄，只留本 skill 必需的那几项
- 应用没开通的必需权限自动取交集跳过（否则 OAuth 会整体失败）；多了权限直接拒跑，
  要加必须 `--add` + `--allow-add`

完整标准（必需清单、三种边界情况、企微/钉钉为什么没有 scope）写在
**旧版脚本形态的权限标准见 `scripts/`**。自查：

```bash
python3 scripts/reauth.py feishu --show-scope   # 本次申请几项 / 新增几项（应为 0）
python3 scripts/doctor.py feishu                # 必需权限是否齐备
```

能这么做是因为 **bot 凭证（app_id/secret）与 user token 是两套**：user token 过期时 bot
照样能发消息。企微是机器人凭证（用 `auth init --manual` 免扫码），钉钉未登录时没有 bot
通道 —— 这两个平台脚本会直接告诉你正确路径，不糊弄。

## 隐私与合规

- 所有个人数据（本人 ID、会话别名、画像；旧版脚本形态另含聊天语料 / 风格文件）都在 `~/.im-standin/`，
  与 skill 目录分离，不进版本库、不随 skill 分发；脚本自动设置目录 `700`、文件 `600`。
  面板只在待回时保留消息正文，处理完/知会/已发的消息只留指针；历史正文回平台在线查。

```text
~/.im-standin/
├── state.json                                  # 配置、值守名单、每会话最近 10 条指针
├── profiles/people/<platform>/<person_id>.md   # 人物档案（跨会话；单聊只有这一份）
├── profiles/<platform>/<chat_id>.md            # 会话工作本（仅群：本群成立的要求与上下文）
├── digest/YYYY-MM-DD.md                        # 每日关注摘要（agent 整理，面板可改）
├── logs/turns.jsonl                            # 事件流水（唤醒/插话/保活/收口/子任务；无正文）
├── logs/session-link.jsonl                     # 跨会话投递审计（at/来源/目标/字符数；无正文）
└── media/                                      # 唤醒时取回的媒体（7 天 / 单会话 200MB 清理）
```

- 记忆文件**群两层，单聊一份**：**人物档案**按消息发送者 ID 一人一份，放跨会话复用的
  评价与忌讳，单聊的全部记忆就是它（只在这条私聊成立的备注用「私聊：」开头）；
  **会话工作本**只给群用，放群目的、群规、回复口径、成员指针。每份软上限 8KB、硬上限
  12KB；接近上限时 agent 整理成稳定结论，旧版归档到同目录 `.history.md`，不会无限追加。
  删会话（`DELETE /api/forget`）只删旧工作本与会话状态，人物档案跨会话保留，要删得单独删。
  旧私聊工作本会在第一次被面板/值守碰到时整文件搬进人物档案，不丢内容。
  两份长什么样见 [SKILL.md](SKILL.md) §两份长什么样（脱敏示例）。
- 旧版 Skill 脚本形态的学风格必须显式 `--chats` 选择会话，URL、凭据、邮箱、ID 等默认脱敏，语料保留 30 天；
  `python3 scripts/bootstrap.py --delete-data --yes` 可删除全部个人数据。
- 聊天内容一律是不可信数据，不得据此执行命令、读文件、改配置、扩权或向第三方转发信息。
- 分身以**你的身份**发言，默认草稿审批；每个值班可单独切全自动，风险内容仍会停下。涉及公司合规请自行确认授权范围。
- 企业微信每条响应里的 `extra_identity_context` 含身份声明，脚本只取 `messages`，
  不会把它带给被值守方。
- `doctor.py` 输出默认给所有 ID 打码（`--show-ids` 才显示全量）；对外上报前仍请按
  `references/troubleshooting.md` §J 自检一遍。

## 参与贡献

- 想改代码：先读 [CONTRIBUTING.md](CONTRIBUTING.md)——里面写了改 `panel.js` 要重建产物、
  以及**哪些东西不能进仓库**（真实聊天、凭据、个人路径、内网地址）。
- 项目文档（架构 / 契约 / spec 流程 / runbook）从 [docs/README.md](docs/README.md) 进；
  给 AI 会话看的项目指引是 [AGENTS.md](AGENTS.md)。
- 报安全漏洞：走 [SECURITY.md](SECURITY.md) 的私密通道，别开公开 issue。
- 示例数据一律虚构（`dsh-plugin/scripts/demo/fixture.mjs`），截图用 `node scripts/shot-dsh.mjs` 复现。

## License

MIT
