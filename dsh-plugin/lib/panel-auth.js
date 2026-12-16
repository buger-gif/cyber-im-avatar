/**
 * 面板鉴权：本进程 token 先比，DSH 已裁决的 peer 兜底，再退到自调会话校验。
 *
 * 为什么不能只看 token：页面在宿主进程里由 index 注入拿 token（`IM_STANDIN_TOKEN`）；
 * 插件热重载会换掉模块级 token，而旧页面攥的还是上一次注入的值；桌面壳的 boot 注入
 * 在启动时就冻结（`injections` 只取一次），重开页面也拿不到新 token，刷新救不回来。
 * DSH 自己的会话凭据由浏览器同源页面 / 桌面壳转发时带上，热重载与宿主重启都不受影响。
 *
 * 为什么优先用 handler 收到的 peer：DSH 0.3 的 webServer 在调用 handler 前已经走过
 * `webserver/authorize`（`auth: "required"` 时无 peer 直接 401），handler 第三个参数
 * 就是那次裁决的 peer。自己再调 `connection.admit()` 是第二遍裁决：Cordis 下该方法内部
 * 读派生服务 `connection.authentication`，调用方 ctx 没 inject 会直接抛
 * `cannot get property "connection.authentication" without inject`（实测 0.3.0-rc.2）。
 * 所以能用 peer 就不自己判，`admit`/`requestRejection` 只留给不传 peer 的老宿主。
 *
 * 边界：调用方已经过回环地址、Host 回环、Origin 同源三道检查；这里再要求 token、peer
 * 或 DSH 会话，都没有就 401。
 *
 * @param {import("node:http").IncomingMessage} req
 * @param {string} token 当前进程的随机 token
 * @param {{
 *   admit?: (req: unknown) => { peer?: unknown, rejection?: number } | undefined,
 *   requestRejection?: (req: unknown) => number | undefined,
 * } | null} connection
 * @param {unknown} [peer] webServer 已裁决的 peer（DSH 0.3 起在 handler 第三参数给出）
 * @returns {"token" | "dsh" | null} 通过时的凭据来源，未通过为 null
 */
export function requestAuthorized(req, token, connection, peer) {
  if (req.headers["x-im-token"] === token) return "token";
  // DSH 已裁决：handler 拿到 peer 就说明路由闸放行过，不必再判一遍。
  if (peer !== undefined && peer !== null) return "dsh";
  if (!connection) return null;
  try {
    // 老宿主不传 peer 时才走这里：只认 peer，{ rejection } / 空对象 / undefined 都不算。
    if (typeof connection.admit === "function") {
      const admission = connection.admit(req);
      return admission && admission.peer ? "dsh" : null;
    }
    // DSH 0.2：requestRejection 只在「完全放行」时返回 undefined；401/403 都算未通过。
    if (typeof connection.requestRejection === "function") {
      return connection.requestRejection(req) === undefined ? "dsh" : null;
    }
    return null;
  } catch {
    return null;
  }
}
