# 0091 im_watch 按精确 ID 开值班

> 状态: 已验收
> 编号: 0091
> 版本: 1.2.0
> 关联: `docs/specs/contracts/01-api.md`、`SKILL.md`、`dsh-plugin/README.md`

## 背景

`im_watch` 只在 `state.chats` 里按名称 / chat_id 找会话（spec 0073）。长期没互动的私聊不在
`+chat-list` 第一页，没同步进本地 state，于是：传真名 `not_found`；传精确 `oc_…` chat_id 也
`not_found`，提示却写「或改用 chat_id」（chat_id 同样要先在 state 里存在）。而 `watchChat()`
本身会 `ensureChat` 建会话，面板「加入值守」能开成功。agent 能发消息却开不了值班，是工具缺能力。

底层适配器已认飞书 `ou_` open_id：读最近消息 / 时间窗 / 发消息 / 发卡片在 `ou_` key 下都走
`--user-id`。`lark-cli contact +search-user --user-ids ou_… --as user` 返回 `p2p_chat_id`，且
`lark-cli im chats get --chat-id oc_… --as user` 对私聊返回 `chat_mode="p2p"`（实测）。

## 目标与非目标

- 目标：`im_watch` 传平台精确 ID 时不必先在本地同步，直接走 `watchChat()` 开值班；飞书
  `ou_…` open_id 归一成可轮询、可发送的会话，优先用校验过 `chat_mode=p2p` 的 `oc_…`。
- 目标：名称定位、歧义回候选、`kind_mismatch`、`blocked`、`paused`、平台不支持、不发任何消息
  的语义全部不变。
- 非目标：不按名字在线猜人（不做在线通讯录搜名字）；不改 `resolveJoinDefault` 规则；不加
  state / 配置键 / 路由 / 端口；不改发送路径；不批量开；不主动私聊开场。

## 方案

### 1. 精确 ID 判定（`lib/watch-tool.js`）

`watchViaTool()` 先查本地精确 `chat_id`（命中走原逻辑）；未命中时按平台判定「查询是不是 ID」：

| 平台 | ID 形态 | 处理 |
| --- | --- | --- |
| 飞书 | `oc_…` | 会话 ID；适配层 `im chats get` 拿 `chat_mode` 与群名（拿不到就按入参 / 默认 p2p） |
| 飞书 | `ou_…` | 用户 open_id；`resolveUserChat()` 反查 `p2p_chat_id` + 真名，校验 `chat_mode=p2p` 后用 `oc_…`；做不到才回退 `ou_…` key |
| 企业微信 | 无空白的 ASCII 标识（`[A-Za-z0-9][A-Za-z0-9_.@-]{2,63}`） | 原样当 `chat_id` 交给 `watchChat()`（企微单聊 chat_id 通常就是对方 userid） |
| 钉钉 | `cidr…` / `Dd…` / 其他 ASCII 标识 | 原样交给 `watchChat()`，由适配器 `dingtalkTarget()` 选 `--group` / `--open-dingtalk-id` / `--user` |

不是 ID 形态的才走原名称解析：精确 → 大小写不敏感精确 → 唯一子串；`not_found` 文案改为「没找到
该会话：本机已同步列表里没有匹配的名称，也不是可识别的会话 ID」，不再误导「改用 chat_id」。

`kind` 缺省 p2p。飞书 `ou_…` 与钉钉 `Dd…` / userId 只可能是私聊，`kind=group` 报
`kind_mismatch`（`actual_kind:"p2p"`）；飞书 `oc_…` 若平台元数据说 group 而传 `kind=p2p` 也报
`kind_mismatch`。未知 ID 拿不到平台元数据时不假装校验过。未知的企微 / 钉钉群 ID 需显式
`kind=group`。

### 2. 直接走 `watchChat()`

解析出目标 `chat_id`（`oc_…` 优先，回退 `ou_…` / 原 ID）、`name`、`kind` 后调用
`app.watchChat(platform, chatId, {reason:"tool", name, kind, workspace})`：

- `workspace`：目标在本机已登记且已绑定则为 `""`（不覆盖）；否则一律
  `resolveJoinDefault(state.listChats(), config)`，与面板同一条规则。
- 归一后的 `oc_…` 在本机已有记录（含 blocked）就走已知会话校验；`blocked` 不开、`paused` 不开。
- 幂等：`watchChat` 的 `already` / `wasWatching` 判定不变；重复调用用同一输入不重复开场。
- 未知 ID 被建出来后由现有 `openAfterJoin()` 先 `pollChat(force:true, wake:false)`（失败重试一次）
  再开场（spec 0068）；`openAfterJoin()` 返回值增加可选 `probe_error`，工具在 `hint` 里原样带出
  「开场前没拉到最近消息：…」，不把没拉到静默当成功。探到私聊对方消息时顺手用发送者名补真名
  （仅当名字仍是占位 chat_id）。

### 3. 适配层（`lib/im.js`）

仅在飞书 `ADAPTERS.feishu` 增两个只读命令模板：

- `cmd_user_by_ids`: `contact +search-user --user-ids {ids} --as user`
- `cmd_chat_get`: `im chats get --chat-id {chat_id} --as user`

新增 `Adapter.resolveUserChat(openId)`：按 `open_id` 精确匹配返回项，取 `localized_name|name`
与 `p2p_chat_id`；有 `p2p_chat_id` 时调 `getChatInfo()`，只有 `chat_mode` 归一为 p2p 才返回该
`oc_…`；取不到 / 非 p2p 返回 `chat_id:""` 让工具回退 `ou_…`。新增 `Adapter.getChatInfo(chatId)`：
返回 `{ok, kind, name, mode}`，失败不抛错。两方法在非飞书或命令不可用时返回 `unsupported`。

### 4. 文案与口径

`WATCH_TOOL.description` / 参数描述、`SKILL.md §在 agent 会话里开值守`、`dsh-plugin/README.md
§在 agent 会话里开值班`、`README.md` 工具段同步「名称或精确 ID（飞书 `oc_`/`ou_`）」；契约
`01-api.md` 的 `/api/watch` 行补 `open.probe_error`。

## 取舍

| 备选 | 否掉的理由 |
| --- | --- |
| 只把 `ou_` 原样当 key，不换 `oc_` | 能在适配层跑通，但会话名、群/私聊判定、账号流都拿不到；能校验成 `oc_` 就用 `oc_` |
| 未知 ID 先 `im chats get` 失败就拒绝 | 多一次在线调用且把「CLI 暂时不可用」误判成「ID 不存在」；仍走 `watchChat`，probe 失败进 `hint` |
| 按名字在线搜通讯录 | 同名 / 近似名会猜错人，超出本人点名范围（spec 0073 非目标） |

## 影响面

- 代码：`dsh-plugin/lib/watch-tool.js`、`dsh-plugin/lib/im.js`、`dsh-plugin/lib/app.js`、
  `dsh-plugin/lib/index.js`；测试 `dsh-plugin/tests/watch-tool.test.mjs`、`dsh-plugin/tests/im.test.mjs`
- 载荷影响：无新增载荷行；`SKILL.md` 同段改写，净字数不增
- 契约：`docs/specs/contracts/01-api.md`
- 用户可见：`im_watch` 传精确 ID（含 `ou_`）可直接开值班；错误提示更准
- 兼容：老 state 不变；未知 ID 才新建会话，缺省 kind p2p；`ou_` 回退 key 与存量
  `feishu:ou_…` 先例一致

## 验收

- [ ] 单测：本地无此会话 + 精确 `oc_…` → `ok:true`，state 生成该会话且 `watching=true,timer=1,target=true`，
      开场会话绑定 `dsh_session`；重复调用 `already:true` 不重复开场
- [ ] 单测：`ou_…` 经适配器换成校验过的 `oc_…` 且拿到真名；适配器失败时回退 `ou_…` key 仍可开
- [ ] 单测：名称歧义 / `kind_mismatch` / `blocked` / `paused` / 平台不支持 / 非法 kind 行为与原先一致
- [ ] 单测：真 `not_found` 只给「没找到该会话」新文案；未知 ID 的 probe 失败出现在 `hint`
- [ ] 隔离实测：临时数据目录（非主 DSH）里用真实 `lark-cli` 对之前发过消息的会话按 `oc_…` 开值班成功
- [ ] `cd dsh-plugin && node --test`、`python3 tests/run_tests.py`、`bash scripts/gate.sh --quick` 全绿

## 风险与回滚

- 风险：企微 / 钉钉 ID 形态未真机实测；ASCII 名字可能被当 ID 直接建会话，probe 失败会写进
  `hint` 且 session 仍开着，可在面板移除值守。
- 回滚：还原 `watch-tool.js` 的 ID 兜底与相关文案；新增 state 会话手工 unwatch / 删除即可，
  无 schema 迁移。
