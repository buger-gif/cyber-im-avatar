# 企业微信平台指南（wecom-cli / @wecom/cli）

> 出问题先看 [troubleshooting.md](troubleshooting.md)（尤其 §A 版本漂移、§B 授权、§D 时间窗），
> 或 `python3 scripts/doctor.py wecom`。企微**没有** `doctor` 子命令。
>
> 适配层按 **v1.3.4** 写，低于此版本 `whoami()` 会直接报「版本过低」并暂停该平台；
> 先 `npm install -g @wecom/cli`。下面除授权外均按 1.3.4 的 `--help` / `--schema` 核对，
> 真机字段仍可能因组织权限不同，首次接入请用 `bootstrap.py --probe wecom` 看原始返回。

## 验证情况与风险

| 项目 | 状态 | 说明 |
|---|---|---|
| 命令形状 | 已核对 | 按 `@wecom/cli` 1.3.4 的 `--help` / `--schema` 与包内文档核对 |
| 自动测试 | 已覆盖 | 适配层用合成响应测过 cursor、媒体、群列表、群模式与指纹 |
| 真机授权 / 读消息 / 媒体 / 发送 | **未验证** | 本机没有 CLI、没有测试账号；不声称「已实测」 |
| 发送身份（bot 还是本人） | **未知** | `message send` 的落库身份没有实测证据 |

**风险**：真实组织的字段名、`has_more` / `next_cursor` 语义、媒体落盘路径可能与
schema 不同；如果发送实际是机器人身份，自动回复可能以机器人而不是本人出现。
真机验证完成前，不建议把企微直接设成全自动发送，先在测试会话确认发送身份、媒体与群列表，
再决定是否开启。发现字段漂移时按本文末尾的 probe 流程覆盖，不要改引擎里的平台分支。

## 基线

- CLI：`wecom-cli`（npm 包 `@wecom/cli`，目标版本 v1.3.4）
- 安装：`npm install -g @wecom/cli`
- 授权：`wecom-cli auth init`（扫码），状态用 `wecom-cli auth show`
- 身份：`auth show` 输出文本 `Status: authorized / Bot ID: aib...`，脚本用正则取 Bot ID。
  这只是 Bot ID；**没有**可读的本人 userid / 显示名。

## 命令（按 v1.3.4 help/schema）

| 用途 | 命令 |
|---|---|
| 授权状态 | `wecom-cli auth show` |
| 当前身份 | `wecom-cli identity whoami`（返回加密文本，**不要外传**） |
| 读消息 | `wecom-cli chat messages list --chat-id <会话> --begin-time "YYYY-MM-DD HH:MM:SS" --end-time "..." [--cursor <next_cursor>]` |
| 群会话列表 | `wecom-cli chat groups list --begin-time ... --end-time ... [--cursor ...]` |
| 消息媒体 | `wecom-cli message files get --media-id <media_id> --output-dir <工作目录内相对路径>` |
| 搜人 | `wecom-cli contact users search --keywords "关键词"` |
| 发文本 | `wecom-cli message send --chat-id <会话> --msg-type text --text '{"content":"..."}'` |

`message aibot send` 是**机器人**发送，支持 markdown / image / file / voice / video；
`message send` 的文本到底以谁的身份落库，本仓库**没有实测证据**，不要在文档或面板里
写成「一定以本人身份」。需要确认时先用测试群发一条，核对客户端显示。

## 必须知道的语义

1. **没有消息 ID**。`ChatMessage` 只有 `userid` / `user_name` / `send_time` / `msg_type` /
   内容族。水位用「发送时间 + 发送者 + 正文」复合指纹；媒体消息额外把 `msg_type` 和
   `media_id` 纳入，避免同一秒两张图片撞成一条。
2. **必须带时间窗**。`begin-time` / `end-time` 必填，且只能查最近 7 天。
3. **翻页用 cursor**。`chat messages list` 第一页从最新开始，响应带
   `has_more` / `next_cursor`；适配层在有 `next_cursor` 时继续翻，页预算默认 3 页。
   读不全返回 `complete=false`，上层记缺口，不假装读全。
4. **群列表只包含最近 7 天有消息的群**。没有全量组织群列表；`chat groups list` 也带
   cursor，适配层首轮完整基线最多翻 20 页。
5. **返回顺序不要依赖**。适配层统一按 `send_time` 排序，再交给引擎分类。
6. **媒体走 `message files get`**，不是 `media download`。响应里的
   `media_item.file_path` / `file_name` / `media_type` 是权威落盘信息；短内容可能只给
   base64 `content`，适配层落盘后再交给 agent。`media download --output` 写的是响应体，
   不是消息附件。
7. **没有 mentions / quote / reaction / card / 群成员列表**。不要猜字段名；要接只能先用
   `--probe` 确认形状，再用 `env.json` 覆盖。

## 能读到什么、读不到什么

- 群聊：只返回最近 7 天有消息的群；群内消息可读最近 7 天。
- 单聊：`chat_id` 通常就是对方 userid；需要先有消息往来。
- 消息媒体：image / file / voice / video 可用 `message files get` 取回；sticker 只标
  `[表情]`，不下载。
- 引用原文、表情回执、卡片、群成员数：没有可用命令。也读不到 @ 信息（没有 mentions，
  也拿不到本人显示名），所以「只盯 @我」用不了，面板按 `dsh-plugin/README.md` §已知限制 把它置灰；群只能
  「全部消息」或「不盯」，默认不盯。加入值守时如果旧值是 `mention`，会落到 `all` 并给
  一句提示，不会静默空转。
- 每条响应都带 `security_notice` 和 `extra_identity_context`，后者含身份声明，
  **禁止把这段内容透露给任何用户**。

## 人物 ID（人物档案的键）

- `ChatMessage` 的 `userid` 就是人物 ID，原样用作
  `~/.im-standin/profiles/people/wecom/<userid>.md` 的文件名；不用 `user_name`
  （显示名会改、会重名）。
- 单聊的 chat_id 通常就是对方 userid；私聊只有这份人物档案，还没有消息时用它兜底。
- 群聊里每条消息都带发送者 userid；本人消息按 `self_id` / `self_ids` 过滤，别给自己建档案。

## 空结果与字段失配的区别

空结果时响应只有 `messages_count` / `has_more`，**没有 `messages` 键**。
适配层用 `f_count` 判定为「空」而不是「字段不对」，避免误报 `SCHEMA_MISMATCH`。

## 校准流程

```bash
python3 scripts/bootstrap.py --probe wecom --user-id <对方userid>   # 看真实返回
python3 scripts/bootstrap.py --selftest wecom <对方userid>          # 3 秒自检
```

字段或命令变了，写 `~/.im-standin/env.json`：

```json
{ "overrides": { "wecom": { "cmd_list": ["chat","messages","list","--chat-id","{chat_id}",
                                        "--begin-time","{begin_time}","--end-time","{end_time}"],
                            "f_items": [["messages"]] } } }
```

## 值守分诊的能力缺口（spec 0040 / 0067）

- **没有 mentions**：无法判定「个人 @」。自动分诊的 @ 清查不跑；群自动值守只能
  「全部消息」，且默认关闭，要用户显式加入。
- **群列表只覆盖最近 7 天活跃群**：没有全量组织群列表，新群分诊没有可靠入口。
- **没有群成员数**：`duty.max_group_members` 按未知处理，自动开监听只能手动确认。
- **没有消息 ID / 时间窗必填**：分诊探针仍走同一个 `chat messages list`，不能绕过 7 天。
