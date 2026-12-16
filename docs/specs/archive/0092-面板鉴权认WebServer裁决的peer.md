# 0092 面板鉴权认 webServer 裁决的 peer

> 状态: 待实施
> 编号: 0092
> 版本: 0.43.0
> 关联: `docs/specs/archive/0064-面板认DSH会话.md`、`docs/specs/archive/0089-DSH0.3适配.md`

## 背景

在 DSH 桌面端里热拔插本插件（宿主重新 apply）之后，面板顶部长出一条红色横幅
「面板会话失效，刷新页面或重开窗口再试」，刷新页面也不消失，要重启桌面端才好。

读数（隔离实例，DSH 0.3.0-rc.2，插件 1.2.0，`IM_STANDIN_DIR` 指向临时目录）：

- 不带任何 cookie 请求 `/plugins/im-standin/api/status` → `401`，正文纯文本 `unauthorized`
  （DSH 路由闸拦下）。
- 带 `dsh-auth-*` 会话 cookie（`GET /?token=…` 换取）请求同一路径 → `401`，正文
  `{"error":"not authenticated; refresh the page or reopen the window"}`，出自
  `dsh-plugin/lib/index.js:387` 插件自己的闸。
- 在 `panel-auth.js` 里插桩后拿到异常原文：`connection.admit(req)` 抛
  `cannot get property "connection.authentication" without inject`。Cordis 下通过 plugin ctx
  读服务，调用方 ctx 没 inject 派生服务就地抛错，插件只 catch 成 `null`。

也就是说：DSH 的 `webserver/authorize` 已经放行（否则会是纯文本 401），插件却自己又判了一遍，
而这条兜底路径在 0.3 上恒抛。剩下唯一能过的只有 `x-im-token`；桌面壳的 boot 注入
（`/lib/main.js` 的 `injections`，宿主 ready 时赋值一次）在整个 App 生命周期冻结，
热挂换了 token 之后页面拿到的始终是旧值，于是每个请求都 401。

横幅之所以一直挂着：`web/panel.js` 的 `tick()` 在「状态」页签里不调 `loadStatus()`，
`loadTargets` / `loadPersons` 根本不在 60 秒 tick 里；错误条只在这个加载器自己成功后才清。

## 目标与非目标

- 目标：插件热挂后，已经打开的页面不用刷新、不用重开窗口就能继续调面板接口。
- 非目标：不改 DSH 自己的鉴权策略，不改 `x-im-token` 的注入方式（桌面壳冻结行为是上游事实），
  不引入新的端口或凭据。

## 方案

1. **认 webServer 的裁决**：`@deepseek-ai/dsh-host-webserver` 在调用 handler 前已经走过
   `webserver/authorize`，并把那次裁决的 peer 作为 handler 第三个参数传下来
   （`dsh-host-webserver/lib/index.js` 里 `responder.handler(req, res, admission.peer)`）。
   插件把 `peer` 传进 `requestAuthorized(req, token, connection, peer)`，非空即放行，来源记为 `dsh`。
2. **不再自己重判**：`connection.admit(req)` 只留给不传 peer 的老宿主（DSH 0.2 走
   `requestRejection`）。这不是安全降级：拿到 peer 意味着请求已通过回环地址、Host 回环、
   Origin 同源三道检查，并且被 DSH 以 owner 身份放行，和 `x-im-token` 是同一等级的证据。
3. **拆掉临时诊断**：`lib/index.js` 只留 `host-apply` 与首次 `auth-dsh` 两条痕迹；
   `/api/debug/boot` 端点与客户端每次加载回写的 boot 快照（`client-boot.jsonl`，本机已涨到
   7.4MB）一并删掉——桌面壳 boot 注入冻结是上游行为，不需要每次加载都记账。
4. **面板错误条自愈**：`api()` 遇 401 不再 `location.reload()`（桌面壳刷新拿不到新 token，
   重载只会清掉面板状态），改为 400ms 后重试一次；仍 401 才落错误条。`tick()` 里补一句
   「错误条带重试入口就跟着 tick 重试」，让目标 / 人物这类不常驻轮询的加载器也能在 60 秒内自愈。

实施步骤：

1. `dsh-plugin/lib/panel-auth.js`：`requestAuthorized` 增第 4 个参数 `peer`，非空直接放行。
2. `dsh-plugin/lib/index.js`：`handler(req, res, peer)` 把 peer 传下去。
3. `dsh-plugin/web/panel.js`：`api()` 换掉 reload 改一次性重试；`tick()` 加错误条重试。
4. `dsh-plugin/lib/client.template.js` + `lib/index.js`：删掉临时 boot 诊断（`reportBoot`、`/api/debug/boot`、注入表快照）。
5. 重建 `lib/client.js`；`dsh-plugin/tests/panel-auth.test.mjs` 补 peer 放行 / peer 为空回退 / admit 抛错仍放行三条。

## 取舍

| 备选 | 否掉的理由 |
| --- | --- |
| 给插件 ctx 补 inject `connection.authentication` 让 `admit` 不抛 | 仍要多判一遍；`admit` 内部还会再读 `webServer` 等派生服务，宿主每加一层派生就得再补一次 inject，脆 |
| 让桌面壳刷新 boot 注入 | 上游行为，插件无权改；官方文档也只承诺 `index-inject` 在渲染 index 时触发 |
| 面板自己再发一个「取新 token」的请求 | 需要的正是一个已鉴权通道，绕回同一个问题；且等于给面板开第二条凭据通道 |

## 影响面

- 代码：`dsh-plugin/lib/panel-auth.js`、`dsh-plugin/lib/index.js`、`dsh-plugin/web/panel.js`、
  `dsh-plugin/lib/client.template.js`、`dsh-plugin/lib/client.js`（构建产物）、
  `dsh-plugin/tests/panel-auth.test.mjs`。
- 载荷影响：无（面板鉴权不进 agent 载荷）。
- 契约：`docs/specs/contracts/` 无接口形状变化（路由、字段、配置键都没动）。
- 用户可见：热挂后不再出现「面板会话失效」横幅；真失效（DSH 会话过期）时横幅照旧，重试按钮 +
  60 秒 tick 自愈。
- 兼容：DSH 0.2 不传 peer，走原有 token / `requestRejection` 路径，行为不变。

## 验收

- [ ] `cd dsh-plugin && node --test` → 全绿（`panel-auth` 15 条）。
- [ ] 隔离实例（0.3.0-rc.2，`IM_STANDIN_DIR` 指向临时目录）：带 `dsh-auth-*` cookie、不带
      `x-im-token` 请求 `/plugins/im-standin/api/status` → `200`，且 `boot-inject.jsonl` 里有
      `auth-dsh`。
- [ ] 同一实例不带 cookie 请求同一路径 → `401` 纯文本 `unauthorized`（路由闸仍然拦）。
- [ ] 同一实例 `POST /plugins/im-standin/api/debug/boot` → `404`；`boot-inject.jsonl` 只有
      `host-apply` 与一条 `auth-dsh`，不再每次加载写一行。
- [ ] 面板侧「错误条跟着 tick 重试」由 `node --test` 的既有面板用例覆盖；真机热挂项挂账
      `PROGRESS.md`。

## 风险与回滚

- 风险：若上游改成 handler 不传 peer 且路由闸不要求 peer，鉴权会退化成只认 token（与改动前
  相同，不会更松）；peer 是 DSH 自己给的 owner 身份，本插件不额外信任任何客户端输入。
- 回滚：还原三个源文件并重建 `lib/client.js`；无数据迁移，无配置键。
