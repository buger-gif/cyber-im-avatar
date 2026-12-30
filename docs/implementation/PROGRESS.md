# PROGRESS — 当前断点

> **新会话第一读取点。** 这份文件只回答三个问题：现在到哪了、什么被挂起了、下一步动哪里。
> 写法见 `docs/AGENTS.md`：活文档，就地改写，不做历史（历史在 `docs/implementation/log/`）。

## 更新时间

2026-12-30 — 2.1.0 发布（0106）：面板准入改认 DSH 路由鉴权传入的 peer，不再要求连接回环 / Host 为 localhost；`x-im-token` 兜底保留本机三道校验，token 与 peer 同在时 peer 优先；页面接口注入改相对路径以适配前缀剥离代理。Node 667 + Python 217 全量 gate 绿；隔离 0.4.0-rc.1 外部 Host + DSH cookie 由 403 变 200，无 cookie 401、未受信 Host 403；绑定非回环网卡后用真实浏览器打开，侧边栏与面板正常、页面内接口 200；publish run 52716883296 成功（4m37s），npm latest 2.1.0、tag v2.1.0、市场索引指向（fd13abe）、GitHub Release v2.1.0 已建；真实服务器复验挂账 25。
2026-12-28 — 2.0.0 发布（0104 + 0105）：DSH 0.4 适配并只支持整个 0.4.x（`>=0.4.0-rc.1 <0.5.0-0`，小版本不重发包），删除 `ws.path` / `ws.status()` / `selectionFor` / 0.2 鉴权旧分支；工作区改读 0.4 默认环境主目录，图片模型优先 `agent.model.current()`；Node 664 + Python 217 全量 gate 绿，隔离 0.4.0-rc.1 宿主复验通过；publish run 52244534052 成功（2m43s），npm latest 2.0.0、tag v2.0.0、市场索引指向（aa663aa）、GitHub Release v2.0.0；真机挂账 20。
2026-12-25 — README 补值班入口总览（用户请求）：讲清自动触发（新群自动分诊）与手动触发（面板 / `im_watch` / IM 自 @ 启动 / 手动重判）的触发场景、周期、硬门与各种情况；补 `already` 不消费启动关键词的说明，加周期一览；文档预算 README 341→435、PROGRESS 190→210；`bash scripts/gate.sh --quick` 全绿。
2026-12-24 — 屏蔽后自 @ 启动值守（0103，1.5.0）：本人 @ 自己 + 启动关键词是最强操作，blocked 会话命中先解除屏蔽再照常拉起；其余三路与自动分诊仍不进，企微无跨会话搜索需先取消屏蔽；新增 2 项回归，Node 669 + Python 217 绿；publish run 51538268394 成功，npm latest 1.5.0、tag v1.5.0、市场索引已指向；真机挂账 24。
2026-12-22 — 1.4.0 发布（0098–0102，Node 667 + Python 217 全量 gate 通过）：自动分诊四个入口每次判断前实时查群人数，失败、未知、0 或超限统一系统忽略并撤 review 监听；成功压缩后缺失快照经 pre-step 移入当次请求，待投同哈希不重复排、不额外空转。publish run 51026159696 的发布步骤已成功；首轮 npm 版本自检因传播延迟超时后重跑 attempt 2 成功，npm latest 1.4.0、tag v1.4.0、市场索引已指向；真机与请求溢出 retry 仍挂账 21。
2026-12-21 — 开源前技能 / 载荷口径对齐（0100，1.4.0）：SKILL 顶部覆盖 `/cyber-im-avatar` 开场，受限工具列出当前 5 个（`session_send` 常驻）；参考修观察期按设置、载荷引语与内部符号 / 仓库路径 / 开发项；新增 3 项文本守卫，Node 655 + Python 217 绿，prompt 与载荷读数不变。
2026-12-21 — 固定已有会话值守（0099，1.4.0）：值守详情可固定 / 换绑 / 解除固定到已有普通 DSH 会话（`chats[].session_pinned`，默认 false、state 版本仍 2）；固定态不保温、不因闲置 / 丢失 / 换工作区重开、不自动退役或收尾，解析缺失 / 被别的宿主锁 / 无工作区时明确失败且保留绑定与待回；新增 `POST /api/chat/session/pin`、面板入口与契约，655 + 214 绿。真机未验，见挂账 23。
2026-12-21 — 注入后的载荷瘦身（0098，1.4.0）：投影已确认的工作本 / 人物档案从载荷删去路径与“已附原文”标记（快照题头保留类别 / 标题 / ID；未确认 / 未装下 / 缺失仍给路径）；开场与保温轮改说“已附或上面列出”，收尾判断同指已附原文并去掉“沙箱拒绝”旧措辞。注入前言 5 行 199 字 → 4 行 136 字，工具描述 166 → 157 字；
新 fixture wake-first-attached 13 行 539 字、warm-attached 9 行 507 字，warm 路径态 13 行 723 → 715 字；Node 637 + Python 214 绿，随 1.4.0 发布。
2026-12-21 — 1.3.1 发布（0096 + 0097）：已附原文的普通起草 / 回复不读记忆参考；只有要写 / 整理、归属或隐私拿不准、原文没附 / 过期、旧画像迁移、`im_memory` 不可用 / 报错时查相关小节，L0 保留层级、工具、权限与容量硬边界。随包 skill 去掉 spec 编号、日期、抽样计数与自动测试覆盖表，只留命令、坑位与未验证提醒。631 + 214 绿，full gate 通过；publish run 50753061972 成功，npm latest 1.3.1，tag v1.3.1，市场索引已指向（验证边界：自动测试只验技能文本，未做真实值守会话的按需读行为端到端采样）。
2026-12-21 — 1.3.0 发布（0095 自动注入与受限记忆工具）：载荷前经 `agent.inject` 排队当前绑定
完整原文（群本 + 相关人物≤5，单聊仅对方；24 KiB 首份装不下即停），只认 post-commit /
projection，成功压缩后重读补缺；新增 `im_memory` 无路径、当前绑定整份读写、保护发言权，
不需 `dsh.full_access`。631 + 205 绿、full gate 通过，publish run 50736478653 成功、npm
latest 1.3.0、tag `v1.3.0`、市场索引已指向；真机单聊快照提交在唤醒前，其余见挂账 21。
2026-12-16 — 1.2.1 发布（0092 + 0093 + 0094）：索引迟到不再漏投 @、停机追平、面板鉴权认 peer，
`README.md` 与面板补「叫醒要多久」。611 绿，publish run 49712722741 成功，npm latest 1.2.1，
tag `v1.2.1`，市场索引已指向。真机挂账：桌面端热挂看 401 横幅；隔离实例停 20 分钟再恢复。
2026-12-16 — 停机追平与漏投可见（0094）：0093 的重读窗只算「一跳」，起点被
`STREAM_MAX_LOOKBACK_SEC`（15 分钟）夹到 `now-15min`，宿主睡眠 / 重载 20 分钟叠加 7 分钟索引
延迟就整段掉出窗外；过期行又被 `expireOutOfWindow()` 清空正文，面板只剩标签、无法人工补。
改：追平窗 15 分钟 → 2 小时（更久才 `truncated_at` + `@我` 兜底）、落后超一窗的那一跳
`page-limit` 4 → 12（避免退化成 69 个会话逐会话补拉）、过期行保留正文并记 `missed_at`。
稳态请求量不变（一跳一次、一页、实测 2.6s）。85 条 stream/state 绿。真机挂账：隔离实例停 20 分钟再恢复。
2026-12-16 — 修复搜索索引迟到导致 @ 静默漏投（0093）：飞书搜索索引实测延迟 30s–7 分钟
（10:36 的群 @ 到 10:43 才可检索，10:43:13 手动重开面板才补投，迟 434s；96 条命中 median 88s /
p90 199s / >120s 24 条）。根因：快车道只重读 120s、`last_epoch` 水位挡掉迟索引行、对账 10 分钟
与触发窗 600s 等长使 `expireOutOfWindow()` 在投递前清空。改：重读窗 900s、触发窗 1800s、水位只挡
「见过」或「超窗」、`seen` 50 → 200。610 绿，`gate.sh --quick` 全绿。真机项挂账：桌面实例重载
插件后观察 24h 迟到投递与 `runtime.stream.missed`。
2026-12-15 — 修复热拔插插件后面板长时间 401（0092）：插件不再自调 `connection.admit`
（Cordis 下抛 `cannot get property "connection.authentication" without inject`），改认
`webServer` 已裁决的 peer（handler 第三参数）；面板 401 不再自动 reload，400ms 重试一次，
错误条跟着 tick 自愈。隔离实例 0.3.0-rc.2 实测：带 DSH cookie 不带插件 token 返回 200 且
`auth-dsh` 落日志，不带 cookie 仍是路由闸的纯文本 401；`node --test` 全绿（`panel-auth` 15 条）。
真机热挂项挂账：需在桌面端热挂一次看横幅是否不再出现、刷新前接口是否恢复。
2026-12-15 — 1.2.0 发布（0091 im_watch 精确 ID 开值守）：`chat` 支持飞书 `oc_` / `ou_`、企微与
钉钉 chat_id / 用户 ID；本地未同步也直接走 `watchChat`，`ou_` 校验成 p2p 才换 `oc_`，换不到
回退 `ou_`；开场 probe 失败进 `hint` / `open.probe_error`。605 + 205 绿，隔离实测 chat_id /
open_id 两条路都开成（watching/timer/target/dsh_session/recent/真名），未发任何消息；
publish run 49492382789 成功（3m10s），npm latest 1.2.0，tag `v1.2.0`，市场索引指向；真机项见下。
2026-12-14 — 1.1.1 发布：`engines.dsh = ">=0.2.2-rc.5 <0.4.0-0"`（0090）。宿主自己的规则是
「有 `engines.dsh` 就它单独决定、DSH peer 被忽略；两者都没有 = 任何版本都放行」，此前清单只有
`node`，等于对 DSH 版本没有承诺；上界必须写 `<0.4.0-0`——宿主用 `includePrerelease: true` 匹配，
`<0.4.0` 会放进 `0.4.0-rc.1`。publish run
[49230606349](https://github.com/buger-gif/cyber-im-avatar/actions/runs/49230606349) 成功（2m51s），
npm latest 1.1.1（`engines` 已带 dsh 区间）、tag `v1.1.1`、市场索引已指向；真机项挂账。
2026-12-14 — 1.1.0 发布：DSH 0.3 适配（0089）＋ `workspace_open` 不限调用方（0087）＋ 非值守
会话工具开关（0088）一起进 MINOR。0089：`requestAuthorized` 改三级探测（`x-im-token` →
`connection.admit` 只认带 `peer` 的返回 → 0.2 的 `requestRejection` 兜底），路由注册显式
`auth: "required"`；`panel-auth` 测试 7→12 条、插件 590 绿、skill 205 通过。publish run
[49219705945](https://github.com/buger-gif/cyber-im-avatar/actions/runs/49219705945) 成功（3m2s），
npm latest 1.1.0、tag `v1.1.0`、市场索引已指向；真机项挂账。
1.0.1（复审修正）与 1.0.0（0083–0086）已于 2026-12-11 发布，细节见 `CHANGELOG.md`。

## 最近批次

| 日期 | 主题 | 证据 |
| --- | --- | --- |
| 2026-12-30 | 服务器 Web 部署适配（0106，2.1.0 发布）：`admitPanelRequest` 对 DSH 已鉴权的 peer 不再查回环 / Host，只留 `x-im-token` 兜底本机三道校验且 peer 优先；`IM_STANDIN_API` 注入改相对路径，适配前缀剥离代理；Node 面板鉴权 7 条绿；隔离 0.4.0-rc.1 外部 Host cookie 200、无 cookie 401、未受信 Host 403；非回环网卡真实浏览器面板与接口 200；publish run 52716883296 成功（4m37s），npm latest 2.1.0、tag v2.1.0、市场索引指向（fd13abe）、GitHub Release v2.1.0 已建；真实服务器复验挂账 25 | `dsh-plugin/lib/{panel-auth,index}.js`、`dsh-plugin/web/panel.js`、`dsh-plugin/lib/client.js`、`dsh-plugin/scripts/demo/fixture.mjs`、`dsh-plugin/tests/panel-auth.test.mjs`、`docs/architecture/01-shape.md`、`docs/decisions/implemented/0027-面板准入交给DSH会话.md`、`docs/specs/archive/0106-服务器Web部署适配.md`、`README.md`、`dsh-plugin/README.md`、`SECURITY.md`、`CHANGELOG.md` |
| 2026-12-28 | DSH 0.4 适配 / 只跟新版（0104 + 0105，2.0.0 发布）：`engines.dsh` 收窄为 `>=0.4.0-rc.1 <0.5.0-0`（整个 0.4.x，小版本不重发包），旧 0.2 / 0.3 / 0.4.0-alpha 留在 1.5.0；删 `ws.path` / `ws.status()` / `selectionFor` / 0.2 鉴权与 `connection` 注入；工作区只读 0.4 默认环境主目录，图片模型优先 `agent.model.current()`；Node 664 + Python 217 绿、全量 gate 绿；隔离 0.4.0-rc.1 实例验证挂载、全局注入、401 / peer 200、`/api/workspaces` 与工具主目录解析通过；publish run 52244534052 成功（2m43s），npm latest 2.0.0、tag v2.0.0、市场索引已指向、GitHub Release v2.0.0；真机挂账 20 | `dsh-plugin/lib/{workspaces,workspace-tool,turns,panel-auth,index}.js`、`dsh-plugin/package.json`、`dsh-plugin/tests/{panel-auth,workspaces,workspace-tool,turns,manifest}.test.mjs`、`docs/specs/archive/{0104-DSH0.4适配,0105-DSH只跟新版}.md`、`AGENTS.md`、`dsh-plugin/README.md`、`docs/architecture/03-runtime.md`、`CHANGELOG.md` |
| 2026-12-25 | README 补值班入口总览（用户请求）：自动触发 / 手动触发的入口、周期、硬门与各种情况；`already` 不消费启动关键词；文档预算 README 341→435、PROGRESS 190→210；`python3 scripts/verify_docs.py` 与 `bash scripts/gate.sh --quick` 全绿；未改代码、未发版 | `README.md`、`dsh-plugin/README.md`、`scripts/doc_budgets.json`、`docs/implementation/log/2026-12-25.md` |
| 2026-12-24 | 屏蔽不挡自 @ 启动（0103，1.5.0）：扫描不再跳过 blocked，命中解除 blocked / blocked_at 后照常启动，`command.result` 不再产出 blocked；其余屏蔽三路不变；Node 669 + Python 217 绿，publish run 51538268394 成功，npm latest 1.5.0、tag v1.5.0、市场索引指向；真机挂账 24 | `dsh-plugin/lib/poller.js`、`dsh-plugin/tests/poller.test.mjs`、`docs/specs/archive/0103-屏蔽不挡自at启动.md`、`docs/specs/contracts/{01-api,02-storage,03-config}.md`、`docs/architecture/02-data.md`、`dsh-plugin/README.md`、`README.md`、`AGENTS.md`、`CHANGELOG.md` |
| 2026-12-21 | 开源前缺陷收尾（0101 + 0102，1.4.0）：自动分诊 `added` / `mentioned` / `sweep` / `review` 判断前实时取群人数（每事件一次），失败、未知、0 或超限统一系统 ignore，review 撤监听 / 计时器 / 在飞轮，手动入口保持；成功压缩后补排缺失快照由 `agent/pre-step` 移入当次决定（已认领后、runtime context 前），待投同哈希不重排也不算已提交，不额外空转；Node 667 + Python 217 绿，真机与请求溢出 retry 挂账 21 | `dsh-plugin/lib/{poller,turns,memory-context}.js`、`dsh-plugin/tests/{poller,turns,memory-context}.test.mjs`、`docs/specs/archive/{0101,0102}-*.md`、`docs/specs/{README,archive/README}.md`、`docs/specs/contracts/02-storage.md`、`docs/architecture/{02-data,03-runtime}.md`、`dsh-plugin/README.md`、`CHANGELOG.md`、`docs/audits/{2026-12-17-member-count-cache,2026-12-21-0095-compaction-timing}.md` |
| 2026-12-21 | 开源前技能 / 载荷口径对齐（0100，1.4.0）：SKILL 的受限工具对齐当前 5 个并覆盖 `/cyber-im-avatar` 开场；参考修按设置的观察期与载荷引语，去内部符号 / 仓库路径 / 开发项；新增 3 项文本守卫，655 + 217 绿，prompt 不变 | `SKILL.md`、`references/{feishu,shell,speech,troubleshooting,wecom}.md`、`tests/run_tests.py`、`CHANGELOG.md`、`docs/specs/archive/0100-开源前技能对齐.md`、`docs/specs/archive/README.md` |
| 2026-12-21 | 固定已有会话值守（0099，1.4.0）：会话详情新增固定 / 换绑 / 解除固定已有普通 DSH 会话（`session_pinned` 默认 false，state 版本仍 2）；固定态不保温、不因闲置 / 丢失重开、不退役或收尾，工作区跟随固定会话 cwd；解析缺失 / 写锁冲突 / cwd 缺失明确失败且不丢绑定与待回，固定态拒绝重开会话与不同目标工作区；新增 `POST /api/chat/session/pin`，面板入口与契约同步；655 + 214 绿，真机挂账 23 | `dsh-plugin/lib/{state,turns,poller,app}.js`、`dsh-plugin/web/panel.js`、`dsh-plugin/lib/client.js`、`dsh-plugin/tests/{app,poller,state,turns}.test.mjs`、`docs/specs/archive/0099-固定已有会话值守.md`、`docs/specs/archive/README.md`、`docs/specs/contracts/{01-api,02-storage}.md`、`docs/architecture/03-runtime.md`、`dsh-plugin/README.md`、`CHANGELOG.md` |
| 2026-12-21 | 1.3.0 发布（0095 自动注入与受限记忆工具）：群工作本先 + 相关人物≤5 / 单聊对方或兜底本；只运输完整原文、24 KiB、只认 post-commit 与真实 projection、成功压缩补缺；新增 `im_memory` 精确版本整份读写，绑定会话授权、保护发言权、不用 `full_access`；631 + 205 绿，full gate 通过，publish run 50736478653 成功，npm latest 1.3.0，tag `v1.3.0`，市场索引指向；真机保温轮确认单聊完整档案快照提交、账本 hash 一致且未重读文件，其余挂账 | `dsh-plugin/lib/{memory-context,memory-tool,prompt,state,turns,tool-access,index}.js`、`dsh-plugin/tests/{memory-context,memory-tool,turns}.test.mjs`、`docs/specs/archive/0095-自动注入与受限记忆工具.md`、`docs/specs/contracts/{02-storage,03-config}.md`、`docs/architecture/{01-shape,02-data,03-runtime}.md`、`SKILL.md`、`references/{memory,troubleshooting}.md`、`README.md`、`dsh-plugin/README.md`、`dsh-plugin/web/panel.js`、`dsh-plugin/lib/client.js`、`CHANGELOG.md`、`dsh-plugin/market/index.json` |
| 2026-12-16 | 1.2.1 发布（0092 + 0093 + 0094）：0093 重读窗 120s→900s、触发窗 600s→1800s、`seen` 50→200；0094 追平窗 15min→2h、`page-limit` 4→12、过期行保留正文并记 `missed_at`；0092 面板鉴权认 WebServer 裁决的 peer，401 改 400ms 重试 + tick 自愈；README 与面板补「叫醒要多久」；611 tests 全绿，publish run 49712722741 成功，npm latest 1.2.1，tag `v1.2.1`，市场索引指向 | `dsh-plugin/lib/{poller,state,panel-auth,index}.js`、`dsh-plugin/web/panel.js`、`dsh-plugin/lib/{client.template,client}.js`、`dsh-plugin/tests/{stream,state,panel-auth}.test.mjs`、`README.md`、`dsh-plugin/README.md`、`docs/specs/archive/009{2,3,4}-*.md`、`docs/specs/contracts/02-storage.md`、`docs/architecture/02-data.md`、`CHANGELOG.md`、`dsh-plugin/market/index.json` |
| 2026-12-16 | 搜索索引迟到不再漏 @（0093，1.2.1）：实测飞书搜索索引延迟 30s–7min，快车道 120s 重读窗把迟到命中永久甩出窗口、`last_epoch` 水位再挡一次、对账 10min 与触发窗 600s 等长又让 `expireOutOfWindow()` 在投递前清空。改重读窗 900s / 触发窗 1800s / 水位只挡见过或超窗 / `seen` 200，610 绿 | `dsh-plugin/lib/poller.js`、`dsh-plugin/lib/state.js`、`dsh-plugin/tests/stream.test.mjs`、`docs/specs/archive/0093-快车道索引延迟漏命中.md`、`docs/specs/contracts/02-storage.md`、`docs/architecture/02-data.md`、`docs/decisions/implemented/0021-账号级消息流.md`、`CHANGELOG.md` |
| 2026-12-15 | 面板鉴权认 peer（0092，1.2.1）：热拔插插件后不再出现「面板会话失效」横幅。根因是插件自调 `connection.admit` 在 Cordis 下抛 `cannot get property "connection.authentication" without inject`，兜底恒失败、只剩桌面壳冻结的旧 token；改为认 `webServer` 裁决的 peer（handler 第三参数），老宿主仍走 token / `requestRejection`。面板 401 取消自动 reload，改 400ms 重试一次 + 错误条跟 tick 自愈。隔离实例 0.3.0-rc.2：带 cookie 无 token → 200 + `auth-dsh`；无 cookie → 纯文本 401；`node --test` 全绿 | `dsh-plugin/lib/{panel-auth,index}.js`、`dsh-plugin/web/panel.js`、`dsh-plugin/lib/{client.template,client}.js`、`dsh-plugin/tests/panel-auth.test.mjs`、`docs/specs/archive/0092-面板鉴权认WebServer裁决的peer.md`、`CHANGELOG.md` |
| 2026-12-15 | 1.2.0 发布（0091 im_watch 精确 ID / 飞书 open_id 开值守）：先查本地精确 chat_id，未命中按平台 ID 形态直接走 `watchChat`；飞书 `ou_` 换校验过的 p2p `oc_`（失败回退 `ou_` key），企微 / 钉钉 ID 原样交给适配器；未知 ID 默认 p2p，钉钉 `Dd…`/userId 传 group 报 `kind_mismatch`；开场 probe 失败进 `hint`，补拉到对方消息时补真名；605 + 205 绿，隔离实测两条路开成且未发消息；publish run 49492382789 成功（3m10s），npm latest 1.2.0，tag `v1.2.0`，市场索引指向 | `dsh-plugin/lib/{watch-tool,im,app,index}.js`、`dsh-plugin/tests/{watch-tool,im,app}.test.mjs`、`SKILL.md`、`README.md`、`dsh-plugin/README.md`、`docs/specs/contracts/01-api.md`、`docs/specs/archive/0091-im_watch按精确ID开值班.md`、`CHANGELOG.md`、`dsh-plugin/market/index.json` |
| 2026-12-14 | 1.1.1 发布（0090 DSH 版本声明）：`engines.dsh = ">=0.2.2-rc.5 <0.4.0-0"`，下界是最低实测版本、上界用 `-0` 哨兵挡住 0.4 及其预发布；宿主在不匹配版本上直接拒绝，不再「加载一半」；publish run 49230606349 成功（2m51s），npm latest 1.1.1，tag `v1.1.1`，市场索引指向 | `dsh-plugin/package.json`、`dsh-plugin/market/index.json`、`dsh-plugin/README.md`、`docs/specs/archive/0090-DSH版本声明.md`、`CHANGELOG.md` |
| 2026-12-14 | 1.1.0 发布（0089 + 0087 + 0088）：DSH 0.3 适配、`workspace_open` 不限调用方、非值守会话工具开关一起进 MINOR；publish run 49219705945 成功（3m2s），npm latest 1.1.0，tag `v1.1.0`，市场索引指向 | `CHANGELOG.md`、`dsh-plugin/package.json`、`dsh-plugin/market/index.json`、`docs/specs/archive/{0087,0088,0089}-*.md` |
| 2026-12-14 | DSH 0.3 适配（0089，已进 1.1.0）：`requestAuthorized` 三级探测（token → `connection.admit` 只认带 peer → 0.2 `requestRejection` 兜底），路由显式 `auth: "required"`；其余宿主 API 逐项核对兼容；测试 7→12 条、590 + skill 绿、全量 gate 通过 | `dsh-plugin/lib/{panel-auth,index}.js`、`dsh-plugin/tests/panel-auth.test.mjs`、`docs/architecture/01-shape.md`、`dsh-plugin/README.md`、`docs/specs/archive/0089-DSH0.3适配.md`、`docs/implementation/log/2026-12-14.md`、`CHANGELOG.md` |
| 2026-12-11 | 非值守会话工具开关（0088，已进 1.1.0）：`dsh.tools_non_duty` 默认开；关掉后非值守会话（普通会话 / 子 agent / 任务会话 / 桌面判断）在 `agent/created` 时被 scoped `tools.restrict` 逐个 deny，值守会话不受影响；面板可切、即时生效；584 + 205 绿、quick gate 通过 | `dsh-plugin/lib/{tool-access,index,state,app}.js`、`dsh-plugin/web/panel.js`、`dsh-plugin/tests/tool-access.test.mjs`、`docs/specs/contracts/03-config.md`、`docs/specs/archive/0088-非值守会话工具开关.md`、`CHANGELOG.md` |
| 2026-12-11 | workspace_open 对所有 DSH 会话开放（0087，已进 1.1.0）：去掉 `not_bound` 调用方结构门，任何带 session id 的 DSH 会话都能开任务会话；非 IM 简报改「来自 DSH 会话」、不再带值守上下文；目标校验 / 限流 / 审计 / 回报兜底不变；576 + 205 绿、quick gate 通过 | `dsh-plugin/lib/workspace-tool.js`、`dsh-plugin/tests/workspace-tool.test.mjs`、`references/cross-workspace.md`、`README.md`、`dsh-plugin/README.md`、`docs/architecture/03-runtime.md`、`docs/specs/contracts/02-storage.md`、`docs/decisions/implemented/0025-workspace-open-不限调用方.md`、`CHANGELOG.md` |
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

## 当前断点

- **2.1.0 已发布（2026-12-30）**：服务器 / 容器里的 DSH Web 用浏览器远程访问时，面板不再被回环地址与 localhost Host 双门拒绝；peer 优先，`x-im-token` 兜底仍只对本机；前缀剥离代理下接口路径随页面走。Node 667 + Python 217 全量 gate 绿；隔离 0.4.0-rc.1 外部 Host cookie 200、无 cookie 401、未受信 Host 403；非回环网卡真实浏览器打开面板与接口 200；publish run 52716883296 成功（4m37s），npm latest 2.1.0、tag `v2.1.0`、市场索引指向（fd13abe）、GitHub Release v2.1.0 已建；真实服务器复验见挂账 25。
- **2.0.0 已发布（2026-12-28）**：DSH 0.4 适配并只支持整个 0.4.x（`>=0.4.0-rc.1 <0.5.0-0`，
  小版本不重发包），旧 0.2 / 0.3 / 0.4.0-alpha.* 留在 1.5.0；Node 664 + Python 217 全量 gate 绿，
  publish run 52244534052 成功（2m43s），npm latest 2.0.0、tag `v2.0.0`、市场索引指向、GitHub Release
  已建；当前桌面 profile 是 `link:` 本仓库，重启桌面宿主即可加载新代码；真机项见挂账 20。
- **1.5.0 已发布（2026-12-24）**：0103 屏蔽后本人自 @ 启动照常拉起并解除屏蔽，其余屏蔽门不变；
  Node 669 + Python 217 绿；publish run 51538268394 成功，npm latest 1.5.0、tag `v1.5.0`、市场索引指向；
  真机项见挂账 24。
- **1.2.0 已发布（2026-12-15）**：`im_watch` 可用飞书 `oc_` / `ou_`、企微 / 钉钉 chat_id 或用户
  ID 直接开值守，未同步的会话不再要求先面板拉一次；`ou_` 校验成 p2p 才换 `oc_`，换不到回退
  `ou_` key；不发消息、不批量、歧义不猜的语义不变。单测 / 集成 / 隔离实测通过，CI publish
  49492382789 成功，npm latest 1.2.0；缺口：企微 / 钉钉 ID 尚未真机实测。
- **1.1.1 已发布（2026-12-14）**：0090 给清单补上 `engines.dsh`，声明支持的宿主版本区间
  `>=0.2.2-rc.5 <0.4.0-0`；无运行时、路由、`state.json` 与配置键改动。npm latest 1.1.1、tag `v1.1.1`。
- **1.1.0 已发布（2026-12-14）**：0089（DSH 0.3 适配）＋ 0087（`workspace_open` 对所有 DSH
  会话开放）＋ 0088（`dsh.tools_non_duty`，默认开）一起进 MINOR；`/api/*` 路由、`state.json`
  字段与配置键维持 1.0.0 起的稳定承诺。npm latest 1.1.0、tag `v1.1.0`。真机项挂账。
- **1.0.1 已发布（2026-12-11）**：复审修正进 PATCH（硬门例外收紧到「本人当轮就这件事」、
  跨区简报不替本人背书、`session_send` 来源行防伪），不改路由 / state / 配置键。
- **1.0.0 已发布（2026-12-11）**：0083–0086（跨工作区任务会话 / 回报兜底 / SKILL 分层 /
  跨会话口径）进第一个正式版，publish run 48731629311（2m54s）成功。
- **验证环境**：3080 用 `IM_STANDIN_DIR=/tmp/im-standin-accept` 隔离状态；没有向真实客户外发。

## 挂账（按优先级）

25. **0106 真机（中优先）**：本机非回环网卡已用真实浏览器验面板与接口 200；待用户在服务器上装 2.1.0（服务器侧 IM CLI 需单独登录），复验远程浏览器访问、无 cookie 401、未受信 Host 403。
24. **0103 真机（中优先）**：屏蔽一个飞书会话后在会话里 @ 自己发「启动」，确认拉起值守并解除屏蔽、面板下一轮正常同步；企微屏蔽态仍须先在面板取消屏蔽。
23. **0099 真机（中优先）**：在真实 DSH 桌面端复制侧栏里一个普通会话的 `session-…`，在会话
    详情点「固定已有会话」粘贴固定；给这通值守发一条私聊，确认回复落在该已有 DSH 会话、
    没有新建会话，面板显示「已固定」且工作区置灰、「重开会话」与「较长，可新建」隐藏。
    另核会话找不到 / 锁在别的宿主 / cwd 缺失时保留绑定与待回、不静默新开，以及换绑 / 解除
    后的恢复行为。
21. **0095 真机（中优先；单聊注入已验一部分）**：2026-12-21 真实宿主保温轮已确认
    `im-memory` 单聊完整档案快照提交在唤醒前、账本 hash 一致，本轮未重读文件。仍待验：
    `agent.inject` 只在 post-commit `user/message` / projection 后抑制路径，排队 / 取消 /
    识别失败不假确认；压缩成功同请求补缺与手动后只一份已由 0102 自动测试覆盖（未真机），但宿主请求溢出经 `agent/request-error` retry 不重入 pre-step，该路径补排仍可能晚一请求（见 `docs/audits/2026-12-21-0095-compaction-timing.md`）；失败压缩不清；UTF-8 群本与单聊 24 KiB 停点；
    面板与文件工具核对 0600 / 目录 0700、`rights_protected` 不写、越权不泄原文。
20. **0104 / 0105 真机（中优先）**：隔离 0.4.0-rc.1 宿主已验挂载、路由鉴权、`/api/workspaces` 与
    工具主目录解析；待重启桌面 app 后核面板右侧栏正常打开、工作区下拉默认项正确、真实值守会话收发与
    跨工作区 `workspace_open` 起会话回报（隔离冒烟未跑 LLM turn）；npm 2.0.0 的 `engines.dsh`（整个
    0.4.x 线）与市场索引已核；0.5.0 预发布起应拒载，0.4.1+ 小版本覆盖，0.2 / 0.3 留在 1.5.0。
19. **0089 真机（中优先）**：在 DSH 0.3.0 宿主上让插件热重载换 token 后不刷新页面，确认面板请求
    仍 200（走 `connection.admit`）、`~/.im-standin/logs/` 出现 `event: "auth-dsh"`；再确认
    `curl /plugins/im-standin/api/draft` 回的是宿主纯文本 401、不是插件的 JSON 401。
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
18. **0087 真机（中优先）**：宿主重启后，在普通 DSH 会话里调 `workspace_open` 去另一个
    工作区，确认目标会话出现、简报写「来自 DSH 会话 <id>」、做完 `session_send` 回报成功；
    再在 IM 值守会话里开一次，确认简报仍带平台 / 名称 / chat_id。
17. **0085 真机（中优先）**：让值守会话开一个任务会话，故意不回报地结束一轮，确认值守会话收到
    `【跨工作区任务未回报】` 自动提醒、`logs/workspace.jsonl` 有 `report_missing` 行；回报后再结束
    不再提醒；2 小时超时分支可临时把常量改小验。

## 下一步

1. 等 awesome-dsh-plugin 描述更新 PR #18426 合并；评审要求改就推同一分支，不重开 PR。
2. 验 0072 / 0073 / 0074 / 0075 / 0078 / 0081 / 0082 / 0083 / 0085 / 0086 / 0087 / 0088 / 0089 / 0090 / 0095 / 0103 / 0104 / 0105 真机项，验完回填「挂账」。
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
