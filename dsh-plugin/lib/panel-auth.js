/**
 * 面板请求准入：DSH Web 会话优先，本进程 token 只兜底本机旧页面 / 直连预览。
 *
 * 路由注册为 `auth: "required"`：webServer 在调用 handler 前已经过 Host/Origin 栅栏和
 * 会话鉴权，并把裁决后的 peer 传下来。服务器部署后浏览器从远端访问，连接地址不是回环、
 * Host 也不是 localhost；有 peer 就说明 DSH 已经放行，不能再用「本机桌面」的口径去拦。
 *
 * 只有 `x-im-token` 兜底路径没经过 DSH 会话：仍要求连接回环、Host 回环、有 Origin 时同源。
 * token 与 peer 同时在时以 peer 为准（远程浏览器的正常请求就是 cookie + 页面注入 token 都有）。
 *
 * @param {import("node:http").IncomingMessage} req
 * @param {string} token 当前进程的随机 token
 * @param {unknown} [peer] webServer 已裁决的 peer（handler 第三参数）
 * @returns {{ ok: boolean, via?: "dsh" | "token", status?: number, error?: string }}
 */
export function admitPanelRequest(req, token, peer) {
  if (peer !== undefined && peer !== null) return { ok: true, via: "dsh" };
  if (!isLoopbackAddr(req.socket && req.socket.remoteAddress)) {
    return { ok: false, status: 403, error: "loopback only" };
  }
  if (!hostIsLocal(req.headers.host) || !originOk(req)) {
    return { ok: false, status: 403, error: "cross-origin denied" };
  }
  if (req.headers["x-im-token"] !== token) {
    return {
      ok: false,
      status: 401,
      error: "not authenticated; refresh the page or reopen the window",
    };
  }
  return { ok: true, via: "token" };
}

function isLoopbackAddr(addr) {
  const s = String(addr || "").replace(/^::ffff:/, "");
  return s === "::1" || s === "127.0.0.1" || s.startsWith("127.");
}

function hostName(hostHeader) {
  const h = String(hostHeader || "").toLowerCase();
  if (h.startsWith("[")) return h.slice(1, h.indexOf("]"));
  return h.split(":")[0];
}

function hostIsLocal(hostHeader) {
  const name = hostName(hostHeader);
  return name === "localhost" || name === "::1" || /^127\./.test(name);
}

function originOk(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // 同源导航/工具请求没有 Origin
  try {
    const u = new URL(origin);
    if (!hostIsLocal(u.host)) return false;
    return u.host.toLowerCase() === String(req.headers.host || "").toLowerCase();
  } catch {
    return false;
  }
}
