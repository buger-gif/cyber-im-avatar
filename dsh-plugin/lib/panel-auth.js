/**
 * 面板鉴权：本进程 token 先比，DSH 会话兜底。
 *
 * 为什么不能只看 token：页面在宿主进程里由 index 注入拿 token（`IM_STANDIN_TOKEN`）；
 * 插件热重载会换掉模块级 token，而旧页面攥的还是上一次注入的值，刷新前每个请求都会 401。
 * DSH 自己的会话凭据由浏览器同源页面 / 桌面壳转发时带上，热重载与宿主重启都不受影响。
 *
 * 边界：调用方已经过回环地址、Host 回环、Origin 同源三道检查；这里再要求 token 或 DSH 会话，
 * 二者都没有就 401。没有 connection 服务的宿主退回只认 token。
 *
 * DSH 0.2 与 0.3 的会话入口不同：0.3 起 `connection.admit(req)` 直接给裁决
 * （`{ peer }` 或 `{ rejection }`），0.2 用的是 `connection.requestRejection(req)`
 * （放行返回 undefined），后者在 0.3 已删除，所以两级都要探。
 *
 * @param {import("node:http").IncomingMessage} req
 * @param {string} token 当前进程的随机 token
 * @param {{
 *   admit?: (req: unknown) => { peer?: unknown, rejection?: number } | undefined,
 *   requestRejection?: (req: unknown) => number | undefined,
 * } | null} connection
 * @returns {"token" | "dsh" | null} 通过时的凭据来源，未通过为 null
 */
export function requestAuthorized(req, token, connection) {
  if (req.headers["x-im-token"] === token) return "token";
  if (!connection) return null;
  try {
    // DSH 0.3+：只有拿到 peer 才算真的放行；{ rejection } / 空对象 / undefined 都不算。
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