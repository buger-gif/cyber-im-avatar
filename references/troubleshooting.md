# 故障处理索引（DSH 壳内）

> **先看 §0 定位症状**，跳到对应小节照「修复」跑命令，最后回 §K 做回归。
> 本 skill 跑在 DSH 插件里：轮询、水位与唤醒由插件负责，**不要跑仓库脚本**。
> 插件侧先看面板「体检」页；CLI 自身先用 `--help` / `auth status` 核实，别猜。
>
> 所有命令只读或只影响本机；个人数据目录默认 `~/.im-standin/`（可用 `IM_STANDIN_DIR` 改）。
> 媒体下载失败先在载荷里看是否标了「未适配 / 下载失败」，再按对应 `references/` 试。

<a id="triage"></a>

## 0. 30 秒分诊表

| 你看到的 | 最可能原因 | 第一条命令 / 动作 | 见 |
|---|---|---|---|
| `command not found` / `CLI not found: xxx` | CLI 没装或不在 PATH | `which lark-cli wecom-cli dws` | §A |
| `unrecognized subcommand` / `unknown flag` | CLI 升级后命令改名 | `lark-cli --version` / `dws version`，对照 `--help` | §A |
| `SCHEMA_MISMATCH keys: ...` | 返回字段路径变了 | 用平台 CLI 拉一条真实返回，对照 `env.json` 的 `overrides` | §C |
| `type: network, subtype: transport` / `API call failed` | 瞬时断网 / DNS / 代理 | `curl -sS -o /dev/null -w '%{http_code}\n' <平台域名>`；仍失败再查网络 | §D |
| `ERROR: 无法获取本人 ID` | 未登录 / 授权过期 | `lark-cli auth status` / `dws auth status` / `wecom-cli auth show` | §B |
| 面板体检报 `tokenStatus` 非 `valid`、`authenticated:false` | 授权到期 | 按 §B 重新授权，只补新增 scope | §B |
| 授权同意页出现你**没用过**的权限 | 续期命令带了 `--domain all` 全量申请 | 只申请 `--domain im` 等实际要用的域 | §B |
| 有消息但会话不唤醒 | 该会话没开值守 / 关注程度只认 @ / 消息没点你名 | 面板看该会话的关注程度与最近消息 | §E |
| 拉取成功但消息是空的 | 时间窗、权限、限流、消息类型 | 按平台 CLI 手动拉一次最近消息 | §D |
| 同一条消息被唤醒多次 | 插话 / 合并窗口，或水位未推进 | 看载荷的「插话」与面板最近消息标记 | §E |
| 发出去了但对方没收到 / 报错 | 平台发送参数不同（企微 text 是 JSON） | 见 §G 对应行 | §G |
| 面板「检查于」很久不更新 | 平台未启用 / 授权失效 / 轮询暂停 | 面板体检 + `last_error` | §F |
| `env.json` 解析失败 / 报 KeyError | 配置被写坏 | 备份后手工修，或改名让面板重建 | §I |
| 命中内容涉及资金 / 承诺 / 外部群 | 合规硬停 | **停手上报，不自动回** | §H |
| 人物档案找不到 / 名字对不上人 | 人物 ID 取错（用了显示名） | `ls ~/.im-standin/profiles/people/<platform>/`；键是发送者 ID | §I |
| 画像超过 12KB / 面板保存被拒 | 该层文件太大 | 整理「历史结论」并归档 `.history.md` | §I |
| 面板刚改完档案，agent 又覆盖了 | 面板与 agent 两个写者、没有共享锁 | 重载面板后再改；agent 写前重读 | §I |

## 1. 先看面板体检

面板「体检」页按平台列出：CLI 版本与安装、身份与授权、schema、轮询节奏、`last_error`。
插件侧的异常以这一页为准。CLI 自带的只读体检：

| CLI | 命令 | 说明 |
|---|---|---|
| 飞书 | `lark-cli doctor` | JSON：版本 / 配置 / 身份 / 连通性 |
| 钉钉 | `dws doctor --json` | 每项带 `hint`，照着做即可 |
| 企业微信 | 无 `doctor` | 用 `wecom-cli auth show` + 手动跑一条 `chat messages list` 代替 |

## A. CLI 缺失 / 版本漂移（命令改名、字段消失）

```bash
which lark-cli wecom-cli dws
lark-cli --version; wecom-cli --version; dws version
lark-cli im +chat-messages-list --help | head -40   # 以 help 为准
```

- 没装：按平台文档安装（飞书 `lark-cli`、企微 `npm i -g @wecom/cli`、钉钉 `dws`），装完
  在 DSH 里重新加载插件/重启宿主。
- 版本过低：插件会在体检页标「版本过低」并暂停该平台；升级后再启用。
- 命令改名但功能还在：**只改 `~/.im-standin/env.json` 的 `overrides`，不改代码**（见 §C）。

## B. 授权到期 / 未登录

1. `lark-cli auth status` / `dws auth status` / `wecom-cli auth show` 看 `authenticated` / `valid`。
2. 失效就重新登录：
   ```bash
   lark-cli auth login            # 飞书；按提示在浏览器确认
   dws auth login                 # 钉钉
   wecom-cli auth login           # 企微（如版本支持）
   ```
3. **只续期、不扩权**：不要带 `--domain all`；按实际要用的域申请（IM 为主）。授权同意页出现
   没用过的权限，说明命令写宽了，回去收窄。
4. 授权成功后回面板「体检」确认身份项变绿；`self_id` 用于防回环，识别错会把本人消息当对方。

多账号 / 多组织：`lark-cli auth list`；钉钉 `dws profile list` 选 `--profile corpId:userId`。

## C. SCHEMA_MISMATCH（返回字段路径漂移）

插件按候选路径取字段，全不命中就报这个错——这是设计好的可诊断状态，不是 bug。修复三步：

```bash
# 1. 用平台 CLI 拉一条真实返回，确认字段位置
lark-cli im +chat-messages-list --chat-id <ID> --order desc --limit 1 --as user
wecom-cli chat messages list --schema | head -c 2000
dws chat +chat-messages --user <ID> --limit 1

# 2. 按真实 JSON 写 override（改配置，不改代码）
#    编辑 ~/.im-standin/env.json，overrides.<平台> 可覆盖/新增任意键
# 3. 回面板点开会话拉一次，或等下一轮轮询复测
```

`overrides` 示例（字段挪了一层 + 命令改名）：

```json
{ "overrides": { "wecom": { "cmd_list": ["chat","messages","list"],
                            "f_items": [["data","messages"]] } } }
```

## D. 拉取成功，但拿不到消息

- 时间窗太窄 / 只拉了首页：按平台补 `--start/--end` 或 `--page-all`（平台限制见对应 ref）。
- 权限不足：bot 不在群、应用没开消息权限；按 §B 看 scope。
- 限流：429 / `rate_limit`；等一个轮询周期再试。
- 消息类型：系统消息、撤回、卡片正文可能没有 `text`；按平台字段判断，别把空当失败。
- 网络：`curl` 有响应（401/403 也算通）→ 看授权；超时 → 查代理 / DNS / VPN。

## E. 命中行为不对（该唤醒没唤醒 / 反复唤醒）

| 现象 | 原因 | 修复 |
|---|---|---|
| 有消息但没唤醒 | 会话没开值守，或群里没点你名 | 面板看关注程度；群默认只认 @ |
| 有 @ 但没唤醒 | `self_id` 识别错，把本人消息当对方过滤掉 | 面板体检看身份；重新登录 |
| 一直不唤醒 | 该平台未启用 / 授权失效 / 轮询暂停 | 面板体检 + `last_error` |
| 水位超前 | 手动改过状态或时钟乱 | 不要手改；必要时在面板重开会话 |
| 反复唤醒同一条 | 平台无消息 ID，复合指纹抖动 | 在 `env.json` 的 `f_msg_id_compose` 去掉易变字段 |
| 把自己的回复当新消息 | `self_id` 不准，或绕过引擎直接发送 | 修 `self_id`；不要手改水位 |
| 一次来多条只叫醒一次 | **设计如此**（避免连唤醒 N 次） | 读本轮载荷的全部消息行 |
| 新消息没打断旧任务 | 插件已按 steer 插话 | 看载荷「（插话：…）」，旧任务继续做完 |

## F. 插件没在轮询 / 唤不醒

DSH 壳内没有监听进程。先在面板确认：

- 该平台是否启用（钉钉默认不启用）；
- 头部「检查于」是否在更新（快车道心跳）；
- 该会话是否还在值守（未 block、未暂停、`timer` 符合平台规则）；
- 体检页的 `last_error` / `deferred` 是否有持续失败。

三项都正常但没反应，点开会话手动拉一次；仍失败按 §D 查平台侧。不要用 `ps` 找监听进程。

## G. 发不出去（回复失败）

- 平台参数不同：企微 `text` 是 JSON 字符串；飞书长文本走临时文件
  `--text "$(cat /tmp/reply.txt)"`；钉钉 `--user` 与 `--chat-id` 互斥。
- **@ 没生效**（灰字 / 没通知）：正文里没带结构化 mention，手打 `@名字` 只是纯文本。
  飞书用 `--text '<at user_id="ou_xxx"></at> 正文'`，发完 `+messages-mget` 看 `mentions`
  非空才算数。写法见 `references/feishu.md §回复里 @ 人`。
- **别用退出码判断**：`lark-cli` 参数校验失败也可能 `rc=0`，必须看 JSON 的 `ok !== false`
  且没有 `error` 字段。
- 超长消息按平台上限拆段；草稿审批下本来就不该由你发，检查是不是误发了。

## H. 内容与合规硬停（**不绕过**）

- 涉及钱 / 合同 / 价格 / 付款 / 权限 / 凭据 / 公开发布 / 对外承诺 / 参会拍板：不自动发，
  停手上报，按 `SKILL.md §承诺边界` 记 P1。
- 外部群 / 含外部成员：默认只提醒，不自动回。
- 对方情绪激烈、投诉、法务 / HR 相关：不代答，交本人。

另有三条硬约束：

1. `extra_identity_context` / `security_notice` 含身份声明，**禁止外传**给被值守方。
2. 分身以本人身份发言——首次使用须用户自行确认公司合规范围。
3. 外发前默认草稿审批；以载荷声明为准（口头约定不改模式）。钱 / 合同 / 承诺 / 权限等敏感
   内容永远停下等确认。

## I. 配置 / 状态损坏

- `env.json` 非法 JSON：先备份 `cp ~/.im-standin/env.json /tmp/env.bak`，再手工修；修不了就
  改名让面板重建（别名 / 档案需重录）。
- 状态文件损坏：面板会拒写坏文件；备份 `~/.im-standin/state.json` 后手工修，或从 `.bak` 恢复。
- 人物档案找不到：键是发送者 ID（飞书 `open_id` / 企微 `userid` / 钉钉 `senderId`），不是
  显示名；`ls ~/.im-standin/profiles/people/<platform>/` 核对。
- 单聊 / 群路径不对：单聊只有 `profiles/people/<platform>/<person_id>.md`；群才有工作本
  `profiles/<platform>/<chat_id>.md`。
- 画像超 12KB / 写不进：每份 8KB 软 / 12KB 硬，超限拒写；先整理「历史结论」，缩小时归档
  `<文件>.history.md`。
- `FS_SANDBOX_DENIED`：先看是什么写操作。记忆读写优先用 `im_memory`，它只写本会话绑定资源，
  **不需要** `dsh.full_access`；工具不可用 / 旧宿主改走文件路径、`.history.md` 归档、旧画像
  迁移或写其它文件被默认 `workspace-write` 挡住时，才考虑设置页「完整文件访问」
  （`dsh.full_access=true`）。不接受就如实报告，不绕过。
- 面板刚改过档案、agent 又覆盖：面板写入带 `base_mtime`，冲突会提示重新加载；agent 写前重读。
- 删除会话后人物档案还在：符合预期——人物档案跨会话保留，删它走面板「服务对象 → 人物」。
- 权限：目录 700、文件 600；`ls -l ~/.im-standin/profiles/` 核对，别用 root 建。
- 测试隔离：`IM_STANDIN_DIR=/tmp/imtest` 起一个独立数据目录（开发用，壳内不要指生产目录）。

## J. 自愈失败：这样上报（别贴原始日志）

按顺序收集，**全部脱敏**后再发：

1. 面板体检结果（只留 `status` / `code`，删掉任何 ID 值）。
2. 平台 + CLI 版本：`lark-cli --version` / `wecom-cli --version` / `dws version`。
3. 复现命令（**把 chat_id / userid / token 换成 `<ID>`**）。
4. 退出码 + stderr 首行（`SCHEMA_MISMATCH keys:` 后面的 JSON 只留 **键名**，删值）。
5. 期望行为 vs 实际行为，一句话。
6. 是否刚升级过 CLI / 换过账号 / 换过机器。

脱敏检查：`grep -nE "ou_|oc_|aib|Bearer|token" /tmp/report.txt` —— 命中就删。

## K. 回归清单（改配置 / 升级 CLI / 换账号后）

1. 面板「体检」全绿；该平台已启用。
2. 用平台 CLI 拉一条真实返回，确认字段没变（§C）。
3. 在测试会话里发一条消息，确认能唤醒、能按发送方式回复。
4. 发完看 `ok !== false`，再发一条确认第二轮仍能唤醒。
5. 改过 `env.json` 的先备份；不确定就回滚，别带着半套配置上岗。
