# 钉钉平台指南（dws / DingTalk Workspace CLI）

> DSH 插件壳支持钉钉（`dws`）：默认不启用，体检页启用后才轮询 / 唤醒。
> 适配层按 **v1.0.70** 写；低于此版本 `whoami()` 会直接报「版本过低」并暂停该平台。
>
> 出问题先看 [troubleshooting.md](troubleshooting.md)（§B 未登录最常见），
> 或 `dws doctor --json` / `python3 scripts/doctor.py dingtalk`。

## 验证情况与风险（0.29.0）

| 项目 | 状态 | 说明 |
|---|---|---|
| 命令形状 | 已核对 | 按 `dws` 1.0.70 的 `--help` / 官方命令文档核对 |
| 自动测试 | 已覆盖 | 适配层用合成响应测过双 ID、三种目标、时间窗、`rc=7`、@我、媒体与回执 |
| 真机授权 / 双 ID / 搜索权益 / 媒体 / 发送 | **未验证** | 本机没有 CLI、没有测试账号；0.29.0 不声称「已实测」 |
| 钉钉真实字段与卡片行为 | **未验证** | `senderId` 形态、`quotedMessage`、资源 ledger 仍需真实返回确认 |

**风险**：`get-self` 不一定返回 `openDingTalkId`；拿不到时 0.29.0 会**暂停钉钉自动值守**，
这是安全侧而不是故障。`+at-me` / `+search-msg` / 本人 @ 自己依赖组织开通消息搜索权益；
没开通时会降级并显示错误。`--ai-tag` 保留默认开启，发出的消息会带 AI 标识。
0.29.0 不建议把钉钉直接设成全自动发送，先在测试会话确认双 ID、@我 搜索、引用、媒体、
回执与发送形态，再决定是否开启。

## 基线

- CLI：`dws`（npm 包 `dingtalk-workspace-cli`，目标版本 v1.0.70）
- 安装：`npm install -g dingtalk-workspace-cli`
- 授权：`dws auth login`（OAuth 设备码；本人点头之后还要过**组织闸门**，见坑 5），
  状态 `dws auth status`
- 本人 ID：`dws profile list` → `profiles[].userId`；再用 `dws contact user get-self`
  取 `openDingTalkId`。消息的 `senderId` 可能是 `Dd…` 开头的 openDingTalkId，
  不一定是 userId，所以适配层同时保存 `self_id` / `self_ids`，任一命中都算本人。

## 命令（按 v1.0.70 help / 文档）

| 用途 | 命令 |
|---|---|
| 登录状态 | `dws auth status` |
| 本人账号 | `dws profile list` / `dws contact user get-self` |
| 读群 / 会话消息 | `dws chat +chat-messages --group <openConversationId> --start <RFC3339> --end <RFC3339> --order desc --page-all --page-limit <n>` |
| 读单聊（userId） | `dws chat +chat-messages --user <userId> ...` |
| 读单聊（openDingTalkId） | `dws chat +chat-messages --open-dingtalk-id <Dd…> ...` |
| 会话列表 | `dws chat +chat-list --types group,p2p --page-size <n>`（完整基线加 `--page-all`） |
| @我 | `dws chat +at-me --days <n> --page-all --limit 50` |
| 跨会话搜索 | `dws chat +search-msg --chat-id <openConversationId> --start ... --end ... --page-all` |
| 本人 @ 自己 | `dws chat +search-msg --senders <本人> --at-ids <本人> ...` |
| 群成员数 | `dws chat +chat-members-list --conversation-id <id> --member-types user` |
| 消息详情 / 媒体 | `dws chat +messages-mget --msg-ids <id> --download-resources --no-threads --output-dir .` |
| 表情回执 | `dws chat +messages-add-emoji --conversation-id <id> --msg-id <id> --emoji 收到` |
| 发单聊 | `dws chat +messages-send --as user --user <userId> --text "..."`；或 `--open-dingtalk-id <Dd…>` |
| 发群聊 | `dws chat +messages-send --as user --chat-id <openConversationId> --text "..."` |
| 按姓名发 | `dws chat +dm --to 姓名 --content "..."`（内部解析唯一 userId） |

`+messages-send` 默认带 AI 标识（`--ai-tag` 默认 true）；本仓库**不改这个默认**，
也不静默关掉。需要普通消息时由用户显式决定，并注意组织合规。
`+messages-send-card` / `+messages-update-card` 是钉钉流式文本卡，不是飞书 Card JSON。

## 五个坑

1. **目标参数互斥**：`--group` / `--chat-id` 用于会话（群或 `cidr…=` 单聊），
   `--user` / `--open-dingtalk-id` 用于单聊，一次只能给一个。
2. **`senderId` ≠ `userId`**：消息里常见 `Dd…` 的 openDingTalkId。适配层用
   `get-self` → `contact user get` → `contact user search` 依次补全，拿到后才把两个 ID
   都放进 `self_ids`；拿不到就只按 userId 判本人，并依赖慢车道对账，不能猜。
3. **stdout 可能是多段 JSON**：先结果 ledger，再错误块；用 `raw_decode` 只取第一个 JSON。
4. **`complete=false` 只表示这一页 / 这次请求没到底**：截断、`--limit`、仍有更早消息
   都会是 false；真正失败看 `failures[]`。`rc=7` 是部分成功，适配层保留已读消息并标
   `complete=false`，不把窗口当成空。
5. **授权成功 ≠ 登录成功：组织闸门挡住时 token 不落盘**。设备码流程会走到「授权成功」，
   到检查组织 CLI 授权状态才被拒，退出码 2：
   `您暂无 CLI 数据访问权限`。此时 `auth status` 回到 `authenticated: false`，
   `profile list` 空数组，和「从没登录」长得一样；先找组织主管理员开 CLI 访问，
   重试设备码不会变。

## 消息 ledger 的关键字段

`+chat-messages` 返回 `messages[]` / `count` / `hasMore` / `complete` / `failures[]` /
`stopReason` / `truncated`。单条消息字段：
`messageId` / `conversationId` / `threadId` / `sender`（展示名）/ `senderId` /
`senderType` / `messageType` / `messageAiSendFlag` / `text` / `createTime` /
`updateTime` / `reactions` / `quotedMessage` / `forwarded` / `resourceRefs`。

- 正文在 `text`（可能是字符串或对象）；发送者身份比较一律用 `senderId`，展示名只用于
  人读。
- `quotedMessage` 直接内嵌被引用消息，适配层直接生成本地 quote，不再 mget。
- `+messages-mget --download-resources` 返回逐资源 ledger；适配层优先读 `localPath` /
  `local_path` / `file_path`，找不到才用调用前后新增的文件兜底。
- `+search-msg` / `+at-me` 需要消息搜索权益；组织没开时返回权限错误，插件把该能力降级，
  不把「没有结果」说成「没人 @」。

## 人物 ID（人物档案的键）与已知限制

- 消息里的 `senderId` 是人物 ID，原样用作
  `~/.im-standin/profiles/people/dingtalk/<senderId>.md` 的文件名，不 lower、不用
  `senderName`。
- 本人同时保存 userId 与 openDingTalkId；发送时按目标形态选 `--user` /
  `--open-dingtalk-id` / `--chat-id`。若 `get-self` 与通讯录都拿不到 openDingTalkId，
  只能按 userId 判本人；这是已知风险，必须靠 `+search-msg --senders 本人` 与慢车道对账兜。
- 私聊拿不到最近消息时**不拿 chat_id 猜人物档案**，退回会话工作本。

## 校准流程

```bash
dws auth login
python3 scripts/bootstrap.py --probe dingtalk --user-id <userId>
python3 scripts/bootstrap.py --selftest dingtalk <userId>
```

字段或命令变了，写 `~/.im-standin/env.json`：

```json
{ "overrides": { "dingtalk": { "cmd_list_user": ["chat","+chat-messages","--user","{chat_id}","--limit","20"],
                               "f_items": [["messages"]] } } }
```

## 事件式监听

`dws event +listen-im` 是常驻事件流。本 skill 不用它：常驻进程不返回，无法
「命中即退出 → agent 处理 → 重挂」，与单发唤醒模型冲突。账号流改用
`+search-msg --chat-id` 按值守会话收窄，截断时用 `+at-me` 兜 @。

## 值守分诊的能力缺口（spec 0040 / 0067）

- **消息搜索权益**：`+at-me` / `+search-msg` / 本人 @ 自己 都依赖组织开通消息搜索；
  没开通时这些能力降级，面板必须明确显示失败原因。
- **`senderId` 映射不完整**：`get-self` 不保证返回 openDingTalkId，通讯录搜索也可能
  拿不到；拿不到时只按 userId 判本人，不能假装已覆盖。
- **事件流替代**：`dws event +listen-im` 仍是常驻模型，不用于本插件。
