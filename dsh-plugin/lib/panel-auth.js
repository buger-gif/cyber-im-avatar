/**
 * 面板鉴权：本进程 token 先比，webServer 已裁决的 peer 兜底。
 *
 * 路由显式 `auth: "required"`：webServer 在调用 handler 前已走过会话鉴权，无 peer
 * 直接 401，handler 第三个参数就是那次裁决的 peer。页面由 index 注入本进程 token
 * 走快路；热重载换 token 后，旧页面 / 桌面壳转发靠 DSH 自己的同源会话 cookie
 * 由 peer 放行，刷新与重启都不受影响。
 *
 * 边界：调用方已经过回环地址、Host 回环、Origin 同源三道检查；这里再要求 token
 * 或 peer，都没有就 401。
 *
 * @param {import("node:http").IncomingMessage} req
 * @param {string} token 当前进程的随机 token
 * @param {unknown} [peer] webServer 已裁决的 peer（handler 第三参数）
 * @returns {"token" | "dsh" | null} 通过时的凭据来源，未通过为 null
 */
export function requestAuthorized(req, token, peer) {
  if (req.headers["x-im-token"] === token) return "token";
  if (peer !== undefined && peer !== null) return "dsh";
  return null;
}
