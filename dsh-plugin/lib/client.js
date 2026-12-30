window.__ModuleLoader__.load({
	id: "dsh-cyber-im-avatar",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		const React = require("react");

/* ===== inline web/panel.js (source of truth, do not edit this block) ===== */
/* panel.js — IM 值守面板（原生 DOM，无构建、无外部依赖）
 *
 * 数据只走 DSH 自己的 Web 服务：同源前缀 plugins/im-standin（相对页面基础，
 * DSH index 的 <base href="./"> 让前缀剥离代理下也能用），由插件宿主半
 * 转给进程内后端。插件不在本机开端口，所以这里也没有任何 127.0.0.1:xxxx。
 *
 * 宿主会注入 window.IM_STANDIN_API / window.IM_STANDIN_TOKEN（见 lib/index.js）。
 */
(function () {
  "use strict";

  var API = (typeof window !== "undefined" && window.IM_STANDIN_API) || "plugins/im-standin";
  var PLAT = {
    feishu: { label: "飞书", short: "飞", color: "#4176e6" },
    wecom: { label: "企业微信", short: "企", color: "#22c55e" },
    dingtalk: { label: "钉钉", short: "钉", color: "#1890FF" }
  };
  var MEDIA_LABEL = {
    image: "[图片]", file: "[文件]", audio: "[语音]", voice: "[语音]",
    media: "[视频]", video: "[视频]", sticker: "[表情]", post: "[富文本]",
    interactive: "[卡片]", share_chat: "[群名片]", share_user: "[个人名片]",
    system: "[系统消息]", merge_forward: "[合并转发]", location: "[位置]"
  };

  var LOG_LABEL = {
    wake: "唤醒", open: "开场", warm: "保温", cancel: "打断",
    followup: "已送达", warm_sent: "保温已送达", prompt_seen: "进入会话",
    turn_end: "本轮结束", warm_end: "保温结束", wake_failed: "唤醒失败"
  };

  var SVG = {
    headset: "M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H5a1 1 0 0 1-1-1v-5Zm16 0h-3v6h2a1 1 0 0 0 1-1v-5Z",
    user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-8 8a8 8 0 0 1 16 0",
    pulse: "M3 12h4l2-6 3 12 2.5-6H21",
    gear: "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm8-3.5a8 8 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a8 8 0 0 0-2-1.2L15.2 3h-4l-.4 2.7a8 8 0 0 0-2 1.2l-2.3-1-2 3.4 2 1.5a8 8 0 0 0 0 2.4l-2 1.5 2 3.4 2.3-1a8 8 0 0 0 2 1.2L11.2 21h4l.4-2.7a8 8 0 0 0 2-1.2l2.3 1 2-3.4-2-1.5c.06-.4.1-.8.1-1.2Z",
    search: "M20 20l-4.2-4.2M17 11a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z",
    users: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-7 9a7 7 0 0 1 14 0M17 7.5a3 3 0 0 1 0 6M18 20a6 6 0 0 0-2-4.5",
    sync: "M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4",
    pause: "M9 5v14M15 5v14",
    play: "M8 5l11 7-11 7V5Z",
    back: "M15 5l-7 7 7 7",
    send: "M4 12l16-8-6 16-3-6-7-2Z",
    spark: "M12 3v4m0 10v4M5 12H1m22 0h-4M6.3 6.3 3.5 3.5m17 17-2.8-2.8m0-11.4 2.8-2.8m-17 17 2.8-2.8M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
    plus: "M12 5v14M5 12h14",
    trash: "M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13",
    note: "M6 3h9l4 4v14H6V3Zm9 0v4h4M9 12h7M9 16h5",
    bell: "M12 3a5 5 0 0 0-5 5v4l-2 3h14l-2-3V8a5 5 0 0 0-5-5Zm-2 15a2 2 0 0 0 4 0",
    mute: "M12 3a5 5 0 0 0-5 5v4l-2 3h14l-2-3V8a5 5 0 0 0-5-5Zm-2 15a2 2 0 0 0 4 0M3.5 3.5l17 17",
    check: "M4 12l5 5L20 6",
    bot: "M12 3v3m-6 3h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Zm3 5v3m6-3v3",
    keyboard: "M3 8h18v9H3V8Zm3 3h.01M9 11h.01M12 11h.01M15 11h.01M18 11h.01M7 14h10"
  };

  function icon(name, size) {
    var d = SVG[name] || SVG.note;
    var s = size || 16;
    return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" ' +
      'stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="' + d + '"/></svg>';
  }

  var CSS = [
    /* ---- 底座：颜色只读 DSH 注入的语义 token（--dsw-*），面板不维护调色板 ----
       DSH 的 ui-layout 把 token 作为行内变量写在 body 上，随浅/深切主题实时替换；
       字体与圆角不是颜色，仍带兜底：独立预览页、用户自定义字体缺失时也有可读字形。 */
    ".ims-root{--bg:var(--dsw-alias-bg-base);--panel:var(--dsw-alias-bg-layer-1);",
    "--fg:var(--dsw-alias-label-primary);--fg2:var(--dsw-alias-label-secondary);--fg3:var(--dsw-alias-label-tertiary);",
    "--line:var(--dsw-alias-border-l2);--line2:var(--dsw-alias-border-l3);",
    "--hover:var(--dsw-alias-interactive-bg-hover);--sunk:var(--dsw-specific-sidebar-nav-item-hover);",
    "--accent:var(--dsw-alias-brand-primary);--on-accent:var(--dsw-alias-label-primary-foreground);",
    "--accent-hover:var(--dsw-alias-button-primary-hover);",
    "--blue:var(--dsw-alias-state-business-primary);",
    "--danger:var(--dsw-alias-state-error-primary);--warn:var(--dsw-alias-state-warn-primary);--ok:var(--dsw-alias-state-success-primary);",
    "--r:var(--dsw-radius-md,12px);--r-sm:var(--dsw-radius-sm,8px);",
    "--mono:var(--dsh-font-family-code-default,ui-monospace,SFMono-Regular,Menlo,monospace);",
    "--font:var(--dsw-font-family,-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC',system-ui,sans-serif);",
    "--rowgap:9px;--pad:16px;font:13px/1.55 var(--font);color:var(--fg);-webkit-font-smoothing:antialiased}",
    ".ims-root *{box-sizing:border-box}",
    ".ims-root button{font:inherit;color:inherit}",
    ".ims-ico{display:inline-flex;align-items:center;justify-content:center;line-height:0}",

    /* 席位 */
    ".ims-seat{display:flex;align-items:center;gap:9px;width:100%;height:38px;padding:0 10px;border:0;border-radius:var(--r-sm);",
    "background:transparent;color:var(--fg2);font:inherit;cursor:pointer;overflow:hidden;text-align:left}",
    ".ims-seat:hover{background:var(--hover);color:var(--fg)}",
    ".ims-seat-dot{width:7px;height:7px;border-radius:50%;flex:none;background:var(--ok);box-shadow:0 0 0 3px color-mix(in srgb,var(--ok) 18%,transparent)}",
    ".ims-seat-dot.off{background:var(--fg3);box-shadow:none}",
    ".ims-seat-dot.warn{background:var(--warn);box-shadow:0 0 0 3px color-mix(in srgb,var(--warn) 20%,transparent)}",
    ".ims-seat-label{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",

    /* 面板：CSS Grid 摆位，页签在上 */
    /* 面板：只以右侧栏停靠形态存在，铺满标签页宿主 */
    ".ims-panel{height:100%;min-height:0;display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto auto minmax(0,1fr) auto;",
    "grid-template-areas:'head' 'tabs' 'body' 'foot';background:var(--panel);overflow:hidden}",
    ".ims-foot{grid-area:foot;display:flex;align-items:center;gap:8px;padding:7px var(--pad);border-top:1px solid var(--line);",
    "font-size:11px;color:var(--fg3);background:var(--sunk);flex-wrap:wrap;min-width:0}",
    ".ims-head{grid-area:head;display:flex;align-items:center;gap:10px;padding:12px var(--pad);border-bottom:1px solid var(--line);flex:none;min-width:0}",
    ".ims-tabs{grid-area:tabs;display:flex;gap:2px;padding:8px 10px 0;flex:none;border-bottom:1px solid var(--line);overflow:auto;min-width:0}",
    ".ims-body{grid-area:body;min-height:0;min-width:0;width:100%;display:flex;flex-direction:column}",
    ".ims-title{font-size:13.5px;font-weight:650;display:flex;align-items:center;gap:8px;letter-spacing:.01em}",
    ".ims-sub{font-size:11px;color:var(--fg3);margin-top:1px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:56ch}",
    ".ims-grow{flex:1;min-width:0}",

    /* 按钮 / 控件 */
    ".ims-btn{appearance:none;border:1px solid var(--line2);background:transparent;color:var(--fg2);font:inherit;",
    "font-size:12px;padding:5px 10px;border-radius:var(--r-sm);cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;gap:6px}",
    ".ims-btn:hover{background:var(--hover);color:var(--fg)}",
    ".ims-btn.primary{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}",
    ".ims-btn.primary:hover{background:var(--accent-hover);border-color:var(--accent-hover);color:var(--on-accent);filter:none}",
    ".ims-btn.ghost{border-color:transparent}",
    ".ims-btn.danger{color:var(--danger)}",
    ".ims-btn.mini{padding:2px 7px;font-size:11px}",
    ".ims-btn:disabled{opacity:.45;cursor:default}",
    ".ims-tab{display:flex;align-items:center;gap:8px;padding:7px 11px;border-radius:var(--r-sm);font-size:12.5px;",
    "color:var(--fg3);cursor:pointer;border:0;background:transparent;white-space:nowrap}",
    ".ims-tab:hover{color:var(--fg);background:var(--hover)}",
    ".ims-tab.on{background:var(--sunk);color:var(--fg);font-weight:620}",
    ".ims-tab.on .ims-ico{color:var(--accent)}",
    ".ims-inp{flex:1;min-width:0;height:30px;border:1px solid var(--line2);border-radius:var(--r-sm);padding:0 9px;",
    "font:inherit;font-size:12.5px;color:var(--fg);background:var(--bg);outline:none}",
    ".ims-inp:focus{border-color:var(--blue);box-shadow:0 0 0 3px color-mix(in srgb,var(--blue) 20%,transparent)}",
    /* 数字框不参与 flex 收缩：320 / 360 下也保持 92px，放不下由 .ims-rowline 换行 */
    ".ims-inp.ims-num{flex:0 0 92px;width:92px;min-width:92px;max-width:92px;text-align:right}",
    /* 标签与输入框成组换行：窄侧栏放不下时整组掉到下一行，不拆散配对 */
    ".ims-field{display:inline-flex;align-items:center;gap:6px;flex:0 1 auto;min-width:0}",
    ".ims-select{height:30px;max-width:230px;border:1px solid var(--line2);border-radius:var(--r-sm);background:var(--bg);",
    "color:var(--fg);font:inherit;font-size:12px;padding:0 6px;outline:none;cursor:pointer}",
    ".ims-select:focus{border-color:var(--blue)}",
    ".ims-ta{width:100%;min-height:70px;max-height:180px;resize:vertical;border:1px solid var(--line2);border-radius:var(--r);",
    "padding:9px 11px;font:inherit;font-size:12.5px;line-height:1.6;color:var(--fg);background:var(--bg);outline:none}",
    ".ims-ta:focus{border-color:var(--blue);box-shadow:0 0 0 3px color-mix(in srgb,var(--blue) 18%,transparent)}",

    ".ims-name{font-size:12.8px;font-weight:620;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:26ch;flex:0 0 auto}",
    ".ims-tag{font-size:10px;padding:1px 6px;border-radius:5px;border:1px solid currentColor;line-height:15px;flex:none}",
    ".ims-empty{padding:38px 22px;text-align:center;color:var(--fg3);font-size:12px;line-height:1.9}",
    ".ims-empty .ims-ico{opacity:.5;margin-bottom:6px}",

    /* 会话详情 */
    ".ims-detail{display:flex;flex-direction:column;flex:1;min-height:0;min-width:0}",
    ".ims-dhead{display:flex;align-items:center;gap:8px;padding:9px var(--pad);border-bottom:1px solid var(--line);flex:none;flex-wrap:wrap;min-width:0}",
    ".ims-thread{flex:1;overflow-y:auto;padding:14px var(--pad);display:flex;flex-direction:column;gap:9px;background:var(--bg)}",
    ".ims-msg{max-width:76%;padding:8px 11px;border-radius:var(--r);background:var(--panel);border:1px solid var(--line);",
    "white-space:pre-wrap;word-break:break-word;font-size:12.6px;line-height:1.62}",
    ".ims-msg.me{align-self:flex-end;background:var(--dsw-specific-bubble);border-color:var(--dsw-specific-bubble-highlight)}",
    ".ims-msg-meta{font-size:10.5px;color:var(--fg3);margin-bottom:3px}",
    ".ims-link{color:var(--blue);text-decoration:none;margin-left:6px}",
    ".ims-link:hover{text-decoration:underline}",
    ".ims-compose{flex:none;border-top:1px solid var(--line);padding:10px var(--pad) 12px;display:flex;flex-direction:column;gap:8px}",
    ".ims-rowline{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}",
    ".ims-found{padding:6px 0;border-top:1px solid var(--line)}",
    ".ims-found:first-child{border-top:0;padding-top:2px}",
    ".ims-hint{font-size:11px;color:var(--fg3)}",
    ".ims-banner{display:flex;align-items:center;gap:8px;padding:7px var(--pad);font-size:11.5px;color:var(--fg2);",
    "background:var(--sunk);border-bottom:1px solid var(--line);min-width:0;flex-wrap:wrap}",
    ".ims-banner.warn{color:var(--warn);background:color-mix(in srgb,var(--warn) 10%,transparent)}",
    ".ims-card{border:1px solid var(--line);border-radius:var(--r);padding:11px 13px;margin:9px var(--pad);display:flex;flex-direction:column;gap:8px;background:var(--bg)}",
    ".ims-card-h{display:flex;align-items:center;gap:8px;font-size:12.6px;font-weight:640;min-width:0;flex-wrap:wrap}",
    ".ims-kv{display:flex;justify-content:space-between;gap:12px;font-size:11.5px;color:var(--fg3);min-width:0}",
    ".ims-kv>span:first-child{flex:none}",
    ".ims-kv>span:last-child{min-width:0;text-align:right}",
    ".ims-kv b{color:var(--fg2);font-weight:560}",
    ".ims-dot{width:7px;height:7px;border-radius:50%;flex:none}",
    ".ims-scroll{flex:1;overflow-y:auto;min-width:0;padding-bottom:14px}",
    ".ims-err{color:var(--danger)}",
    ".ims-toast{position:fixed;left:50%;transform:translateX(-50%);bottom:78px;background:var(--dsw-alias-toast-bg);",
    "color:var(--dsw-alias-toast-label);font-size:12px;padding:7px 14px;border-radius:999px;opacity:0;transition:opacity .18s;pointer-events:none;z-index:10000}",
    ".ims-toast.show{opacity:1}",

    /* 服务对象 / 习惯 */
    ".ims-avatar{width:34px;height:34px;border-radius:var(--r-sm);flex:none;display:flex;align-items:center;",
    "justify-content:center;font-weight:650;font-size:13px;background:color-mix(in srgb,var(--pc,var(--fg3)) 16%,transparent);color:var(--pc,var(--fg2))}",
    ".ims-profile{border:1px solid var(--line);border-radius:var(--r-sm);background:var(--sunk);padding:9px 11px;",
    "font-size:12px;line-height:1.68;color:var(--fg2);max-height:320px;overflow:auto;word-break:break-word}",
    ".ims-profile h3,.ims-profile h4,.ims-profile h5,.ims-profile h6{margin:9px 0 3px;color:var(--fg);font-size:12.5px;line-height:1.4}",
    ".ims-profile h3:first-child,.ims-profile h4:first-child,.ims-profile h5:first-child,.ims-profile h6:first-child{margin-top:0}",
    ".ims-profile p{margin:3px 0}",
    ".ims-md-li{margin:2px 0;padding-left:2px}",
    ".ims-md-quote{color:var(--fg3);font-size:11.5px;margin:3px 0}",
    ".ims-quote{color:var(--fg3);font-size:11px;line-height:1.5;margin:0 0 4px;padding:3px 7px;",
    "border-left:2px solid var(--line);background:var(--sunk);border-radius:4px;word-break:break-word}",
    ".ims-profile code{font-family:var(--mono);font-size:11px;background:var(--bg);border-radius:4px;padding:0 3px}",
    ".ims-note{display:flex;gap:8px;align-items:flex-start;font-size:12px;color:var(--fg2);line-height:1.6;",
    "padding:7px 9px;border-radius:var(--r-sm);background:var(--sunk)}",
    ".ims-note-body{flex:1;min-width:0}",
    ".ims-wschip{display:inline-flex;align-items:center;gap:5px;font-size:11px;color:var(--fg2);background:var(--sunk);",
    "border-radius:6px;padding:2px 7px;max-width:230px;min-width:0;overflow:hidden;white-space:nowrap;flex:0 1 auto}",
    ".ims-wschip-txt{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}",
    ".ims-wschip.unset{color:var(--fg3);font-style:italic}",
    ".ims-habits{display:flex;gap:6px;padding:7px var(--pad);border-bottom:1px solid var(--line);flex-wrap:wrap;align-items:center;background:var(--sunk)}",
    ".ims-habitchip{font-size:11px;color:var(--fg2);background:var(--bg);border:1px solid var(--line);border-radius:999px;",
    "padding:2px 9px;max-width:42ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    /* 记忆文件：「群聊」看会话工作本、「人物」看人物档案（单聊只有这一份），分段与可点小 chip */
    ".ims-seg{display:flex;gap:2px;padding:10px var(--pad) 2px;flex-wrap:wrap;align-items:center;min-width:0}",
    ".ims-seg-btn{padding:0 10px;border-radius:var(--r-sm);border:0;background:transparent;color:var(--fg3);",
    "font:inherit;font-size:12.5px;font-weight:500;line-height:20px;height:30px;cursor:pointer;",
    "white-space:nowrap;min-width:0;display:inline-flex;align-items:center;gap:5px}",
    ".ims-seg-btn:hover{background:var(--hover);color:var(--fg)}",
    ".ims-seg-btn.on{background:var(--sunk);color:var(--fg);font-weight:600}",
    ".ims-seg-btn.on .ims-fcount{color:var(--fg2)}",
    /* 服务对象列表的搜索 / 筛选：纯前端派生，不写 state。
       视觉走 DSH 的紧凑控件语言：无描边、悬停才有淡底、选中加粗并铺 hover 填色 */
    ".ims-filterbox{display:flex;flex-direction:column;gap:6px;min-width:0}",
    ".ims-filters{display:flex;gap:2px;flex-wrap:wrap;align-items:center;min-width:0}",
    ".ims-fbtn{appearance:none;border:0;background:transparent;color:var(--fg3);",
    "font:inherit;font-size:12px;font-weight:500;line-height:20px;height:28px;padding:0 8px;",
    "border-radius:var(--r-sm);cursor:pointer;white-space:nowrap;",
    "display:inline-flex;align-items:center;gap:5px}",
    ".ims-fbtn:hover{background:var(--hover);color:var(--fg)}",
    ".ims-fbtn.on{background:var(--sunk);color:var(--fg);font-weight:600}",
    ".ims-fbtn:focus-visible{outline:2px solid var(--blue);outline-offset:-1px}",
    ".ims-fcount{font-size:10.5px;font-weight:500;color:var(--fg3);font-variant-numeric:tabular-nums}",
    ".ims-fbtn.on .ims-fcount{color:var(--fg2)}",
    ".ims-fbtn.zero .ims-fcount{opacity:.55}",
    ".ims-fsel{height:28px;font-size:12px;flex:0 0 auto;max-width:124px;margin-left:auto;",
    "border-color:transparent;background:transparent;color:var(--fg2)}",
    ".ims-fsel:hover{border-color:var(--line);color:var(--fg)}",
    ".ims-filterbox .ims-inp{height:28px;font-size:12px}",
    ".ims-empty .ims-btn{margin-top:7px}",
    /* 发送方式：全局两段开关；自动档用 warn 色，和「已屏蔽/异常」区分开但仍醒目 */
    ".ims-mode{display:inline-flex;align-items:center;gap:2px;padding:2px;border:1px solid var(--line2);",
    "border-radius:999px;background:var(--bg);flex:none}",
    ".ims-mode-btn{appearance:none;border:0;background:transparent;color:var(--fg3);font:inherit;",
    "font-size:11.5px;line-height:1.4;padding:3px 9px;border-radius:999px;cursor:pointer;white-space:nowrap}",
    ".ims-mode-btn:hover{color:var(--fg)}",
    ".ims-mode-btn.on{background:var(--sunk);color:var(--fg);font-weight:620}",
    ".ims-mode-btn.on.auto{background:color-mix(in srgb,var(--warn) 14%,transparent);color:var(--warn)}",
    ".ims-mode-btn:focus-visible{outline:2px solid var(--blue);outline-offset:1px}",
    ".ims-pchip{padding:2px 9px;border-radius:999px;border:1px solid var(--line);background:var(--bg);color:var(--fg2);",
    "font-size:11px;cursor:pointer;white-space:nowrap;max-width:22ch;overflow:hidden;text-overflow:ellipsis}",
    ".ims-pchip:hover{color:var(--fg);border-color:var(--line2)}",
    /* 席位独立挂载：只渲染值守状态点与文字，面板本体在右侧栏 */
    ".ims-root[data-mode=seat]{display:block;width:100%}",

    /* 右侧栏停靠：不浮、不遮、占满宿主 */
    ".ims-host{min-height:0}",
    ".ims-host-dock{height:100%;min-height:0;display:flex;flex-direction:column;overflow:hidden}",
    ".ims-root[data-mode=dock]{height:100%;min-height:0;display:flex;flex-direction:column;background:var(--panel);--pad:12px}",
    ".ims-root[data-mode=dock] .ims-head{padding:8px 10px;gap:4px;border-bottom:1px solid var(--line)}",
    ".ims-root[data-mode=dock] .ims-title{font-size:13px}",
    ".ims-root[data-mode=dock] .ims-sub{font-size:10.5px;max-width:100%}",
    ".ims-root[data-mode=dock] .ims-btn-label{display:none}",
    ".ims-root[data-mode=dock] .ims-head .ims-btn{padding:5px 7px;gap:0}",
    ".ims-root[data-mode=dock] .ims-tabs{padding:5px 6px 0;gap:1px;overflow-x:auto;scrollbar-width:none}",
    ".ims-root[data-mode=dock] .ims-tab{padding:6px 7px;font-size:11.5px;gap:5px}",
    ".ims-root[data-mode=dock] .ims-tab .ims-ico svg{width:13px;height:13px}",
    ".ims-root[data-mode=dock] .ims-foot{padding:5px 9px;font-size:10px;gap:5px}",
    ".ims-root[data-mode=dock] .ims-toast{left:50%;bottom:16px;max-width:calc(100% - 20px)}"
  ].join("\n");

  function injectCss() {
    if (typeof document === "undefined") return;
    if (document.querySelector('style[data-plugin-css="im-standin"]')) return;
    var s = document.createElement("style");
    s.dataset.pluginCss = "im-standin";
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function h(tag, attrs) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (k === "class") e.className = attrs[k];
      else if (k === "text") e.textContent = attrs[k];
      else if (k === "html") e.innerHTML = attrs[k];
      else if (k === "style") e.setAttribute("style", attrs[k]);
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) e.setAttribute(k, attrs[k]);
    }
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined || c === false || c === "") continue;
      if (Array.isArray(c)) {
        for (var j = 0; j < c.length; j++) {
          var cj = c[j];
          if (cj === null || cj === undefined || cj === false || cj === "") continue;
          e.appendChild(typeof cj === "string" || typeof cj === "number" ? document.createTextNode(String(cj)) : cj);
        }
        continue;
      }
      e.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
    }
    return e;
  }

  function api(path, opts) {
    opts = opts || {};
    var init = { method: opts.method || (opts.body ? "POST" : "GET"), headers: {} };
    if (opts.body) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(opts.body); }
    // 宿主每进程生成一个随机 token，注入到 index 里。没有它后端一律 401，
    // 免得同机别的页面顺着路径瞎试。拿不到说明页面还没刷新过新版。
    var tk = (typeof window !== "undefined" && window.IM_STANDIN_TOKEN) || "";
    if (tk) init.headers["x-im-token"] = tk;
    // 401 不再自动 reload：桌面壳的 boot 注入在启动时就冻结，刷新拿不到新 token，
    // 重载只会把面板状态清掉、还是 401。等一次重试兜住插件热挂 / 宿主重启那一瞬，
    // 仍不行就交给错误条和 60 秒 tick 自愈。
    function once() {
      return fetch(API + path, init).then(function (r) {
        if (r.status === 401) return { denied: true };
        return { data: r.json() };
      });
    }
    function attempt() {
      return once().then(function (r) {
        return r.denied ? r : r.data;
      });
    }
    return attempt().then(function (first) {
      if (!first || first.denied !== true) return first;
      return new Promise(function (resolve) { setTimeout(resolve, 400); }).then(attempt).then(function (second) {
        if (second && second.denied === true) {
          return { error: "面板会话失效，刷新页面或重开窗口再试", auth: true };
        }
        return second;
      });
    });
  }

  function fmtTime(ts) {
    if (!ts) return "";
    var d = new Date(ts * 1000), now = new Date();
    var pad = function (n) { return n < 10 ? "0" + n : "" + n; };
    if (d.toDateString() === now.toDateString()) return pad(d.getHours()) + ":" + pad(d.getMinutes());
    if (d.getFullYear() === now.getFullYear()) return (d.getMonth() + 1) + "/" + d.getDate() + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
    return d.getFullYear() + "/" + (d.getMonth() + 1) + "/" + d.getDate();
  }

  function todayStr() {
    var d = new Date();
    var pad = function (n) { return n < 10 ? "0" + n : "" + n; };
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  /** 「3.2 小时前 / 2 天前」：只给日报的陈旧提示用，不参与别的读数。 */
  function relAge(ts) {
    if (!ts) return "";
    var h = (Date.now() / 1000 - ts) / 3600;
    if (h < 1) return Math.max(1, Math.round(h * 60)) + " 分钟前";
    if (h < 48) return (Math.round(h * 10) / 10) + " 小时前";
    return Math.round(h / 24) + " 天前";
  }

  function baseName(p) {
    if (!p) return "";
    var parts = String(p).replace(/\/+$/, "").split("/");
    return parts[parts.length - 1] || p;
  }

  /* 日报是「点开就要有」的东西：缓存放模块级，席位在页面加载时就预热当天，
     右侧栏面板晚一步挂载也能直接同步渲染——和 DSH 原生文件页签的体感对齐。
     缓存只存成功回包；失败重取不把空态当事实写进缓存。 */
  var DIGEST_KEEP = 8;
  var DIGEST_REFRESH_MS = 3000;
  var DIGEST_CACHE = { byDate: {}, order: [] };
  var DIGEST_INFLIGHT = {};

  function digestCached(date) {
    return DIGEST_CACHE.byDate[date] || null;
  }
  function digestRemember(date, payload) {
    if (!payload || payload.error) return;
    if (!DIGEST_CACHE.byDate[date]) DIGEST_CACHE.order.push(date);
    DIGEST_CACHE.byDate[date] = payload;
    while (DIGEST_CACHE.order.length > DIGEST_KEEP) {
      delete DIGEST_CACHE.byDate[DIGEST_CACHE.order.shift()];
    }
  }
  /** 接口回包归一：`bad_date` 保留原因，其余失败一律按「连不上」处理。 */
  function digestPayload(r) {
    if (!r) return { exists: false, error: "unreachable" };
    if (r.auth) return { exists: false, error: "unreachable", auth: true };
    if (r.ok === false && r.reason === "bad_date") return { exists: false, error: "bad_date" };
    if (r.ok === false || r.error) return { exists: false, error: "unreachable" };
    return r;
  }
  /** 模块级去重：席位预热与面板重取共用同一个在飞请求。 */
  function digestFetch(date) {
    var d = String(date || "");
    if (DIGEST_INFLIGHT[d]) return DIGEST_INFLIGHT[d];
    var p = api("/api/digest?date=" + encodeURIComponent(d)).then(function (r) {
      delete DIGEST_INFLIGHT[d];
      var payload = digestPayload(r);
      digestRemember(d, payload);
      return payload;
    }).catch(function (e) {
      delete DIGEST_INFLIGHT[d];
      throw e;
    });
    DIGEST_INFLIGHT[d] = p;
    return p;
  }
  /** 席位（页面加载）预热当天日报：只填缓存，不画任何东西。 */
  function digestPrefetch(date) {
    var d = date || todayStr();
    var hit = digestCached(d);
    if (hit) return Promise.resolve(hit);
    return digestFetch(d).catch(function () { return null; });
  }

  // 「上次选的工作区」只存在浏览器本地：换 DSH 进程/升级插件都不影响，
  // 也不会把路径写进面板配置。拿不到 localStorage（无痕模式）就退化为自动推断。
  var WS_MEM_KEY = "ims_add_workspace";
  function readWsMemory() {
    try { return (window.localStorage && window.localStorage.getItem(WS_MEM_KEY)) || ""; }
    catch (e) { return ""; }
  }
  function writeWsMemory(v) {
    if (!v) return;
    try { if (window.localStorage) window.localStorage.setItem(WS_MEM_KEY, v); }
    catch (e) { /* ignore */ }
  }
  /** 显式选择「跟随 DSH 默认」时清掉本机记忆，避免下次加载又把它当默认值。 */
  function clearWsMemory() {
    try { if (window.localStorage) window.localStorage.removeItem(WS_MEM_KEY); }
    catch (e) { /* ignore */ }
  }

  /**
   * 右侧栏面板：只以停靠形态存在。宿主给一块高度，面板铺满；
   * 不再提供居中浮层、遮罩或关闭按钮——退出面板就是切走右侧栏标签页。
   */
  function mountPanel(host) {
    injectCss();
    var S = {
      tab: "service", counts: {}, status: null,
      chatsLoaded: false, targetsLoaded: false,
      connError: null,
      detail: null, thread: [], threadOffline: false, threadError: "", sending: false,
      chats: [], targets: [], workspaces: [], doctor: null, cfg: null,
      // 服务对象两段各自的内存过滤条件（q / 状态 / 平台）；不写 state.json。
      targetFilter: { q: "", kind: "all", platform: "" },
      // 分身页「值守中」列表的内存过滤条件（q / 状态 / 平台）；同样不写盘。
      dutyFilter: { q: "", kind: "all", platform: "" },
      logs: [],
      search: { q: "", platform: "feishu", items: null, err: "", seq: 0,
                wc: { name: "", id: "", kind: "group" } },
      composerDrafts: {}, pollDraft: {}, lifeDraft: {},
      addWs: readWsMemory(), addWsPicked: false, detailWs: "", wsPicked: false,
      targetEdit: "", targetDrafts: {}, pinEdit: null, dead: false, timer: null,
      // 记忆文件：群聊段看会话工作本，人物段看人物档案（跨会话；单聊只有这一份）。
      persons: [], personsLoaded: false, personSegment: "targets",
      personFilter: { q: "", kind: "all", platform: "" },
      personEdit: "", personDrafts: {},
      personSearch: { q: "", platform: "feishu", items: null, err: "", seq: 0, open: false },
      digest: null, digestDate: "", digestLoading: "", digestError: "", digestTimer: null,
      digestEdit: false, digestDraft: "", digestEditBase: 0, digestSaving: false, digestConflict: 0,
      // 群发言权（spec 0051）：编辑态独立于会话详情，编辑期间不刷新详情，光标不会被顶掉。
      rightsEdit: null, rightsSaving: false, rightsConflict: 0
    };

    var toastTimer = null;
    var panel = h("div", { class: "ims-panel" });
    var toast = h("div", { class: "ims-toast" });
    var root = h("div", { class: "ims-root", "data-mode": "dock" }, panel, toast);
    host.appendChild(root);

    // 键盘：Esc 从会话详情退回列表，⌘/Ctrl+Enter 直接发送当前草稿
    function onKey(e) {
      if (S.dead) return;
      if (e.key === "Escape") {
        if (S.pinEdit) { S.pinEdit = null; paintBody(true); return; }
        if (S.tab === "attention" && S.digestEdit) { cancelDigestEdit(); return; }
        if (S.personEdit) { S.personEdit = ""; paintBody(); return; }
        if (S.targetEdit) { S.targetEdit = ""; paintBody(); return; }
        if (S.detail) { S.detail = null; paint(); }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && S.detail && S._sendBtn) {
        e.preventDefault();
        S._sendBtn.click();
      }
    }
    document.addEventListener("keydown", onKey);

    function say(msg) {
      toast.textContent = msg;
      toast.classList.add("show");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { toast.classList.remove("show"); }, 2600);
    }

    // ---- 发送方式：值班单点配置；全局只提供「新建值守默认」 ----
    function defaultSendModeValue() {
      return ((S.cfg || {}).send_mode_default === "auto") ? "auto" : "draft";
    }

    function chatSendModeValue(chat) {
      if (chat && (chat.send_mode === "auto" || chat.send_mode === "draft")) {
        return chat.send_mode;
      }
      return defaultSendModeValue();
    }

    function sendModeLabel(mode) {
      return mode === "auto" ? "全自动" : "草稿审批";
    }

    function chatSendModeHint(chat) {
      return chatSendModeValue(chat) === "auto"
        ? "这通值班直接发，不再逐条问你"
        : "这通值班留草稿，等你说「发」";
    }

    /**
     * 群发言权（spec 0051）：人改的是「我在这个群的发言权」这一段，agent 的知识段不在这里。
     * 未定义时该群只能出草稿——这是依赖关系，不是开关。
     */
    var RIGHTS_PLACEHOLDER =
      "- 默认：沉默。没有需要我出手的具体事，就不发\n" +
      "- 发言门槛：有对方还不知道、且会改变他动作的信息，或有人在问我、要我表态\n" +
      "- 机器消息（告警、催办卡）里的 @ 多是角色字段（处理人 / 跟进人 / 知会人），" +
      "正文指向别人就只当知会、不代答\n" +
      "- 不重复：机器人刚发过的、卡片里写着的都不算增量；平台催过的不跟催\n" +
      "- 轮到我出手的节点才发（截止已过、状态变了、要我拍板）\n" +
      "- 判不准：沉默，只记日报";

    function rightsOf(d) {
      if (!d || !d.chat || d.chat.kind !== "group") return null;
      var t = targetOfChat(d.platform, d.chat_id);
      return t && typeof t.rights_custom === "boolean" ? t : null;
    }

    function rightsHint(t) {
      if (!t) return "读不到工作本；去「记忆文件 → 群聊」看这份会话";
      if (t.rights_custom !== true) return "默认口径：沉默优先；发言要有对方不知道的增量，或真人明确在问；机器告警 / 催办卡的角色 @ 不算；判不准就不说";
      var first = String(t.rights || "").split("\n").filter(function (l) { return l.trim(); })[0] || "";
      return first ? first.replace(/^\s*[-*]\s*/, "") : "本群单独改过";
    }

    function openRightsEdit(d, btn) {
      if (!d || S.rightsSaving) return;
      if (btn) btn.disabled = true;
      api("/api/rights?platform=" + encodeURIComponent(d.platform) +
          "&chat_id=" + encodeURIComponent(d.chat_id))
        .then(function (r) {
          if (btn) btn.disabled = false;
          if (S.dead) return;
          if (!r || r.ok === false) return say("读发言权失败：" + ((r && r.reason) || "未知"));
          if (!r.applicable) return say("私聊没有发言权契约（对方在跟你说话，不需要授权边界）");
          S.rightsEdit = {
            platform: d.platform, chat_id: d.chat_id, chat: d.chat || {},
            text: r.text || "", base_mtime: Number(r.mtime) || 0,
            custom: !!r.custom, default_text: String(r.default_text || "")
          };
          S.rightsConflict = 0;
          S.rightsSaving = false;
          paint();
        })
        .catch(function (e) { if (btn) btn.disabled = false; say("读发言权失败：" + shortReason(e)); });
    }

    function cancelRightsEdit() {
      S.rightsEdit = null;
      S.rightsConflict = 0;
      S.rightsSaving = false;
      paint();
    }

    /** 保存被 stale 拒了：保留草稿、取一次磁盘最新 mtime，再点一次保存才算覆盖。 */
    function rightsConflictRefresh(btn) {
      var e = S.rightsEdit;
      if (!e) return;
      return api("/api/rights?platform=" + encodeURIComponent(e.platform) +
                 "&chat_id=" + encodeURIComponent(e.chat_id))
        .then(function (latest) {
          if (S.dead) return;
          if (!latest || latest.ok === false) {
            if (btn) btn.disabled = false;
            return say("工作本刚被 agent 改过，但读不到最新版；先取消，刷新后再改");
          }
          S.rightsConflict = Number(latest.mtime) || 0;
          S.rightsSaving = false;
          say("工作本刚被 agent 改过；再点一次保存会覆盖它");
          paint();
        })
        .catch(function (err) { if (btn) btn.disabled = false; say("读到最新版失败：" + shortReason(err)); });
    }

    function reloadRightsLatest() {
      var e = S.rightsEdit;
      if (!e) return;
      return api("/api/rights?platform=" + encodeURIComponent(e.platform) +
                 "&chat_id=" + encodeURIComponent(e.chat_id))
        .then(function (latest) {
          if (S.dead || !S.rightsEdit) return;
          if (!latest || latest.ok === false) return say("读不到最新版，稍后再试");
          S.rightsEdit.text = latest.text || "";
          S.rightsEdit.base_mtime = Number(latest.mtime) || 0;
          S.rightsEdit.custom = !!latest.custom;
          S.rightsEdit.default_text = String(latest.default_text || "");
          S.rightsConflict = 0;
          say("已载入最新版");
          paint();
        })
        .catch(function (err) { say("载入失败：" + shortReason(err)); });
    }

    function saveRights(ta, btn) {
      var e = S.rightsEdit;
      if (!e || S.rightsSaving) return;
      var base = S.rightsConflict ? S.rightsConflict : e.base_mtime;
      S.rightsSaving = true;
      btn.disabled = true;
      btn.textContent = "保存中…";
      api("/api/rights", { body: {
        platform: e.platform, chat_id: e.chat_id, text: ta.value, base_mtime: base
      } })
        .then(function (r) {
          S.rightsSaving = false;
          if (S.dead) return;
          if (!r) {
            btn.disabled = false;
            btn.textContent = "保存";
            return say("保存失败：本地服务没响应");
          }
          if (r.ok === false) {
            if (r.reason === "stale") return rightsConflictRefresh(btn);
            btn.disabled = false;
            btn.textContent = "保存";
            return say("保存失败：" + (r.reason || "未知原因"));
          }
          var custom = !!r.custom;
          S.rightsEdit = null;
          S.rightsConflict = 0;
          say(custom ? "本群发言权已保存" : "已恢复默认口径");
          paint();
          loadChats();
          // 「发言权 / 发送方式」两行读的是 targets 行：等它回来再重画一次，
          // 否则刚保存完还显示旧状态（发送方式那句「全自动已暂停」也不撤）。
          loadTargets().then(function () {
            if (!S.dead && S.detail) paintBody(true);
          });
        })
        .catch(function (err) {
          S.rightsSaving = false;
          btn.disabled = false;
          btn.textContent = "保存";
          say("保存失败：" + shortReason(err));
        });
    }

    /** 编辑态：只说清这一段是什么、影响什么；工作本其它段落不在这里编辑。 */
    function rightsView() {
      var e = S.rightsEdit || {};
      var chat = e.chat || {};
      var wrap = h("div", { class: "ims-detail" });
      wrap.appendChild(h("div", { class: "ims-dhead" },
        h("button", { class: "ims-btn ghost", type: "button", title: "返回",
                      onclick: cancelRightsEdit },
          h("span", { class: "ims-ico", html: icon("back", 15) })),
        h("span", { class: "ims-name", text: "发言权 · " + (chat.name || e.chat_id || "") }),
        h("span", { class: "ims-grow" })));
      wrap.appendChild(h("div", { class: "ims-hint", style: "padding:2px var(--pad) 6px",
        text: "默认口径每个群本来就有，不用配；这里改只影响这个群。留空保存 = 回到默认。" +
              "改完仍按面板的「发送方式」发，这里只管该不该说。" }));
      wrap.appendChild(h("div", { class: "ims-hint", style: "padding:0 var(--pad) 6px",
        text: "只改这一段，工作本其它内容（群内工作要求、成员与角色、结论）一个字节不动。" }));
      var ta = h("textarea", { class: "ims-ta", placeholder: RIGHTS_PLACEHOLDER });
      ta.value = String(e.text || "");
      ta.style.minHeight = "180px";
      ta.style.margin = "0 var(--pad)";
      ta.addEventListener("input", function () { if (S.rightsEdit) S.rightsEdit.text = ta.value; });
      wrap.appendChild(ta);
      var bar = h("div", { class: "ims-rowline", style: "padding:6px var(--pad)" });
      var btn = h("button", { class: "ims-btn", type: "button" },
        S.rightsConflict ? "覆盖保存" : "保存");
      btn.addEventListener("click", function () { saveRights(ta, btn); });
      bar.appendChild(btn);
      bar.appendChild(h("button", { class: "ims-btn ghost", type: "button",
        onclick: cancelRightsEdit }, "取消"));
      if (S.rightsConflict) {
        bar.appendChild(h("button", { class: "ims-btn ghost", type: "button",
          onclick: reloadRightsLatest }, "载入最新版"));
        bar.appendChild(h("span", { class: "ims-hint ims-err",
          text: "工作本刚被 agent 改过" }));
      } else if (e.default_text) {
        bar.appendChild(h("button", { class: "ims-btn ghost", type: "button",
          onclick: function () {
            if (!S.rightsEdit) return;
            S.rightsEdit.text = "";
            ta.value = "";
            say("已清空；保存后这个群回到默认口径");
          } }, "恢复默认"));
        bar.appendChild(h("span", { class: "ims-hint",
          text: e.custom ? "本群单独改过" : "当前是默认口径" }));
      }
      wrap.appendChild(bar);
      return wrap;
    }

    function defaultSendModeHint() {
      return defaultSendModeValue() === "auto"
        ? "之后新加入值守的会话默认直接发"
        : "之后新加入值守的会话默认留草稿";
    }

    function applyChatSendMode(chat, next) {
      var cur = chatSendModeValue(chat);
      if (next !== "auto" && next !== "draft") return;
      if (chat.send_mode === next) return;
      if (next === "auto") {
        var ok = typeof window === "undefined" || !window.confirm ||
          window.confirm("把这通值班切成全自动？\n\n" +
            "之后「" + (chat.name || "这个会话") + "」里 agent 认为该回的消息会直接以你的身份发出，" +
            "不再逐条确认。\n正在处理的那一轮按原设置跑完；切换对下一轮生效。\n" +
            "涉及钱、合同、对外承诺、权限/凭据或外部群的，仍会停下等你确认。");
        if (!ok) return;
      }
      api("/api/chat/send-mode", { body: {
        platform: chat.platform, chat_id: chat.chat_id, mode: next,
      } }).then(function (r) {
        if (!r || r.ok === false) {
          say("没保存：" + ((r && r.reason) || "本地服务没响应"));
          return;
        }
        chat.send_mode = r.send_mode || next;
        var hit = chatOf(chat.platform, chat.chat_id);
        if (hit) hit.send_mode = chat.send_mode;
        if (S.detail && S.detail.chat &&
            S.detail.chat.platform === chat.platform && S.detail.chat.chat_id === chat.chat_id) {
          S.detail.chat.send_mode = chat.send_mode;
        }
        say("已把「" + (chat.name || "这个会话") + "」切成" + sendModeLabel(chat.send_mode));
        paint();
      }).catch(function (e) {
        say("没保存：" + shortReason(e));
      });
    }

    function applyDefaultSendMode(next) {
      if (next !== "auto" && next !== "draft") return;
      if (next === defaultSendModeValue()) return;
      if (next === "auto") {
        var ok = typeof window === "undefined" || !window.confirm ||
          window.confirm("之后新加入值守的会话默认全自动？\n\n" +
            "只影响还没加入的值守；已有值班各自的设置不会被覆盖。\n" +
            "涉及钱、合同、对外承诺、权限/凭据或外部群的，仍会停下等你确认。");
        if (!ok) return;
      }
      api("/api/config", { body: { send_mode_default: next } }).then(function (c) {
        if (!c || c.error) {
          say("没保存：" + ((c && c.error) || "本地服务没响应"));
          return;
        }
        S.cfg = c;
        if (S.status && S.status.config) S.status.config.send_mode_default = c.send_mode_default;
        say(next === "auto" ? "已设为新值班默认全自动" : "已设为新值班默认草稿审批");
        paint();
      }).catch(function (e) {
        say("没保存：" + shortReason(e));
      });
    }

    function modeControl(cur, onPick) {
      var wrap = h("span", { class: "ims-mode", role: "group", "aria-label": "发送方式" });
      [["draft", "草稿审批"], ["auto", "全自动"]].forEach(function (d) {
        wrap.appendChild(h("button", {
          class: "ims-mode-btn" + (cur === d[0] ? " on" : "") + (d[0] === "auto" ? " auto" : ""),
          type: "button",
          "aria-pressed": cur === d[0] ? "true" : "false",
          title: d[0] === "auto"
            ? "全自动：agent 直接以你的身份发出；敏感内容仍会停下等确认"
            : "草稿审批：回复留在会话里，等你说「发」",
          onclick: function () { onPick(d[0]); }
        }, d[1]));
      });
      return wrap;
    }

    function sendModeControl(chat) {
      return modeControl(chatSendModeValue(chat), function (mode) {
        applyChatSendMode(chat, mode);
      });
    }

    function defaultSendModeControl() {
      return modeControl(defaultSendModeValue(), applyDefaultSendMode);
    }

    function sendDefaultCard() {
      var mode = defaultSendModeValue();
      return h("div", { class: "ims-card" },
        h("div", { class: "ims-card-h" },
          h("span", { class: "ims-ico", html: icon("send", 15) }),
          "新建值守默认发送方式",
          h("span", { class: "ims-grow" }),
          h("span", { class: "ims-tag",
            style: "color:" + (mode === "auto" ? "var(--warn)" : "var(--fg3)"),
            text: sendModeLabel(mode) })),
        h("div", { class: "ims-rowline" },
          defaultSendModeControl(),
          h("span", { class: "ims-hint", text: defaultSendModeHint() }),
          h("span", { class: "ims-grow" })),
        h("div", { class: "ims-hint",
          text: "只决定之后新加入值守的会话；已有值班在「分身」卡片上各自设置，" +
            "改这里不会覆盖它们。" }),
        h("div", { class: "ims-hint",
          text: "钱、合同、对外承诺、权限/凭据、外部群在两种模式下都会停下等你确认。" }));
    }

    // 上一轮结束后的提示：按这通值班自己的发送方式切换文案。
    function afterTurnHint(chat) {
      return chatSendModeValue(chat) === "auto"
        ? "上一轮已完成；全自动模式下 agent 会自己发出，去会话能看到发送结果。"
        : "上一轮已完成；如果 agent 把草稿留在会话里，去会话确认后发送。";
    }

    // 手动拉一轮：不受 10 分钟间隔限制，拉完再把结果说出来
    function syncNow(btn) {
      var t0 = Date.now();
      if (btn) btn.disabled = true;
      say("正在拉取…");
      api("/api/poll", { method: "POST", body: {} }).then(function (r) {
        if (r && r.busy) {
          if (btn) btn.disabled = false;
          return say("上一轮还没跑完，等它结束");
        }
        var tries = 0;
        (function check() {
          tries++;
          loadStatus().then(function () {
            var lr = ((S.status || {}).poll || {}).last_result || {};
            if (lr.at && lr.at * 1000 >= t0 - 1500) {
              if (btn) btn.disabled = false;
              say("已拉 " + (lr.chats || 0) + " 个会话 · 新 " + (lr.new || 0) + " 条" +
                (lr.skipped ? " · 跳过 " + lr.skipped + " 个（刚拉过）" : ""));
              loadChats(); loadStatus();
              return;
            }
            if (tries > 40) {
              if (btn) btn.disabled = false;
              say("还在拉，稍后看列表就好");
              return;
            }
            setTimeout(check, 1000);
          });
        })();
      }).catch(function () {
        if (btn) btn.disabled = false;
        say("拉取失败：本地服务没响应");
      });
    }

    function refreshFoot() {
      var of = panel.querySelector(".ims-foot");
      if (of) of.replaceWith(foot());
    }

    // ---- 数据 -----------------------------------------------------------
    // 连接错误只有一个状态：哪个加载器失败就把它和重试入口记在这里，
    // 对应的加载器成功后再清掉。失败时绝不覆盖旧数据，空态只在成功且 0 条时出现。
    function shortReason(e) {
      var s = (e && typeof e === "object")
        ? (e.error || e.message || e.reason || "")
        : (e == null ? "" : e);
      s = String(s || "").replace(/\s+/g, " ").trim();
      return s ? s.slice(0, 80) : "请求失败";
    }
    function setConnError(by, e, retry) {
      var msg = (e && typeof e === "object") ? (e.error || e.message || e.reason || "") : e;
      var auth = !!(e && typeof e === "object" &&
        (e.auth || /面板会话失效/.test(String(msg || ""))));
      S.connError = {
        by: by,
        text: auth ? "面板会话失效，刷新页面或重开窗口再试" : ("本地服务连不上：" + shortReason(msg)),
        auth: auth,
        retry: retry || null
      };
    }
    function clearConnError(by) {
      if (S.connError && S.connError.by === by) S.connError = null;
    }

    function loadStatus() {
      return api("/api/status").then(function (d) {
        if (S.dead) return;
        if (!d || d.error) {
          setConnError("status", d || "状态为空", loadStatus);
          refreshFoot();
          paintBody();
          return;
        }
        S.status = d; S.counts = d.counts || {}; S.cfg = d.config || S.cfg;
        clearConnError("status");
        refreshFoot();
        if (S.tab === "status" || S.tab === "settings" || S.tab === "service") paintBody();
      }).catch(function (e) {
        if (S.dead) return;
        setConnError("status", e, loadStatus);
        refreshFoot();
        paintBody();
      });
    }
    // turn 事件流水（~/.im-standin/logs/turns.jsonl）：低频、按需取，不跟 60 秒轮询。
    function loadLogs() {
      return api("/api/logs").then(function (d) {
        if (S.dead) return S.logs;
        if (d && !d.error) {
          S.logs = d.events || [];
          if (S.tab === "status") paintBody();
        }
        return S.logs;
      }).catch(function () { /* 日志是非必需信息，读不到不挂错误条 */ });
    }
    function fmtDur(ms) {
      var n = Number(ms) || 0;
      if (n < 1000) return n + "ms";
      if (n < 60000) return (n / 1000).toFixed(1) + "s";
      return Math.round(n / 6000) / 10 + "min";
    }
    function logChatName(e) {
      var lists = [(S.status && S.status.instances) || [], S.chats || []];
      for (var l = 0; l < lists.length; l += 1) {
        for (var i = 0; i < lists[l].length; i += 1) {
          var c = lists[l][i];
          if (c.platform === e.platform && c.chat_id === e.chat_id && c.name) return c.name;
        }
      }
      return e.chat_id ? String(e.chat_id).slice(-6) : "-";
    }
    function logDetail(e) {
      if (e.event === "cancel") {
        return (e.owner === "foreign" ? "外来轮" : "本插件轮") +
          (e.reason ? " · " + e.reason : "");
      }
      if (e.event === "wake") {
        return (e.count || 0) + " 条" + (e.interrupted ? " · 已打断在飞轮" : "") +
          (e.first_turn ? " · 首轮" : "");
      }
      if (e.event === "prompt_seen") {
        return (e.adopted ? "插队进入 · " : "") +
          (e.wait_ms ? "等待 " + fmtDur(e.wait_ms) : "已进入");
      }
      if (e.event === "turn_end" || e.event === "warm_end") {
        return (e.ok ? "成功" : "失败：" + (e.reason || "未知")) +
          (e.ms ? " · " + fmtDur(e.ms) : "");
      }
      if (e.event === "wake_failed") return e.reason || "未知";
      if (e.event === "open") return (e.count || 0) + " 条上下文";
      return "";
    }

    // 日报平时由 agent 写；这里只读展示，用户显式保存时才整份覆盖。不解析、不统计。
    function digestSame(a, b) {
      a = a || {}; b = b || {};
      return !!a.exists === !!b.exists && !!a.truncated === !!b.truncated &&
        (a.mtime || 0) === (b.mtime || 0) &&
        (a.error || "") === (b.error || "") && String(a.text || "") === String(b.text || "");
    }
    /** 重绘关注页时保住滚动位置：兜底刷新不该把正在读的日报顶回顶部。 */
    function paintAttention(force) {
      if (S.dead || S.tab !== "attention" || S.detail) return;
      var sc = panel.querySelector(".ims-body .ims-scroll");
      var top = sc ? sc.scrollTop : 0;
      paintBody(force);
      if (!top) return;
      var sc2 = panel.querySelector(".ims-body .ims-scroll");
      if (sc2) sc2.scrollTop = top;
    }
    /** 打开页签 / 切日期：缓存优先同步渲染，再后台重取；没缓存才显示「正在读取」。 */
    function loadDigest(date) {
      // 编辑中不重取：磁盘新内容会在输入时把草稿顶掉，保存还有 stale 兜底。
      if (S.digestEdit) return Promise.resolve(S.digest);
      var d = date || S.digestDate || todayStr();
      var changed = S.digestDate !== d;
      S.digestDate = d;
      var hit = digestCached(d);
      if (changed) {
        S.digest = hit;
        S.digestLoading = hit ? "" : d;
        S.digestError = "";
        paintAttention();
      } else if (!S.digest && hit) {
        S.digest = hit;
        S.digestLoading = "";
        paintAttention();
      }
      return refreshDigest(d);
    }
    /** 静默重取：内容真的变了才重绘（滚动位置不动、DOM 不重建）。 */
    function refreshDigest(date) {
      // 编辑态冻结：3 秒 / 60 秒刷新都不该碰 S.digest，草稿与光标才不会跳。
      if (S.digestEdit) return Promise.resolve(S.digest);
      var d = date || S.digestDate || todayStr();
      return digestFetch(d).then(function (payload) {
        if (S.dead || S.digestDate !== d) return;
        S.digestLoading = "";
        if (payload.error === "bad_date") {
          S.digestError = "";
          clearConnError("digest");
          S.digest = payload;
          if (S.tab === "attention" && !S.detail) paintAttention();
          return;
        }
        if (payload.error) {
          // 失败不装空：保留上次内容，只在顶部挂错误条 + 重试入口。
          S.digestError = payload.error;
          setConnError("digest", payload.auth ? { auth: true } : "拿不到日报",
            function () { refreshDigest(d); });
          if (!S.digest) S.digest = payload;
          if (S.tab === "attention" && !S.detail) paintAttention();
          return;
        }
        // 恢复时即使内容没变也要重绘一次：顶部错误条要跟着消失。
        var hadError = !!S.digestError || !!(S.connError && S.connError.by === "digest");
        clearConnError("digest");
        S.digestError = "";
        if (S.digest && digestSame(S.digest, payload) && !hadError) return;
        S.digest = payload;
        if (S.tab === "attention" && !S.detail) paintAttention();
      }).catch(function () {
        if (S.dead || S.digestDate !== d) return;
        S.digestLoading = "";
        S.digestError = "unreachable";
        setConnError("digest", "拿不到日报", function () { refreshDigest(d); });
        if (!S.digest) S.digest = { exists: false, error: "unreachable" };
        if (S.tab === "attention" && !S.detail) paintAttention();
      });
    }
    function loadChats() {
      return api("/api/chats").then(function (d) {
        if (S.dead) return;
        if (!d || d.error) {
          setConnError("chats", d || "会话列表为空", loadChats);
          if (S.tab === "service") paintBody();
          return;
        }
        S.chats = d.items || [];
        S.chatsLoaded = true;
        clearConnError("chats");
        // 默认工作区以配置为准；本机升级前只有 localStorage 记忆时补一次同步。
        if (!S.addWsPicked) {
          var memWs = S.addWs || readWsMemory();
          S.addWs = ((S.cfg && S.cfg.join_workspace) || lastUsedWs() || "");
          if (memWs && !(S.cfg || {}).join_workspace) saveJoinWorkspace(memWs);
        }
        refreshFoot();
        // 服务对象的「值守中 / 有私聊」筛选读 S.chats，列表页也要跟着一次成功回包重绘。
        if (S.tab === "service" || S.tab === "targets") paintBody();
      }).catch(function (e) {
        if (S.dead) return;
        setConnError("chats", e, loadChats);
        if (S.tab === "service") paintBody();
      });
    }
    function loadDuty() {
      return api("/api/duty").then(function (d) {
        if (S.dead) return;
        if (!d || d.error) {
          setConnError("duty", d || "值守候选为空", loadDuty);
          return;
        }
        S.duty = d;
        clearConnError("duty");
        if (S.tab === "service") paintBody();
      }).catch(function (e) {
        if (S.dead) return;
        setConnError("duty", e, loadDuty);
        if (S.tab === "service") paintBody();
      });
    }

    function loadTargets() {
      return api("/api/targets").then(function (d) {
        if (S.dead) return;
        if (!d || d.error) {
          setConnError("targets", d || "服务对象为空", loadTargets);
          if (S.tab === "targets") paintBody();
          return;
        }
        S.targets = d.items || [];
        S.targetsLoaded = true;
        clearConnError("targets");
        refreshFoot();
        if (S.tab === "targets") paintBody();
      }).catch(function (e) {
        if (S.dead) return;
        setConnError("targets", e, loadTargets);
        if (S.tab === "targets") paintBody();
      });
    }
    function loadWorkspaces() {
      return api("/api/workspaces").then(function (d) {
        if (!d || d.error) return;
        S.workspaces = d.items || [];
        S.defaultWs = d.default || "";
      }).catch(function () { /* 保留上一份，不把工作区选择器清空 */ });
    }
    // 人物档案列表：只读目录（后端不 ensure、不建空档案）。失败不覆盖上一份。
    function loadPersons() {
      return api("/api/persons").then(function (d) {
        if (S.dead) return;
        if (!d || d.error) {
          setConnError("persons", d || "人物档案为空", loadPersons);
          if (S.tab === "targets" || S.detail) paintBody();
          return;
        }
        S.persons = d.items || [];
        S.personsLoaded = true;
        clearConnError("persons");
        if (S.tab === "targets" || S.detail) paintBody();
      }).catch(function (e) {
        if (S.dead) return;
        setConnError("persons", e, loadPersons);
        if (S.tab === "targets" || S.detail) paintBody();
      });
    }
    function openThread(platform, chatId, msgId) {
      S.detail = { platform: platform, chat_id: chatId, msg_id: msgId };
      S.pinEdit = null;
      S.thread = []; S.threadOffline = false; S.threadError = "";
      S.detailWs = ""; S.wsPicked = false;
      paint();
      // 发言权那一行读的是 targets 行：顺手取一次，别让用户看到上一次缓存的状态。
      loadTargets();
      // fetch=1：点开时补拉这一次。群聊平时不进定时轮询，就靠这一下拿最新消息。
      api("/api/thread?platform=" + encodeURIComponent(platform) + "&chat_id=" + encodeURIComponent(chatId) +
          "&limit=30&fetch=1")
        .then(function (d) {
          if (S.dead) return;
          if (!d || (d.error && !d.chat)) {
            S.threadOffline = true;
            S.threadError = shortReason(d || "线程为空");
            paint();
            return;
          }
          S.thread = d.items || []; S.detail.chat = d.chat || {};
          S.threadOffline = !!d.offline; S.threadError = d.error || "";
          if (d.offline) say("在线拉取失败，先显示本地指针");
          else if (d.polled && d.polled.error) say("拉取失败：" + String(d.polled.error).slice(0, 60));
          else if (d.polled && d.polled.blocked) say("这个会话已屏蔽，不同步新消息");
          paint();
          if (msgId) api("/api/state", { body: { platform: platform, msg_id: msgId, state: "opened" } }).then(loadStatus);
        }).catch(function (e) {
          if (S.dead) return;
          S.threadOffline = true;
          S.threadError = shortReason(e);
          paint();
        });
    }

    // ---- 整体 -----------------------------------------------------------
    function paint() {
      if (S.dead) return;
      if (!S.detail) S.pinEdit = null;
      panel.textContent = "";
      panel.appendChild(head());
      panel.appendChild(tabs());
      panel.appendChild(body());
      panel.appendChild(foot());
      // 会话详情永远停在最新一条：否则新消息会被下面的草稿/提示条挡住
      if (S.detail) {
        requestAnimationFrame(function () {
          var th = panel.querySelector(".ims-thread");
          if (th) th.scrollTop = th.scrollHeight;
        });
      }
    }

    function foot() {
      var st = S.status || {};
      var poll = st.poll || {};
      var ins = st.instances || [];
      var busy = ins.filter(function (x) { return x.turn_state === "running"; }).length;
      var dsh = st.dsh || {};
      return h("div", { class: "ims-foot" },
        h("span", { class: "ims-dot", style: "background:" + (st.running ? "var(--ok)" : "var(--fg3)") }),
        h("span", { text: "分身 " + ((S.chats || []).filter(function (c) { return c.watching && !c.blocked; }).length) + " 个" }),
        busy ? h("span", { text: "· " + busy + " 个处理中" }) : null,
        (poll.blocked ? h("span", { text: "· 屏蔽 " + poll.blocked + " 个" }) : null),
        h("span", { class: "ims-grow" }),
        h("span", { text: (dsh.configured ? "DSH 值守会话就绪" : "DSH 未就绪") +
          " · 值守 " + (poll.fast_sec > 0 ? poll.fast_sec + " 秒" : "关") +
          " · 发现 " + (poll.interval_min || 10) + " 分钟" +
          (st.last_cycle_at ? " · 上轮 " + fmtTime(st.last_cycle_at) : "") }));
    }

    function head() {
      var st = S.status || {};
      var dotColor = !S.status ? "var(--fg3)"
        : ((S.connError || st.paused) ? "var(--warn)" : "var(--ok)");
      var svc = (st.instances || []).filter(function (x) { return x.turn_state === "running"; });
      var sub;
      if (!S.status) sub = "本地服务连接失败";
      else if (S.connError && S.connError.by === "status") sub = "本地服务连接失败 · 显示上次数据";
      else {
        sub = st.platforms ? st.platforms.map(function (p) {
          return (PLAT[p.platform] ? PLAT[p.platform].label : p.platform) + (p.logged_in ? "" : "（未登录）");
        }).join(" · ") + (function () {
          // 心跳取快车道（账号流每 60 秒一跳）；快车道关时回落慢车道，别让头部停在上一轮对账。
          var at = (st.poll || {}).fast_at || st.last_cycle_at;
          return at ? " · 检查于 " + fmtTime(at) : "";
        })() : "正在连接本地服务…";
      }
      if (svc.length) {
        sub += " · 处理中：" + svc.map(chatLabel).join("、");
      }
      return h("div", { class: "ims-head" },
        h("div", { style: "min-width:0" },
          h("div", { class: "ims-title" },
            h("span", { class: "ims-dot", style: "background:" + dotColor }), "IM 值守"),
          h("div", { class: "ims-sub", text: sub })),
        h("span", { class: "ims-grow" }),
        h("button", {
          class: "ims-btn ghost", type: "button", title: "立刻拉一轮（不受 " + ((st.poll || {}).interval_min || 10) + " 分钟间隔限制）",
          onclick: function () { syncNow(this); }
        }, h("span", { class: "ims-ico", html: icon("sync", 15) }), h("span", { class: "ims-btn-label", text: "同步" })),
        h("button", {
          class: "ims-btn ghost", type: "button", title: st.paused ? "恢复值守" : "暂停值守",
          onclick: function () { api("/api/pause", { body: { paused: !st.paused } }).then(loadStatus); }
        }, h("span", { class: "ims-ico", html: icon(st.paused ? "play" : "pause", 15) }),
           h("span", { class: "ims-btn-label", text: st.paused ? "恢复" : "暂停" })),
        h("button", {
          class: "ims-btn ghost", type: "button", title: "设置",
          onclick: function () { S.tab = "settings"; S.detail = null; paint(); }
        }, h("span", { class: "ims-ico", html: icon("gear", 15) })));
    }

    function tabs() {
      var defs = [
        ["attention", "关注", "note"],
        ["service", "分身", "headset"],
        ["targets", "服务对象", "user"],
        ["status", "体检", "pulse"],
        ["settings", "设置", "gear"]
      ];
      var bar = h("div", { class: "ims-tabs" });
      defs.forEach(function (d) {
        bar.appendChild(h("button", {
          class: "ims-tab" + (S.tab === d[0] && !S.detail ? " on" : ""), type: "button",
          title: d[1],
          onclick: function () {
            S.tab = d[0]; S.detail = null; paint();
            if (d[0] === "service") loadChats();
            if (d[0] === "targets") { loadChats(); loadTargets(); loadPersons(); }
            if (d[0] === "attention") loadDigest();
            if (d[0] === "status") { loadLogs(); loadStatus().then(paint); }
          }
        },
          h("span", { class: "ims-ico", html: icon(d[2], 15) }),
          h("span", { text: d[1] })));
      });
      return bar;
    }

    function chatLabel(x) {
      return (x && (x.name || x.chat_name)) || "未命名会话";
    }

    function connBanner() {
      var ce = S.connError;
      if (!ce) return null;
      return h("div", { class: "ims-banner warn" },
        h("span", { class: "ims-ico", html: icon("bell", 13) }),
        h("span", { style: "flex:1;min-width:0;overflow-wrap:anywhere", text: ce.text }),
        ce.retry ? h("span", { class: "ims-hint", text: "·" }) : null,
        ce.retry ? h("button", {
          class: "ims-btn mini", type: "button", title: "重新加载这个页签的数据",
          onclick: function () {
            if (!S.connError || !S.connError.retry) return;
            this.disabled = true;
            S.connError.retry();
          }
        }, "重试") : null);
    }

    function body() {
      var wrap = h("div", { class: "ims-body" });
      if (S.connError) wrap.appendChild(connBanner());
      if (S.detail && S.rightsEdit) { wrap.appendChild(rightsView()); return wrap; }
      if (S.detail) { wrap.appendChild(detailView()); return wrap; }
      if (S.tab === "attention") wrap.appendChild(attentionView());
      else if (S.tab === "service") wrap.appendChild(serviceView());
      else if (S.tab === "targets") wrap.appendChild(targetsView());
      else if (S.tab === "status") wrap.appendChild(statusView());
      else wrap.appendChild(settingsView());
      return wrap;
    }

    /** 焦点在可输入控件里：后台刷新只换头尾，不重建 body，别打断正在打的字。 */
    function typingFocus() {
      var a = typeof document !== "undefined" ? document.activeElement : null;
      if (!a) return false;
      var tag = String(a.tagName || "").toLowerCase();
      if (tag === "textarea") return true;
      if (tag !== "input") return false;
      var type = String(a.type || "text").toLowerCase();
      return ["checkbox", "radio", "button", "submit", "reset", "file"].indexOf(type) < 0;
    }

    function paintBody(force) {
      var b = panel.querySelector(".ims-body");
      if (!b) return paint();
      // 主动离开编辑态要 force：程序化 click 不会把焦点从 textarea 移到按钮，
      // 只靠 typingFocus() 会把已经保存/取消的编辑页留在原地。
      if (force !== true && typingFocus()) {
        // 用户正在输入：只刷新页头/页脚，body 等失焦或下一次主动操作再重建。
        var h0 = panel.querySelector(".ims-head");
        if (h0) h0.replaceWith(head());
        var f0 = panel.querySelector(".ims-foot");
        if (f0) f0.replaceWith(foot());
        return;
      }
      b.replaceWith(body());
      var old = panel.querySelector(".ims-head");
      if (old) old.replaceWith(head());
      var of = panel.querySelector(".ims-foot");
      if (of) of.replaceWith(foot());
    }

    // ---- 工作区选择器 ---------------------------------------------------
    function wsTitle(path) {
      var hit = (S.workspaces || []).filter(function (w) { return w.path === path; })[0];
      return (hit && hit.title) || baseName(path) || path || "";
    }

    /** 最近在用的工作区：优先「当前绑定的会话」，其次最近加入的。 */
    function lastUsedWs() {
      var best = "", at = -1;
      (S.chats || []).forEach(function (c) {
        if (!c.workspace) return;
        var t = c.session_bound_at || c.added_at || c.last_sync || 0;
        if (t > at) { at = t; best = c.workspace; }
      });
      return best;
    }

    /** 新加入值守时的默认工作区：面板记忆 → 配置的加入默认 → 最近在用 → DSH 默认。 */
    function joinWorkspace() {
      var cfgWs = (S.cfg && S.cfg.join_workspace) || "";
      return S.addWs || cfgWs || lastUsedWs() || S.defaultWs || "";
    }

    function rememberWs(v) {
      if (!v) return;
      S.addWs = v;
      writeWsMemory(v);
      saveJoinWorkspace(v);
    }

    /** 把「加入值守时绑定工作区」的选择同步到后端配置：自动分诊开值班时按它落工作区。 */
    function saveJoinWorkspace(v) {
      var val = String(v || "").trim();
      if (((S.cfg || {}).join_workspace || "") === val) return Promise.resolve(null);
      return api("/api/config", { body: { join_workspace: val } }).then(function (c) {
        if (c && !c.error) S.cfg = c;
        return c;
      }).catch(function () { return null; });
    }

    /** 展示用：显式绑定优先，否则说明「跟随 DSH 默认」。 */
    function effectiveLabel(chat) {
      chat = chat || {};
      if (chat.workspace) return wsTitle(chat.workspace);
      var t = chat.workspace_effective_title || (S.defaultWs ? wsTitle(S.defaultWs) : "");
      return t ? "默认 · " + t : "未绑定工作区";
    }

    /** 动作（现在处理/新建会话）要用的工作区：详情里改过就用新值，否则用已绑定值。 */
    function actionWs(chat) {
      if (S.wsPicked) return S.detailWs;
      return (chat && chat.workspace) || "";
    }

    function wsOptions(current, onPick, allowNone, opts) {
      var sel = h("select", { class: "ims-select" });
      if (opts && opts.disabled) {
        sel.disabled = true;
        if (opts.title) sel.title = opts.title;
      }
      if (allowNone) {
        var def = S.defaultWs ? "（" + baseName(S.defaultWs) + "）" : "";
        sel.appendChild(h("option", { value: "" }, "跟随 DSH 默认" + def));
      }
      (S.workspaces || []).forEach(function (w) {
        sel.appendChild(h("option", { value: w.path, selected: current === w.path },
          w.title + (w.is_default ? " · 默认" : "")));
      });
      var known = (S.workspaces || []).some(function (w) { return w.path === current; });
      if (current && !known) {
        sel.appendChild(h("option", { value: current, selected: true }, baseName(current) + "（自定义）"));
      }
      sel.appendChild(h("option", { value: "__custom" }, "自定义路径…"));
      sel.addEventListener("change", function () {
        if (sel.value === "__custom") {
          var p = window.prompt("工作区路径（绝对路径）", current || "~/");
          if (!p) { sel.value = current || ""; return; }
          onPick(p);
          return;
        }
        onPick(sel.value);
      });
      return sel;
    }

    function pickWorkspace(platform, chatId, value, done) {
      api("/api/chat/workspace", { body: { platform: platform, chat_id: chatId, workspace: value } })
        .then(function (r) {
          if (!r.ok) {
            say(r.reason || "设置失败");
            if (done) done(r);   // 让调用方收起临时选择，界面回到已保存的值
            return;
          }
          if (value) rememberWs(value);
          // 换工作区可能顺带换了会话；开了新会话就直接说清，别让人再猜。
          var opened = !r.open ? ""
            : (r.open.ok && r.open.skipped ? " · 会话正在处理"
              : (r.open.ok ? " · 新会话已开"
                : "；会话没起来：" + (r.open.reason || "未知原因")));
          say((value ? "工作区已设为 " + (r.label || baseName(value)) : "已取消工作区绑定") + opened);
          if (done) done(r);
        });
    }

    /** 加入值守：统一带上工作区，并说清落在哪。 */
    function joinWatch(platform, chatId, name, kind, after, wsOverride) {
      var ws = wsOverride === undefined ? joinWorkspace() : (wsOverride || "");
      return api("/api/watch", {
        body: { platform: platform, chat_id: chatId, name: name, kind: kind,
                watching: true, workspace: ws }
      }).then(function (r) {
        if (!r || r.ok === false) {
          say("加入失败：" + ((r && r.reason) || "未知原因"));
          return r;
        }
        if (ws) rememberWs(ws);
        var modeLabel = kind !== "group" ? ""
          : (r.notice || (r.chat && r.chat.wake_mode === "all") ? "（全部消息）" : "（只盯 @我）");
        var base = "已加入值守" + modeLabel +
          " · 工作区 " + (ws ? wsTitle(ws) : "跟随 DSH 默认");
        // 加入即开会话：成功就明说，失败也别让用户以为在盯了。
        if (r.open && r.open.ok) say(base + " · 会话已开");
        else if (r.open && r.open.skipped === "running") say(base + " · 会话正在处理");
        else if (r.open && r.open.ok === false) {
          say(base + "；会话没起来：" + (r.open.reason || "未知原因") + "，下一条消息会重试");
        } else say(base);
        if (after) after(r);
        else { loadChats(); loadTargets(); loadPersons(); }
        return r;
      });
    }

    function chatOf(platform, chatId) {
      var hit = (S.chats || []).filter(function (c) {
        return c.platform === platform && c.chat_id === chatId;
      })[0];
      return hit || null;
    }

    /* 一条消息没叫醒的原因：与 lib/state.js 的 SKIP_REASONS 一一对应（spec 0049）。 */
    var SKIP_LABEL = { baseline: "首次基线", "no-mention": "没 @ 你", "you-replied": "你先回过了",
      "out-of-window": "超时间窗" };
    function skipText(skip) { return SKIP_LABEL[skip] || "未唤醒"; }

    /* 历史消息的正文不在本地：已处理/知会/已发的行只留指针。 */
    function msgText(content, state, kind, msgType) {
      if (content) return content.replace(/\s+/g, " ");
      var media = MEDIA_LABEL[msgType] || "";
      if (media) return media;
      if (state === "replied" || state === "ignored") return "历史消息 · 点开在线查看";
      if (kind === "fyi") return "知会消息 · 点开在线查看";
      if (kind === "out") return "已发消息 · 点开在线查看";
      if (kind === "cmd") return "本人指令 · 点开在线查看";
      return "";
    }

    // ---- 会话详情 -------------------------------------------------------
    /* 只重读一次会话（不补拉）：屏蔽/取消屏蔽、改工作区之后都靠它刷新头部状态 */
    function refreshDetail() {
      var d = S.detail;
      if (!d) return Promise.resolve(null);
      if (S.rightsEdit) return Promise.resolve(null);
      return api("/api/thread?platform=" + encodeURIComponent(d.platform) +
                 "&chat_id=" + encodeURIComponent(d.chat_id) + "&limit=30")
        .then(function (r) {
          if (S.dead) return r;
          if (!r || (r.error && !r.chat)) {
            S.threadOffline = true;
            S.threadError = shortReason(r || "线程为空");
            paint();
            return r;
          }
          S.detail.chat = r.chat || {};
          S.thread = r.items || [];
          S.threadOffline = !!r.offline; S.threadError = r.error || "";
          paint();
          return r;
        }).catch(function (e) {
          if (S.dead) return null;
          S.threadOffline = true;
          S.threadError = shortReason(e);
          paint();
          return null;
        });
    }

    function pinMissingOf(chat) {
      return !!(chat && chat.session_pinned &&
        (chat.last_error === "session_pinned_missing" ||
         (chat.last_turn && chat.last_turn.reason === "session_pinned_missing") ||
         chat.last_reason === "session_pinned_missing"));
    }

    function stateChip(chat) {
      if (chat.blocked) return h("span", { class: "ims-tag", style: "color:var(--danger)", text: "已屏蔽" });
      if ((chat.turn_state || "") === "warm") {
        return h("span", { class: "ims-tag", style: "color:var(--fg3)",
                           title: "正在续上下文缓存并按 skill 规则整理记忆", text: "记忆整理中" });
      }
      if ((chat.turn_state || "") === "running") {
        return h("span", { class: "ims-tag", style: "color:var(--ok)",
                           title: "agent 正在处理这通会话", text: "处理中" });
      }
      if (chat.duty && chat.duty.state === "closing") {
        return h("span", { class: "ims-tag", style: "color:var(--warn)",
          title: chat.duty.reason || "任务已完成，观察期内没有新活就退出值守",
          text: "任务已完成 · 观察中" });
      }
      if (chat.duty && chat.duty.state === "retired") {
        return h("span", { class: "ims-tag", style: "color:var(--fg3)",
                           title: chat.duty.reason || "连续多日没有新命中，已自动退出值守",
                           text: "已自动退役" });
      }
      if (pinMissingOf(chat)) {
        return h("span", { class: "ims-tag", style: "color:var(--danger)", text: "固定会话找不到" });
      }
      if (chat.last_ok === false) {
        return h("span", { class: "ims-tag", style: "color:var(--danger)", text: "上一轮失败" });
      }
      if (chat.watching) return h("span", { class: "ims-tag", style: "color:var(--accent)", text: "值守中" });
      return h("span", { class: "ims-tag", style: "color:var(--fg3)", text: "未值守" });
    }

    function resetReasonText(r) {
      if (!r || !r.reason) return "";
      if (r.reason === "idle") return "保温后一个周期仍无新消息，已自动重开";
      if (r.reason === "manual") return "手动重开";
      if (r.reason === "workspace") return "工作区变更，已重开";
      if (r.reason === "missing") return "原会话在 DSH 里找不到，已重开";
      return "已重开";
    }

    /* 去 DSH 会话：优先用 DSH 客户端自己的 uiWorkspace.openSession（和侧边栏点会话同一条路），
       老版本没有这个服务时，退回复制会话 id，不假装跳成功。 */
    function goSession(platform, chatId) {
      var chat = chatOf(platform, chatId) || (S.detail && S.detail.chat) || {};
      var sid = chat.dsh_session || "";
      if (!sid) return say("这个会话还没绑定 DSH 会话，等下次命中会自动创建");
      var ok = false;
      try {
        ok = !!(window.IMStandinPanel && window.IMStandinPanel.openSession &&
                window.IMStandinPanel.openSession(sid));
      } catch (e) { ok = false; }
      if (ok) return;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(sid).then(function () {
          say("本版 DSH 不支持面板跳转；会话 id 已复制");
        });
      } else {
        say("本版 DSH 不支持面板跳转");
      }
    }

    function goSessionBtn(platform, chatId, mini) {
      return h("button", {
        class: "ims-btn" + (mini ? " mini" : "") + " primary", type: "button",
        title: "在 DSH 主界面打开这通会话（同一个 session）",
        onclick: function () { goSession(platform, chatId); }
      }, h("span", { class: "ims-ico", html: icon("spark", mini ? 12 : 14) }), "去会话");
    }

    function pinErrorText(r) {
      var reason = (r && r.reason) || "";
      if (reason === "bad_request") return "请求不完整，刷新面板后再试";
      if (reason === "not_found") return "这通会话还没同步到本机，刷新列表后再试";
      if (reason === "host_unavailable") return "DSH 还没就绪，稍后再试";
      if (reason === "bad_session_id") return "会话 ID 格式不对：去掉空白，只粘贴 DSH 侧栏里的 session ID";
      if (reason === "session_not_found") return "DSH 里找不到这个会话，确认 ID 完整且会话还在";
      if (reason === "session_not_assignable") return "只能固定普通会话，子会话、侧边会话或回溯分支不行";
      if (reason === "session_unavailable") return "这个会话当前不可用，先恢复它或换一个";
      if (reason === "session_in_use") return "这个会话已绑在另一通值守上";
      if (reason === "workspace_missing") return "这个会话没有可用工作区：先确认它的 cwd 目录还在";
      if (reason === "session_pinned") return "已固定会话，工作区跟随该会话";
      return "没成功：" + (reason || "未知原因");
    }

    function pinChat(d, sessionId) {
      var sid = String(sessionId == null ? "" : sessionId).trim();
      return api("/api/chat/session/pin", {
        method: "POST",
        body: { platform: d.platform, chat_id: d.chat_id, session_id: sid },
      }).then(function (r) {
        if (!r || !r.ok) {
          say(pinErrorText(r));
          return r;
        }
        var what = !r.pinned
          ? "已解除固定，会话保留；保温、闲置重开和自动退役恢复"
          : (r.previous && r.previous !== r.session_id
              ? "已换绑到新的 DSH 会话" : "已固定这个 DSH 会话");
        if (r.interrupted) what += "（已打断旧会话这一轮）";
        say(what);
        S.pinEdit = null;
        if (S.detail && S.detail.platform === d.platform && S.detail.chat_id === d.chat_id) {
          S.detail.chat = r.chat || S.detail.chat;
        }
        paintBody(true);
        refreshDetail();
        loadChats();
        return r;
      }).catch(function (e) {
        say("没成功：" + shortReason(e));
        return null;
      });
    }

    function sessionPinControls(d, chat) {
      var key = d.platform + ":" + d.chat_id;
      var edit = S.pinEdit && S.pinEdit.key === key ? S.pinEdit : null;
      if (!edit) {
        if (!chat.session_pinned) {
          return h("button", {
            class: "ims-btn mini", type: "button",
            title: "把这通值守固定到一个已在 DSH 里的普通会话",
            onclick: function () {
              S.pinEdit = { key: key, value: "", mode: "pin" };
              paintBody(true);
            },
          }, "固定已有会话");
        }
        return [
          h("button", {
            class: "ims-btn mini", type: "button",
            title: "换绑到另一个已存在的 DSH 会话（不用先解除固定）",
            onclick: function () {
              S.pinEdit = { key: key, value: chat.dsh_session || "", mode: "rebind" };
              paintBody(true);
            },
          }, "换绑"),
          h("button", {
            class: "ims-btn mini danger", type: "button",
            title: "解除固定：保留当前会话，恢复保温、闲置重开与自动退役",
            onclick: function () {
              if (typeof window !== "undefined" && window.confirm &&
                  !window.confirm("解除固定？\n会保留当前 DSH 会话和会话轮数；" +
                                  "之后恢复保温、闲置重开和自动退役。")) return;
              pinChat(d, "");
            },
          }, "解除固定"),
        ];
      }
      var input = h("input", {
        class: "ims-inp ims-pin-input", type: "text", autocomplete: "off", spellcheck: "false",
        placeholder: "粘贴 DSH 侧栏的 session ID（session-…）",
        style: "flex:1 1 220px;min-width:160px",
        value: edit.value || "",
        oninput: function () { edit.value = input.value; },
      });
      return [
        input,
        h("button", {
          class: "ims-btn mini primary", type: "button",
          onclick: function () {
            var value = String(edit.value || "").trim();
            if (!value) return say("先粘贴 DSH 会话 ID（session-…）");
            var btn = this;
            btn.disabled = true;
            pinChat(d, value).then(function (r) {
              if (!r || !r.ok) {
                btn.disabled = false;
                var b = panel.querySelector(".ims-pin-input");
                if (b) b.focus();
              }
            });
          },
        }, edit.mode === "rebind" ? "换绑" : "固定"),
        h("button", {
          class: "ims-btn mini", type: "button",
          onclick: function () { S.pinEdit = null; paintBody(true); },
        }, "取消"),
        h("span", {
          class: "ims-hint",
          text: "建议固定专门用于这通值守的会话，不要同时手动占用同一会话。",
        }),
      ];
    }

    function newSessionBtn(d, chat) {
      chat = chat || (S.detail && S.detail.chat) || {};
      if (chat.session_pinned) return null;
      return h("button", {
        class: "ims-btn mini", type: "button",
        title: "打断这一轮、解绑当前 DSH 会话，并立刻在新会话里开场（旧会话留在侧边栏，不再续聊）",
        onclick: function () {
          var ws = actionWs(chat);
          var where = ws ? wsTitle(ws) : effectiveLabel(chat);
          if (typeof window !== "undefined" && window.confirm &&
              !window.confirm("重开会话？会打断正在跑的这一轮，并解绑当前 DSH 会话" +
                              "（旧会话留在侧边栏，不再续聊）。\n" +
                              "随后立刻在「" + where + "」开新会话并跑一轮开场。")) return;
          api("/api/chat/session/reset", { method: "POST",
                                           body: { platform: d.platform, chat_id: d.chat_id,
                                                   workspace: ws } })
            .then(function (r) {
              if (!r.ok) return say("没成功：" + (r.reason || "未知"));
              var opened = !r.open
                ? "；未值守或已屏蔽，只解绑"
                : (r.open.ok && r.open.skipped ? "；旧轮还在收尾，等它结束"
                  : (r.open.ok ? " · 新会话已开"
                    : "；会话没起来：" + (r.open.reason || "未知原因") + "，下一条命中会重试"));
              say("已重开：旧会话留在侧边栏" + opened);
              refreshDetail(); loadChats();
            });
        }
      }, "重开会话");
    }

    function detailView() {
      var d = S.detail, chat = d.chat || {};
      var wrap = h("div", { class: "ims-detail" });
      var p = PLAT[d.platform] || { label: d.platform };
      var watched = !!chat.watching;
      var running = (chat.turn_state || "") === "running";
      var pinMissing = pinMissingOf(chat);
      var draftKey = d.platform + ":" + d.chat_id;

      var dhead = h("div", { class: "ims-dhead" },
        h("button", { class: "ims-btn ghost", type: "button", title: "返回",
                      onclick: function () { S.detail = null; paint(); } },
          h("span", { class: "ims-ico", html: icon("back", 15) })),
        h("span", { class: "ims-name", title: d.chat_id ? "会话 ID（排障用）：" + d.chat_id : "",
                    text: chat.name || "未命名会话" }),
        h("span", { class: "ims-tag", style: "color:" + (p.color || "var(--fg3)"), text: p.label }),

        stateChip(chat),
        h("span", { class: "ims-grow" }),
        chat.dsh_session ? goSessionBtn(d.platform, d.chat_id, true) : null,
        (watched && !running && !chat.workspace_missing && (chat.pending || 0) > 0) ? h("button", {
          class: "ims-btn mini", type: "button",
          title: "把最新待回交给 agent，不等下一条新消息",
          onclick: function () {
            api("/api/chat/wake", { body: { platform: d.platform, chat_id: d.chat_id,
                                            workspace: actionWs(chat) } })
              .then(function (r) {
                if (r && r.ok) say("已唤醒 agent 处理 " + r.pending + " 条待回");
                else say(r && r.reason === "running" ? "agent 正在处理这一轮"
                  : (r && r.reason === "empty" ? "没有待回消息"
                  : (r && r.reason === "not_watching" ? "先打开这个会话的值守"
                  : "没唤醒：" + ((r && r.reason) || "未知"))));
                refreshDetail(); loadChats();
              });
          }
        }, h("span", { class: "ims-ico", html: icon("play", 13) }), "现在处理") : null,
        chat.blocked
          ? h("button", {
              class: "ims-btn mini", type: "button", title: "取消屏蔽：恢复同步这个会话的消息",
              onclick: function () {
                setChatBlocked(d.platform, d.chat_id, false, { name: chat.name, kind: chat.kind })
                  .then(refreshDetail);
              }
            }, "取消屏蔽")
          : h("button", {
              class: "ims-btn mini", type: "button",
              title: "屏蔽：值守不再同步这个会话（群或单聊都一样），也不计数",
              onclick: function () {
                confirmBlock(chat.name || "这个会话").then(function (ok) {
                  if (!ok) return;
                  setChatBlocked(d.platform, d.chat_id, true, { name: chat.name, kind: chat.kind })
                    .then(refreshDetail);
                });
              }
            }, h("span", { class: "ims-ico", html: icon("mute", 13) }), "屏蔽"),
        h("button", {
          class: "ims-btn mini", type: "button",
          title: chat.blocked ? "已屏蔽，先取消屏蔽才能拉取" : "现在拉一次这个会话",
          disabled: !!chat.blocked,
          onclick: function () {
            api("/api/poll", { method: "POST", body: { platform: d.platform, chat_id: d.chat_id,
                                                       name: chat.name, kind: chat.kind } })
              .then(function (r) {
                say(r.fetched ? "已拉取 · 新 " + (r.new || 0) + " 条" + (r.woke ? " · 已唤醒 agent" : "")
                              : ("没拉：" + (r.skipped || r.error || "未知原因")));
                return api("/api/thread?platform=" + encodeURIComponent(d.platform) +
                           "&chat_id=" + encodeURIComponent(d.chat_id) + "&limit=30");
              })
              .then(function (r) {
                if (!r || (r.error && !r.chat)) return;
                S.detail.chat = r.chat; S.thread = r.items || []; paint();
              })
              .catch(function (e) { say("拉取失败：" + shortReason(e)); });
          }
        }, h("span", { class: "ims-ico", html: icon("sync", 13) }), "拉一次"),
        modeSelect(chat));
      wrap.appendChild(dhead);
      if (!watched) {
        wrap.appendChild(h("div", {
          class: "ims-hint", style: "padding:4px var(--pad) 0",
          text: "未值守：在 agent 会话里让我开值班，或选上面的「关注程度」；工作区在加入时生效",
        }));
      }
      wrap.appendChild(h("div", { class: "ims-hint", style: "padding:6px var(--pad) 0",
                                  text: "只显示最近 30 条；更早消息去 IM 客户端或 DSH 会话看" }));
      if (chat.command && chat.command.result) {
        var cmdLabel = {
          starting: "IM 指令：正在启动值班",
          started: "IM 指令：已启动值班",
          already: "IM 指令：已有值班，没有重复创建",
          blocked: "IM 指令：会话已屏蔽，未启动",
          failed: "IM 指令：启动失败",
        }[chat.command.result] || ("IM 指令：" + chat.command.result);
        wrap.appendChild(h("div", {
          class: "ims-hint" + (chat.command.result === "failed" ? " ims-err" : ""),
          style: "padding:2px var(--pad) 0",
          text: cmdLabel + (chat.command.reason ? " · " + chat.command.reason : "") +
            (chat.command.at ? " · " + fmtTime(chat.command.at) : ""),
        }));
        var cmdReply = chat.command.reply;
        if (cmdReply && cmdReply.at) {
          wrap.appendChild(h("div", {
            class: "ims-hint" + (cmdReply.ok ? "" : " ims-err"),
            style: "padding:0 var(--pad)",
            text: "启动回执：" + (cmdReply.ok
              ? "已发" : "发送失败 · " + (cmdReply.error || "unknown")) +
              " · " + fmtTime(cmdReply.at),
          }));
        }
      }
      var sil = chat.silent || {};
      var hintParts = [];
      if (chat.kind !== "group" && chat.watching && chat.wake_mode === "mention") {
        hintParts.push("只盯 @我：对方 @ 你（或正文写 @你的名字）才唤醒 agent；其它消息只记知会、不算待回。");
      }
      if (sil.count) {
        hintParts.push("最近 " + sil.count + " 条没有唤醒：" + skipText(sil.skip) + "。");
      }
      if (hintParts.length) {
        wrap.appendChild(h("div", { class: "ims-hint", style: "padding:2px var(--pad) 0",
          text: hintParts.join(" ") }));
      }
      if (pinMissing) {
        wrap.appendChild(h("div", { class: "ims-banner warn" },
          h("span", { class: "ims-ico", html: icon("bell", 13) }),
          h("span", { style: "flex:1;min-width:0;overflow-wrap:anywhere",
            text: "固定会话在 DSH 里找不到了：没有自动换成新会话，绑定和待回都保留。" +
                  "请在 DSH 里恢复这个会话，或换绑 / 解除固定。" })));
      }

      // 工作区常显：没值守也能先选好，加入时直接带上，避免「先跑默认、再改」。
      var wsCur = S.wsPicked ? S.detailWs
                : (chat.workspace || (!watched ? joinWorkspace() : ""));
      var wsHint = chat.workspace
        ? (chat.workspace_missing ? "目录不存在，改绑后才能处理"
           : (chat.workspace_in_dsh ? "DSH 工作区" : "不在 DSH 工作区列表里"))
        : "未显式绑定，跟随 DSH 默认" +
          (chat.workspace_effective_title ? "：" + chat.workspace_effective_title : "");
      if (chat.session_pinned) wsHint = "已固定会话，工作区跟随该会话";
      wrap.appendChild(h("div", { class: "ims-rowline", style: "padding:0 var(--pad) 6px" },
        h("span", { class: "ims-hint", text: "工作区" }),
        wsOptions(wsCur, function (v) {
          S.detailWs = v; S.wsPicked = true;
          pickWorkspace(d.platform, d.chat_id, v, function () {
            S.wsPicked = false; loadChats(); refreshDetail();
          });
        }, true, chat.session_pinned
          ? { disabled: true, title: "已固定会话，工作区跟随该会话" } : null),
        h("span", { class: "ims-hint" + (chat.workspace_missing ? " ims-err" : ""),
                    text: wsHint }),
        h("span", { class: "ims-grow" }),
        watched ? null : h("span", { class: "ims-hint", text: "加入值守时生效" })));

      var sid = chat.dsh_session || "";
      wrap.appendChild(h("div", { class: "ims-rowline", style: "padding:0 var(--pad) 6px" },
        h("span", { class: "ims-hint", text: "DSH 会话" }),
        sid ? h("span", { class: "ims-wschip", title: sid },
                h("span", { class: "ims-ico", html: icon("spark", 12) }),
                sid.replace("session-", "").slice(0, 8) + "…")
            : h("span", { class: "ims-hint", text: "还没跑过；命中新消息时自动创建" }),
        h("span", { class: "ims-hint", title: chat.session_bound_at ? "绑于 " + fmtTime(chat.session_bound_at) : "",
                    text: (chat.session_turns || 0) + " 轮" }),
        chat.session_pinned
          ? h("span", { class: "ims-tag", style: "color:var(--accent)", text: "已固定" }) : null,
        h("span", { class: "ims-grow" }),
        sessionPinControls(d, chat),
        newSessionBtn(d, chat)));
      if (chat.session_pinned) {
        wrap.appendChild(h("div", {
          class: "ims-hint", style: "padding:0 var(--pad) 6px",
          text: "长期复用这个会话：不跑保温，不因闲置或丢失自动重开。",
        }));
      }

      if (watched) {
        wrap.appendChild(h("div", { class: "ims-rowline", style: "padding:0 var(--pad) 6px" },
          h("span", { class: "ims-hint", text: "发送方式" }),
          sendModeControl(chat),
          h("span", { class: "ims-hint", text: chatSendModeHint(chat) }),
          h("span", { class: "ims-grow" })));
        // 发言权：群才有；未定义时全自动已暂停，点一下就能定义（spec 0051）。
        if (chat.kind === "group") {
          var rt = rightsOf(d);
          var rCustom = rt ? rt.rights_custom === true : null;
          wrap.appendChild(h("div", { class: "ims-rowline", style: "padding:0 var(--pad) 6px" },
            h("span", { class: "ims-hint", text: "发言权" }),
            h("span", { class: "ims-hint",
                        text: rCustom === null ? "未知" : (rCustom ? "本群已改" : "默认口径") }),
            h("span", { class: "ims-hint", text: rightsHint(rt) }),
            h("span", { class: "ims-grow" }),
            h("button", {
              class: "ims-btn mini", type: "button",
              title: "只改工作本里的「我在这个群的发言权」这一段；默认口径不用动",
              onclick: function (ev) { openRightsEdit(d, ev.currentTarget); }
            }, "编辑")));
        }
        if (chat.last_warm_at || (chat.last_reset && chat.last_reset.at)) {
          wrap.appendChild(h("div", { class: "ims-hint", style: "padding:0 var(--pad) 6px",
            text: [
              (chat.last_reset && chat.last_reset.at)
                ? resetReasonText(chat.last_reset) + "（" + fmtTime(chat.last_reset.at) + "）" : "",
              chat.last_warm_at
                ? "上次保温 " + fmtTime(chat.last_warm_at) + (chat.last_warm_ok === false ? "（失败）" : "")
                : ""
            ].filter(Boolean).join(" · ") }));
        }
        if ((chat.turn_state || "") === "warm") {
          wrap.appendChild(h("div", { class: "ims-hint", style: "padding:0 var(--pad) 6px",
                                      text: "正在跑值守心跳：续上下文缓存 + 按 skill 规则整理记忆文件（单聊一份人物档案，群工作本与人物档案）；有新消息会立刻打断它。" }));
        } else if (running) {
          wrap.appendChild(h("div", { class: "ims-hint", style: "padding:0 var(--pad) 6px",
                                      text: "agent 正在这通会话里处理；去会话能看到它拉消息、查工作区的过程。" }));
        } else if (chat.last_ok === false && !pinMissing) {
          wrap.appendChild(h("div", { class: "ims-hint ims-err", style: "padding:0 var(--pad) 6px",
                                      text: "上一轮失败：" + (chat.last_reason || "未知原因") + "；下一轮有新消息会再喊。" }));
        } else if ((chat.pending || 0) > 0 && sid) {
          wrap.appendChild(h("div", { class: "ims-hint", style: "padding:0 var(--pad) 6px",
                                      text: afterTurnHint(chat) }));
        }
      }

      if (chat.blocked) {
        wrap.appendChild(h("div", { class: "ims-banner warn" },
          h("span", { class: "ims-ico", html: icon("mute", 13) }),
          h("span", { text: "已屏蔽：值守不再同步这个会话的新消息，它也不会出现在任何列表与计数里。下面只有屏蔽前的历史。" }),
          h("span", { class: "ims-grow" }),
          h("button", {
            class: "ims-btn mini", type: "button",
            onclick: function () {
              setChatBlocked(d.platform, d.chat_id, false, { name: chat.name, kind: chat.kind })
                .then(refreshDetail);
            }
          }, "取消屏蔽")));
      }

      // 记忆文件：单聊只有对方的人物档案一份（拿不到人物 ID 才退回工作本兜底）；
      // 群给「会话工作本」摘要 + 本群人物 chips。详情只露摘要，编辑到「服务对象」。
      var tgt = targetOfChat(d.platform, d.chat_id);
      var isGroup = (chat.kind || (chatOf(d.platform, d.chat_id) || {}).kind) === "group";
      if (!isGroup) {
        if (tgt) {
          var person = tgt.person;
          var strip = h("div", { class: "ims-habits" });
          if (person) {
            strip.appendChild(h("span", { class: "ims-hint", style: "flex:none", text: "人物档案" }));
            strip.appendChild(h("span", {
              class: "ims-habitchip", title: person.path || "",
              text: person.excerpt || "还没有写内容"
            }));
            strip.appendChild(h("span", { class: "ims-grow" }));
            strip.appendChild(h("button", {
              class: "ims-btn mini ghost", type: "button", title: "去「服务对象 · 人物」编辑这份档案",
              onclick: function () { goTargets("persons"); }
            }, "查看 →"));
          } else {
            strip.appendChild(h("span", { class: "ims-hint", style: "flex:none", text: "会话工作本" }));
            strip.appendChild(h("span", {
              class: "ims-habitchip", title: tgt.profile_path || "",
              text: tgt.profile_excerpt || "还没有写内容"
            }));
            strip.appendChild(h("span", { class: "ims-grow" }));
            strip.appendChild(h("button", {
              class: "ims-btn mini ghost", type: "button", title: "去「服务对象 · 群聊」编辑工作本",
              onclick: function () { goTargets("targets"); }
            }, "查看 →"));
          }
          wrap.appendChild(strip);
        }
      } else {
        if (tgt) {
          wrap.appendChild(h("div", { class: "ims-habits" },
            h("span", { class: "ims-hint", style: "flex:none", text: "会话工作本" }),
            h("span", { class: "ims-habitchip", title: tgt.profile_path || "",
                        text: tgt.profile_excerpt || "还没有写内容" }),
            h("span", { class: "ims-grow" }),
            h("button", {
              class: "ims-btn mini ghost", type: "button", title: "去「服务对象 · 群聊」编辑工作本",
              onclick: function () { goTargets("targets"); }
            }, "查看 →")));
        }
        // 本群人物：/api/persons 里 chat_ids 含当前会话的前 3 个，点一下去人物段。
        var mates = (S.persons || []).filter(function (p) {
          return personChats(p).some(function (c) {
            return c.platform === d.platform && c.chat_id === d.chat_id;
          });
        }).slice(0, 3);
        if (mates.length) {
          var chips = h("div", { class: "ims-habits" },
            h("span", { class: "ims-hint", style: "flex:none", text: "本群人物" }));
          mates.forEach(function (p) {
            chips.appendChild(h("button", {
              class: "ims-pchip", type: "button",
              title: "查看「" + personName(p) + "」的人物档案",
              onclick: function () { goTargets("persons"); }
            }, personName(p)));
          });
          chips.appendChild(h("span", { class: "ims-grow" }));
          chips.appendChild(h("button", {
            class: "ims-btn mini ghost", type: "button", title: "去「服务对象 · 人物」",
            onclick: function () { goTargets("persons"); }
          }, "全部 →"));
          wrap.appendChild(chips);
        }
      }

      if (S.threadOffline) {
        wrap.appendChild(h("div", { class: "ims-banner warn" },
          h("span", { class: "ims-ico", html: icon("bell", 13) }),
          h("span", { text: "在线拉取失败，下面只有本地指针" +
            (S.threadError ? "：" + String(S.threadError).slice(0, 80) : "") })));
      } else if (S.threadError) {
        wrap.appendChild(h("div", { class: "ims-banner warn" },
          h("span", { class: "ims-ico", html: icon("bell", 13) }),
          h("span", { text: String(S.threadError).slice(0, 120) })));
      }

      var thread = h("div", { class: "ims-thread" });
      if (!S.thread.length) {
        thread.appendChild(h("div", { class: "ims-empty",
          text: chat.blocked ? "这个会话已屏蔽，不同步新消息"
            : ((S.threadOffline || S.threadError) ? "拉取失败，先看上面的错误提示" : "在线没有拉到消息") }));
      }
      S.thread.forEach(function (m) {
        var me = !!m.is_self;
        var body = msgText(m.content, m.state, m.kind, m.msg_type) || "（本地只有指针）";
        var q = m.quote && typeof m.quote === "object" ? m.quote : null;
        var quoted = null;
        if (q) {
          var qt = String(q.content || "").replace(/\s+/g, " ").trim();
          if (!qt) qt = MEDIA_LABEL[q.msg_type] || "（原消息无正文）";
          if (qt.length > 200) qt = qt.slice(0, 200) + "…";
          quoted = h("div", { class: "ims-quote",
            text: "↪ 引用 " + (q.sender_name || "对方") + "：" + qt });
        } else if (m.reply_to) {
          quoted = h("div", { class: "ims-quote", text: "↪ 引用一条更早的消息（原消息取不到）" });
        }
        var meta = h("div", { class: "ims-msg-meta",
          text: (me ? "我" : (m.sender_name || "对方")) + " · " + (m.ts || fmtTime(m.ts_epoch)) });
        if (m.skip && m.state !== "new") {
          meta.appendChild(h("span", { class: "ims-link",
            title: "这条没有叫醒 agent：" + skipText(m.skip),
            text: " · 未唤醒：" + skipText(m.skip) }));
        }
        if (m.app_link) {
          meta.appendChild(h("a", { class: "ims-link", href: m.app_link,
            target: "_blank", rel: "noreferrer", text: "在飞书打开" }));
        } else if (MEDIA_LABEL[m.msg_type]) {
          meta.appendChild(h("span", { class: "ims-link",
            text: (m.media_paths && m.media_paths.length) ? "已在会话中附带" : "在 IM 客户端查看" }));
        }
        thread.appendChild(h("div", { class: "ims-msg" + (me ? " me" : "") },
          meta,
          quoted,
          body));
      });
      wrap.appendChild(thread);

      var ta = h("textarea", { class: "ims-ta", placeholder: "手动发一条（以你本人身份发出）；agent 的回复也会同步到这里" });
      ta.value = S.composerDrafts[draftKey] || "";
      ta.addEventListener("input", function () { S.composerDrafts[draftKey] = ta.value; });
      var hint = h("span", { class: "ims-hint", text: running ? "agent 处理中，手动发送不受影响" : "" });

      var sendBtn = h("button", { class: "ims-btn primary", type: "button" },
        h("span", { class: "ims-ico", html: icon("send", 14) }), "发送");
      S._sendBtn = sendBtn;
      sendBtn.addEventListener("click", function () {
        var text = ta.value.trim();
        if (!text) return say("先写点东西");
        sendBtn.disabled = true;
        api("/api/send", { body: { platform: d.platform, chat_id: d.chat_id, text: text, msg_id: d.msg_id } })
          .then(function (r) {
            sendBtn.disabled = false;
            if (r.ok) {
              say("已发出");
              ta.value = "";
              delete S.composerDrafts[draftKey];
              openThread(d.platform, d.chat_id, ""); loadStatus();
            } else say("发送失败：" + (r.reason || "未知原因"));
          }).catch(function (e) { sendBtn.disabled = false; say("发送失败：" + e); });
      });
      var canIgnore = !!d.msg_id && (chat.pending || 0) > 0;
      var ignoreBtn = h("button", {
        class: "ims-btn", type: "button", disabled: !canIgnore,
        title: canIgnore ? "把这一条标记为忽略；正文保留在本地"
                         : "没有可忽略的待回消息"
      }, "忽略这条");
      ignoreBtn.addEventListener("click", function () {
        if (!canIgnore) return;
        api("/api/state", { body: { platform: d.platform, msg_id: d.msg_id, state: "ignored" } })
          .then(function () { say("已忽略"); S.detail = null; loadChats(); loadStatus(); paint(); });
      });

      wrap.appendChild(h("div", { class: "ims-compose" },
        ta,
        h("div", { class: "ims-rowline" },
          sendBtn, ignoreBtn, h("span", { class: "ims-grow" }), hint)));
      S._ta = ta; S._hint = hint;
      return wrap;
    }

    // 「关注程度」：一档三态，后端一次写 watching / timer / wake_mode。
    // 群与私聊共用；私聊的 mention = 只认 @，all = 每条都唤醒。
    function setChatMode(c, mode) {
      api("/api/chat/mode", { body: { platform: c.platform, chat_id: c.chat_id,
                                      name: c.name, kind: c.kind, mode: mode } })
        .then(function (r) {
          if (!r.ok) return say("没改成：" + (r.reason || ""));
          c.watching = !!r.chat.watching;
          c.timer = r.chat.timer;
          c.wake_mode = r.chat.wake_mode;
          if (r.chat.dsh_session) c.dsh_session = r.chat.dsh_session;
          var isGroup = c.kind === "group";
          // open 三态：null=没尝试（off / 未值守）、ok=会话已开、skipped=真的在跑没打断。
          var opened = !r.open ? ""
            : (r.open.ok && r.open.skipped ? " · 会话正在处理"
              : (r.open.ok ? " · 会话已开"
                : "；会话没起来：" + (r.open.reason || "未知原因")));
          // 会话状态说清楚：还绑着就继续用；没有绑定的，下一轮命中才开，别让人以为按钮坏了。
          var session = mode === "off" || opened ? ""
            : ((r.chat && r.chat.dsh_session) ? " · 继续用当前会话" : " · 下一条命中开新会话");
          say((mode === "off"
            ? "已改为不盯：不再拉这个" + (isGroup ? "群" : "会话")
            : (mode === "all"
                ? (isGroup ? "已改为全部消息：非 @ 只看不回，@ 你照常回"
                           : "已改为全部消息：每条新消息都唤醒")
                : "已改为只盯 @我：" + (isGroup ? "只有 @ 你才唤醒"
                                               : "对方 @ 你才唤醒，闲聊只记知会"))) + opened + session);
          // 详情头部也挂这个下拉：切完把会话行 / 提示刷成服务端的最新状态。
          loadChats(); loadStatus();
          if (S.detail) refreshDetail();
        });
    }

    function chatModeOf(c) {
      // timer 没起来 = 实际一条都不拉，按「不盯」显示，别让卡片说谎。
      if (!c.watching) return "off";
      if (c.kind === "group" ? c.timer !== 1 : c.timer === -1) return "off";
      return c.wake_mode === "all" ? "all" : "mention";
    }

    function progressCardHint(c) {
      var key = c.kind === "group" ? "progress_card_group" : "progress_card";
      var globalOn = ((S.cfg || {}).dsh || {})[key] === true;
      var who = c.kind === "group" ? "群" : "私聊";
      if (c.progress_card === true) return "仅这个" + who + "开";
      if (c.progress_card === false) return "仅这个" + who + "关";
      return "跟随全局（当前" + (globalOn ? "开" : "关") + "）";
    }

    function setChatProgress(c, mode) {
      api("/api/chat/progress", { body: { platform: c.platform, chat_id: c.chat_id,
                                          name: c.name, kind: c.kind, mode: mode } })
        .then(function (r) {
          if (!r.ok) return say("没改成：" + (r.reason || ""));
          c.progress_card = r.progress_card;
          say(mode === "inherit" ? "进度卡已改为跟随全局"
            : (mode === "on" ? "已只给这个会话开进度卡" : "已只关这个会话的进度卡"));
          loadChats();
          if (S.detail) refreshDetail();
        });
    }

    function progressCardControl(c) {
      var sel = h("select", {
        class: "ims-select", title: "进度卡：跟随全局 / 开 / 关",
        onchange: function (e) { setChatProgress(c, e.target.value); }
      },
        h("option", { value: "inherit", text: "跟随全局" }),
        h("option", { value: "on", text: "开" }),
        h("option", { value: "off", text: "关" }));
      sel.value = c.progress_card === true ? "on" : c.progress_card === false ? "off" : "inherit";
      return sel;
    }

    function progressStateText(p) {
      if (!p || !p.state) return "";
      if (p.state === "running") return "处理中";
      if (p.state === "replied") return "已回复";
      if (p.state === "done") return "已完成";
      if (p.state === "cancelled") return "已暂停";
      if (p.state === "failed") return "处理中断";
      return "";
    }

    // 群卡片 / 详情头部 / 分身卡片共用：不盯 / 只盯 @我 / 全部消息
    function modeSelect(c) {
      var cur = chatModeOf(c);
      var isGroup = c.kind === "group";
      // 判不了 @ 就置灰，不给一个永远不触发的开关；企微群也只能选全部消息。
      var canMention = c.mentionable !== false;
      var title = isGroup
        ? "关注程度：不盯=一条不拉；只盯 @我=只有 @你的消息唤醒 agent；" +
          "全部消息=非 @ 也唤醒（只看不回、要你表态的进日报），@ 你照常回" +
          (canMention ? "" : "。该平台读不到 @，群只能按全部消息")
        : "关注程度：不盯=一条不拉；只盯 @我=对方 @ 你（或正文写 @你的名字）才唤醒 agent，" +
          "其它消息只记知会；全部消息=每条新消息都唤醒" +
          (canMention ? "" : "。该平台读不到 @ 信息，只认 @ 用不了");
      var sel = h("select", {
        class: "ims-select ims-mode", title: title,
        onchange: function (e) { setChatMode(c, e.target.value); }
      },
        h("option", { value: "off", text: "不盯" }),
        h("option", {
          value: "mention", text: "只盯 @我", disabled: !canMention,
          title: canMention ? "" : "该平台读不到 @ 信息（没有 mentions，也拿不到你的显示名），这个模式不会触发"
        }),
        h("option", { value: "all", text: "全部消息" }));
      sel.value = cur;
      return sel;
    }

    // 单个会话的定时拉取开关（群默认 -1 = 点开才拉）
    function setChatTimer(c, timer) {
      api("/api/chat/timer", { body: { platform: c.platform, chat_id: c.chat_id,
                                       name: c.name, kind: c.kind, timer: timer } })
        .then(function (r) {
          if (!r.ok) return say("没改成：" + (r.reason || ""));
          c.timer = timer;
          say(timer === 1 ? "已加入定时检测（每轮会拉这个群）" : "已改为点开才拉");
          loadChats(); loadStatus();
        });
    }

    // 屏蔽是不可逆的本地动作：后端会忽略当前待回并清空正文，取消屏蔽也不恢复。
    function confirmBlock(name) {
      if (typeof window === "undefined" || !window.confirm) return Promise.resolve(true);
      return Promise.resolve(window.confirm(
        "屏蔽「" + (name || "这个会话") + "」？\n" +
        "会立即忽略它当前的待回，并清空本地保存的消息正文；取消屏蔽不会恢复。"));
    }

    // 屏蔽 / 取消屏蔽一个群或一个单聊：屏蔽后不同步（不拉取、不计数）
    function setChatBlocked(platform, chatId, blocked, extra) {
      extra = extra || {};
      return api("/api/chat/block", { method: "POST", body: {
        platform: platform, chat_id: chatId, blocked: !!blocked,
        name: extra.name, kind: extra.kind
      } }).then(function (r) {
        if (!r || !r.ok) { say("没改成：" + ((r && r.reason) || "未知原因")); return r; }
        (S.chats || []).forEach(function (c) {
          if (c.platform === platform && c.chat_id === chatId) c.blocked = r.blocked ? 1 : 0;
        });
        say(blocked
          ? ("已屏蔽，之后不再同步" + (r.ignored ? "；顺手忽略 " + r.ignored + " 条待回" : ""))
          : "已取消屏蔽，点开或下一轮会重新同步");
        return Promise.all([loadChats(), loadStatus()]).then(function () { return r; });
      });
    }

    // ---- 分身实例（原「客服」页）----------------------------------------
    /** 「值守中」列表的状态筛选：只看这通会话此刻在干什么，纯前端派生。 */
    function dutyStateHit(kind, c) {
      if (kind === "running") return c.turn_state === "running";
      if (kind === "failed") {
        return c.last_ok === false && c.turn_state !== "running" && c.turn_state !== "warm";
      }
      if (kind === "pending") return (c.pending || 0) > 0;
      return true;
    }

    function serviceView() {
      var scroll = h("div", { class: "ims-scroll" });
      var all = S.chats || [];
      // 这个页签只放「正在值守」的会话；找新会话用顶部搜索，
      // 群清单与已屏蔽都收起来（屏蔽恢复在设置里）。
      var watched = all.filter(function (c) { return c.watching && !c.blocked; });
      var f = S.dutyFilter;
      var countEl = h("span");
      var listWrap = h("div");
      var cardOf = {};

      function hit(c) {
        if (f.platform && c.platform !== f.platform) return false;
        if (!dutyStateHit(f.kind, c)) return false;
        return nameHit(c.name, queryTokens(f.q));
      }
      function resetAll() {
        f.q = ""; f.kind = "all"; f.platform = "";
        paintBody(true);
      }
      function apply() {
        var rows = watched.filter(hit);
        countEl.textContent = listCountText(rows.length, watched.length, "个会话");
        listWrap.textContent = "";
        if (!watched.length) {
          if (S.chatsLoaded) listWrap.appendChild(h("div", { class: "ims-empty",
            text: "还没有值守会话。用上面的搜索加入一个人或一个群。" }));
          return;
        }
        if (!rows.length) {
          listWrap.appendChild(filterEmpty("没有匹配的值守会话。", resetAll));
          return;
        }
        rows.forEach(function (c) {
          var card = cardOf[c.platform + ":" + c.chat_id];
          if (card) listWrap.appendChild(card);
        });
      }

      scroll.appendChild(searchCard());
      scroll.appendChild(dutyCard());

      var bar = watched.length ? filterBar({
        store: f, rows: watched,
        specs: [
          ["all", "全部", "不加状态筛选"],
          ["running", "处理中", "只看 agent 正在这通会话里处理的"],
          ["failed", "上轮失败", "只看上一轮失败、还没恢复的会话"],
          ["pending", "待回", "只看还有没回的待回消息的会话"]
        ],
        platforms: platformList(watched), placeholder: "搜索值守会话名称",
        nameOf: function (c) { return c.name; },
        stateHit: dutyStateHit, onApply: apply
      }) : null;

      scroll.appendChild(h("div", { class: "ims-card" },
        h("div", { class: "ims-card-h" },
          h("span", { class: "ims-ico", html: icon("headset", 15) }),
          "值守中", countEl),
        h("div", { class: "ims-hint", text: "值守 = 这通会话的新消息会唤醒 agent。一通会话绑一个 DSH 会话，默认永久复用；工作区决定 agent 调研的范围。" }),
        bar));
      scroll.appendChild(listWrap);

      watched.forEach(function (c) {
        var p = PLAT[c.platform] || { label: c.platform, color: "var(--fg3)" };
        var running = c.turn_state === "running";
        var pinMissing = pinMissingOf(c);
        var tgt = targetOfChat(c.platform, c.chat_id);
        var prof = (tgt && tgt.profile_excerpt) || "";
        cardOf[c.platform + ":" + c.chat_id] = h("div", { class: "ims-card" },
          h("div", { class: "ims-card-h" },
            h("div", { class: "ims-avatar", style: "--pc:" + p.color, text: (c.name || "?")[0] }),
            h("span", { class: "ims-name", text: c.name || "未命名会话" }),
            h("span", { class: "ims-tag", style: "color:" + p.color, text: p.label }),
            c.session_pinned
              ? h("span", { class: "ims-tag", style: "color:var(--accent)", text: "已固定" }) : null,
            running ? h("span", { class: "ims-tag", style: "color:var(--ok)", text: "处理中" })
                    : (c.turn_state === "warm"
                        ? h("span", { class: "ims-tag", style: "color:var(--fg3)", text: "记忆整理中" })
                        : (c.duty && c.duty.state === "closing"
                            ? h("span", { class: "ims-tag", style: "color:var(--warn)", text: "任务已完成" })
                            : (c.last_ok === false
                                ? h("span", { class: "ims-tag", style: "color:var(--danger)", text: "上轮失败" })
                                : h("span", { class: "ims-tag", style: "color:var(--accent)", text: "值守中" })))),
            c.kind === "group" ? h("span", { class: "ims-tag", style: "color:var(--fg3)", text: "群" }) : null,
            h("span", { class: "ims-grow" }),
            c.dsh_session ? goSessionBtn(c.platform, c.chat_id, true) : null,
            h("button", { class: "ims-btn mini", type: "button", onclick: function () { openThread(c.platform, c.chat_id, ""); } }, "打开"),
            h("button", {
              class: "ims-btn mini danger", type: "button", title: "屏蔽：不再同步这个会话（值守配置保留，取消屏蔽后恢复）",
              onclick: function () {
                confirmBlock(c.name || "这个会话").then(function (ok) {
                  if (!ok) return;
                  setChatBlocked(c.platform, c.chat_id, true, { name: c.name, kind: c.kind })
                    .then(paint);
                });
              }
            }, "屏蔽")),
          (c.silent && c.silent.count
            ? h("div", { class: "ims-hint", style: "padding:0 2px 2px",
                title: "这些消息收到了，但没进唤醒批次；点「打开」看每条原因",
                text: "最近 " + c.silent.count + " 条没有唤醒：" + skipText(c.silent.skip) })
            : null),
          h("div", { class: "ims-rowline" },
            h("span", { class: "ims-hint", text: "工作区" }),
            wsOptions(c.workspace || "", function (v) {
              pickWorkspace(c.platform, c.chat_id, v, loadChats);
            }, true, c.session_pinned
              ? { disabled: true, title: "已固定会话，工作区跟随该会话" } : null),
            c.session_pinned
              ? h("span", { class: "ims-hint", text: "已固定会话，工作区跟随该会话" })
              : (c.workspace
                  ? (c.workspace_missing
                      ? h("span", { class: "ims-tag", style: "color:var(--danger)", text: "工作区不存在" })
                      : (c.workspace_in_dsh
                          ? null
                          : h("span", { class: "ims-tag", style: "color:var(--warn)", text: "不在 DSH 工作区里" })))
                  : h("span", { class: "ims-hint",
                                text: "跟随 DSH 默认" + (c.workspace_effective_title ? "：" + c.workspace_effective_title : "") }))),
          h("div", { class: "ims-rowline" },
            h("span", { class: "ims-hint", text: "DSH 会话" }),
            c.dsh_session
              ? h("span", { class: "ims-wschip", title: c.dsh_session },
                  h("span", { class: "ims-ico", html: icon("spark", 12) }),
                  c.dsh_session.replace("session-", "").slice(0, 8) + "…")
              : h("span", { class: "ims-hint", text: "还没跑过；命中新消息时自动创建" }),
            h("span", { class: "ims-hint", title: c.session_bound_at ? "绑于 " + fmtTime(c.session_bound_at) : "",
                        text: (c.session_turns || 0) + " 轮" }),
            (c.session_turns || 0) > 50 && !c.session_pinned
              ? h("span", { class: "ims-tag", style: "color:var(--warn)", text: "较长，可新建" }) : null,
            c.dsh_session ? h("button", {
              class: "ims-btn mini", type: "button",
              onclick: function () {
                if (navigator.clipboard) navigator.clipboard.writeText(c.dsh_session).then(function () { say("会话 id 已复制"); });
              }
            }, "复制") : null,
            h("span", { class: "ims-grow" }),
            newSessionBtn({ platform: c.platform, chat_id: c.chat_id }, c)),
          h("div", { class: "ims-kv" },
            h("span", null,
              h("b", { text: c.kind === "group" ? "群聊" : "私聊" }),
              " · " + (c.last_msg_at ? "最近消息 " + fmtTime(c.last_msg_at) : "还没有消息")),
            h("span", {
              title: c.streamed
                ? "账号流每 " + ((((S.status || {}).poll || {}).fast_sec) || 60) + " 秒检查一次全部值守会话；安静会话没有新消息就不会刷新「上次读取」。"
                : "这个平台没有账号级消息流，只能按慢车道对账逐个读取；「上次读取」就是最近一次拉取的时间。",
              text: c.last_sync ? "上次读取 " + fmtTime(c.last_sync) : "还没读取"
            })),
          running
            ? h("div", { class: "ims-hint", text: "agent 正在这通会话里处理；去会话能看到它拉消息、查工作区的过程。" })
            : (c.last_ok === false
                ? h("div", { class: "ims-hint ims-err", text: pinMissing
                    ? "固定会话在 DSH 里找不到了：没有自动更换，绑定和待回保留。请恢复该会话，或打开详情换绑 / 解除固定。"
                    : "上一轮失败：" + (c.last_reason || "未知原因") + "；下一轮有新消息会再喊。" })
                : ((c.pending || 0) > 0 && c.dsh_session
                    ? h("div", { class: "ims-hint", text: afterTurnHint(c) })
                    : null)),
          prof ? h("div", { class: "ims-note" },
            h("span", { class: "ims-ico", html: icon("note", 13) }),
            h("span", { class: "ims-note-body", text: prof }))
            : h("div", { class: "ims-hint", text: c.kind === "group"
                ? "还没有会话工作本，去「服务对象 · 群聊」补一份；agent 起草时会按它对齐本群要求"
                : "人物档案还是空的，去「服务对象 · 人物」写一份；单聊只有这一份记忆" }),
          h("div", { class: "ims-rowline" },
            h("span", { class: "ims-hint", text: "发送" }),
            sendModeControl(c),
            h("span", { class: "ims-hint", text: chatSendModeHint(c) }),
            h("span", { class: "ims-grow" })),
          h("div", { class: "ims-rowline" },
            h("span", { class: "ims-hint", text: "进度卡" }),
            progressCardControl(c),
            h("span", { class: "ims-hint", text: progressCardHint(c) }),
            h("span", { class: "ims-grow" }),
            progressStateText(c.progress)
              ? h("span", { class: "ims-tag", text: "进度卡：" + progressStateText(c.progress) +
                  (c.progress.updated_at ? " · " + fmtTime(c.progress.updated_at) : "") })
              : null),
          h("div", { class: "ims-rowline" },
            modeSelect(c),
            h("span", { class: "ims-grow" }),
            c.last_error && !pinMissing
              ? h("span", { class: "ims-hint ims-err", text: String(c.last_error).slice(0, 36) }) : null,
            h("button", {
              class: "ims-btn danger mini", type: "button", title: "移出值守（不再唤醒 agent）",
              onclick: function () {
                if (running && typeof window !== "undefined" && window.confirm &&
                    !window.confirm("「" + (c.name || "这个会话") + "」正在处理中，" +
                                    "移出值守会打断当前 agent 轮次。继续？")) return;
                api("/api/unwatch", { body: { platform: c.platform, chat_id: c.chat_id } })
                  .then(function () { say("已移出值守"); loadChats(); });
              }
            }, "移出")));
      });

      if (bar) bar.sync(); else apply();
      return scroll;
    }

    // 搜人 + 搜群：一个输入框、一个结果列表；只显示可读名称，不露 imid。
    function searchCard() {
      var sel = h("select", { class: "ims-select" });
      ["feishu", "wecom", "dingtalk"].forEach(function (k) {
        sel.appendChild(h("option", { value: k, selected: S.search.platform === k }, PLAT[k].label));
      });
      var inp = h("input", { class: "ims-inp", placeholder: "输入名称搜索（如 张三）" });
      inp.value = S.search.q;
      inp.addEventListener("input", function () { S.search.q = inp.value; syncClear(); });
      var go = h("button", { class: "ims-btn", type: "button" }, "搜索");
      // 搜完不需要时一键回到空白：清搜索词、清结果，但不动平台和手动加入表单。
      var clear = h("button", {
        class: "ims-btn ghost mini", type: "button", title: "清空搜索词和结果"
      }, "清空");
      var result = h("div", {});
      // 搜索是异步的：清空/换平台/重新搜都要让旧响应作废，否则清空后结果会再冒出来。
      // 序号放在 S.search 里，面板重绘后也仍然有效。

      function syncClear() {
        var any = !!(inp.value.trim() || S.search.q || S.search.items || S.search.err);
        clear.style.display = any ? "" : "none";
      }

      function clearSearch() {
        S.search.seq++;
        inp.value = "";
        S.search.q = ""; S.search.items = null; S.search.err = "";
        renderRows();
        inp.focus();
      }

      function renderRows() {
        syncClear();
        result.textContent = "";
        if (S.search.err) {
          result.appendChild(h("div", { class: "ims-hint ims-err", text: S.search.err }));
        }
        var items = S.search.items;
        if (!items) return;
        if (!items.length) {
          result.appendChild(h("div", { class: "ims-hint",
            text: S.search.platform === "wecom"
              ? "没搜到。企业微信只能按名字搜通讯录里的联系人。"
              : S.search.platform === "dingtalk"
                ? "没搜到。钉钉只搜得到本组织通讯录里的同事和你是成员的群。"
                : "没搜到。飞书只搜得到你可见的人、你是成员的群。" }));
          return;
        }
        items.forEach(function (x) {
          var chatId = x.chat_id || x.id;
          // 旧版本按 open_id 加入过的会话也认出来，避免同一个人再添一份。
          var known = chatOf(S.search.platform, chatId) || chatOf(S.search.platform, x.id);
          var matchId = (known && known.chat_id) || chatId;
          var watching = !!(known && known.watching && !known.blocked);
          var blocked = !!(known && known.blocked);
          var kind = x.kind === "group" ? "group" : "p2p";
          result.appendChild(h("div", { class: "ims-rowline ims-found" },
            h("div", { class: "ims-avatar", style: "--pc:" + ((PLAT[S.search.platform] || {}).color || "var(--fg3)"),
                       text: (x.name || "?")[0] }),
            h("span", { class: "ims-name", text: x.name }),
            h("span", { class: "ims-tag", style: "color:" + (kind === "group" ? "var(--fg3)" : "var(--accent)"),
                        text: kind === "group" ? "群" : "私聊" }),
            x.department ? h("span", { class: "ims-hint", text: x.department }) : null,
            h("span", { class: "ims-grow" }),
            blocked
              ? h("button", {
                  class: "ims-btn mini", type: "button",
                  onclick: function () {
                    setChatBlocked(S.search.platform, matchId, false, { name: x.name, kind: kind })
                      .then(function () { loadChats(); });
                  }
                }, "取消屏蔽")
              : watching
                ? h("span", { class: "ims-tag", style: "color:var(--ok)", text: "值守中" })
                : h("button", {
                    class: "ims-btn mini primary", type: "button",
                    onclick: function () {
                      joinWatch(S.search.platform, matchId, x.name, kind, function () {
                        loadChats().then(paintBody);
                      });
                    }
                  }, "加入值守"),
            known ? h("button", {
              class: "ims-btn mini", type: "button",
              onclick: function () { openThread(S.search.platform, matchId, ""); }
            }, "打开") : null));
        });
      }

      function doSearch() {
        if (go.disabled) return;
        var q = inp.value.trim();
        S.search.q = q;
        if (!q) { clearSearch(); return; }
        var platform = S.search.platform;
        var seq = ++S.search.seq;
        go.disabled = true; go.textContent = "…";
        Promise.all([
          api("/api/search", { body: { platform: platform, q: q } })
            .catch(function (e) { return { ok: false, items: [], error: String(e) }; }),
          api("/api/search/chats", { body: { platform: platform, q: q } })
            .catch(function (e) { return { ok: false, items: [], error: String(e) }; })
        ]).then(function (rs) {
          go.disabled = false; go.textContent = "搜索";
          if (S.dead || S.search.platform !== platform || seq !== S.search.seq) return;
          var people = (rs[0].items || []).map(function (u) {
            return { id: u.id, chat_id: u.chat_id || u.id, name: u.name,
                     department: u.department || "", kind: "p2p" };
          });
          var groups = (rs[1].items || []).map(function (c) {
            return { id: c.chat_id, chat_id: c.chat_id, name: c.name,
                     department: "", kind: c.kind === "p2p" ? "p2p" : "group" };
          });
          // 名字不可读的结果直接隐藏：界面上不出现 ou_ / oc_ 这类 imid。
          var merged = [], seen = {}, hidden = 0;
          people.concat(groups).forEach(function (x) {
            if (!x.name || !x.chat_id) { hidden++; return; }
            var key = platform + ":" + x.chat_id;
            if (seen[key]) return;
            seen[key] = 1;
            merged.push(x);
          });
          var ql = q.toLowerCase();
          merged.sort(function (a, b) {
            var an = String(a.name).toLowerCase(), bn = String(b.name).toLowerCase();
            var ar = an === ql ? 0 : (an.indexOf(ql) === 0 ? 1 : 2);
            var br = bn === ql ? 0 : (bn.indexOf(ql) === 0 ? 1 : 2);
            return ar - br || an.localeCompare(bn, "zh-CN");
          });
          S.search.items = merged;
          var errs = [];
          if (!rs[0].ok && rs[0].error) errs.push("搜人：" + rs[0].error);
          // 企微没有群搜索，这个错误不算失败，不弹给用户。
          if (!rs[1].ok && rs[1].error && !/不支持/.test(rs[1].error)) errs.push("搜群：" + rs[1].error);
          S.search.err = merged.length ? "" : errs.join(" · ");
          renderRows();
          if (hidden && merged.length) say("已隐藏 " + hidden + " 条没有可读名称的结果");
        });
      }
      go.addEventListener("click", doSearch);
      clear.addEventListener("click", clearSearch);
      inp.addEventListener("input", syncClear);
      inp.addEventListener("keydown", function (e) {
        if (e.key === "Enter") { e.preventDefault(); doSearch(); }
        else if (e.key === "Escape" && clear.style.display !== "none") {
          // Esc 只清搜索，不冒泡到全局（全局 Esc 是退回会话列表）。
          e.preventDefault(); e.stopPropagation(); clearSearch();
        }
      });
      sel.addEventListener("change", function () {
        S.search.seq++;
        S.search.platform = sel.value;
        S.search.items = null; S.search.err = "";
        wcForm.style.display = sel.value === "wecom" ? "" : "none";
        renderRows();
      });

      // 企微没有群枚举/群搜索：知道会话 ID 时用这个小表单手动加入。
      var wcName = h("input", { class: "ims-inp", placeholder: "显示名（只在本面板使用）" });
      var wcId = h("input", { class: "ims-inp", placeholder: "会话 ID / 对方 userid" });
      var wcKind = h("select", { class: "ims-select" },
        h("option", { value: "group" }, "群"),
        h("option", { value: "p2p" }, "私聊"));
      wcName.value = S.search.wc.name || "";
      wcId.value = S.search.wc.id || "";
      wcKind.value = S.search.wc.kind || "group";
      wcName.addEventListener("input", function () { S.search.wc.name = wcName.value; });
      wcId.addEventListener("input", function () { S.search.wc.id = wcId.value; });
      wcKind.addEventListener("change", function () { S.search.wc.kind = wcKind.value; });
      var wcAdd = h("button", { class: "ims-btn mini primary", type: "button" }, "加入值守");
      var wcForm = h("div", { style: S.search.platform === "wecom" ? "" : "display:none" },
        h("div", { class: "ims-rowline" },
          h("span", { class: "ims-hint", text: "手动加入企微会话" }), wcName, wcId, wcKind, wcAdd),
        h("div", { class: "ims-hint",
          text: "企微没有群搜索/群枚举，群聊只能在这里填会话 ID 加入；显示名只用于本面板，不写回平台。" }));
      wcAdd.addEventListener("click", function () {
        var name = wcName.value.trim();
        var chatId = wcId.value.trim();
        if (!name || !chatId) return say("先填显示名和会话 ID");
        wcAdd.disabled = true;
        joinWatch("wecom", chatId, name, wcKind.value, function () {
          S.search.wc = { name: "", id: "", kind: wcKind.value };
          wcName.value = ""; wcId.value = "";
          loadChats().then(paintBody);
        }).then(function (r) {
          wcAdd.disabled = false;
          if (!r || r.ok === false) return;
        }).catch(function (e) {
          wcAdd.disabled = false;
          say("加入失败：" + e);
        });
      });

      var card = h("div", { class: "ims-card" },
        h("div", { class: "ims-card-h" },
          h("span", { class: "ims-ico", html: icon("search", 15) }), "搜人 / 搜群"),
        h("div", { class: "ims-rowline" }, sel, inp, go, clear),
        h("div", { class: "ims-rowline" },
          h("span", { class: "ims-hint", text: "加入值守时绑定工作区" }),
          wsOptions(joinWorkspace(), function (v) {
            S.addWs = v; S.addWsPicked = true; rememberWs(v);
            if (!v) { clearWsMemory(); saveJoinWorkspace(""); }  // 显式「跟随 DSH 默认」要清干净
          }, true)),
        result,
        wcForm,
        h("div", { class: "ims-hint", text: "搜到后「加入值守」即可在值守列表里看到它；结果只显示名称，不显示平台 id。" }));
      renderRows();
      return card;
    }

    // ---- 服务对象 -------------------------------------------------------
    /** 极简 Markdown：标题/列表/引用/段落 + 粗体、行内代码；全部先转义，不接第三方库。 */
    function escHtml(s) {
      return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
        .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }
    function inlineMd(s) {
      return escHtml(s)
        .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
        .replace(/`([^`]+)`/g, "<code>$1</code>");
    }
    function mdLite(text) {
      var out = [];
      String(text || "").split(/\r?\n/).forEach(function (line) {
        var t = line.trim();
        if (!t) return;
        var m = /^(#{1,4})\s+(.*)$/.exec(t);
        if (m) {
          var lv = Math.min(6, m[1].length + 2);
          out.push("<h" + lv + ">" + inlineMd(m[2]) + "</h" + lv + ">");
        } else if (/^[-*]\s+/.test(t)) {
          out.push("<div class=\"ims-md-li\">• " + inlineMd(t.replace(/^[-*]\s+/, "")) + "</div>");
        } else if (/^>\s?/.test(t)) {
          out.push("<div class=\"ims-md-quote\">" + inlineMd(t.replace(/^>\s?/, "")) + "</div>");
        } else {
          out.push("<p>" + inlineMd(t) + "</p>");
        }
      });
      return out.join("");
    }

    /* 档案文件头行是模板元信息（平台 · chat_id / 人物 ID），只在文件里给 agent 看；
       面板正文不展示内部 ID，需要排障时看 title 里的完整路径。 */
    function profileForDisplay(text) {
      return String(text || "").split(/\r?\n/).filter(function (line) {
        return !/^>\s*(飞书|企业微信|钉钉)\s*·/.test(line.trim());
      }).join("\n");
    }

    // ---- 记忆文件：「群聊」=会话工作本，「人物」=人物档案（单聊只这一份）----
    var PERSON_LIMIT = 12 * 1024;
    // 日报是整份文本；和 GET 的截断阈值保持一致，超了只能去终端处理。
    var DIGEST_LIMIT = 256 * 1024;

    function byteLen(text) {
      try { return new TextEncoder().encode(String(text || "")).length; }
      catch (e) { return unescape(encodeURIComponent(String(text || ""))).length; }
    }
    function kbText(n) { return (Math.round((Number(n) || 0) / 102.4) / 10) + " KB"; }
    function personKey(p) { return String(p.platform || "") + ":" + String(p.person_id || ""); }
    function personName(p) { return String((p && p.name) || "").trim() || "未命名人物"; }

    /** chat_ids 的真实形状是 [{platform, chat_id, name}]；字符串数组也容错（旧夹具/手写）。 */
    function personChats(p) {
      var out = [];
      ((p && p.chat_ids) || []).forEach(function (x) {
        if (!x) return;
        if (typeof x === "string") {
          var i = x.indexOf(":");
          if (i > 0 && PLAT[x.slice(0, i)]) {
            out.push({ platform: x.slice(0, i), chat_id: x.slice(i + 1), name: "" });
          } else out.push({ platform: p.platform, chat_id: x, name: "" });
          return;
        }
        var cid = x.chat_id || x.chatId || "";
        if (cid) out.push({ platform: x.platform || p.platform, chat_id: cid, name: x.name || "" });
      });
      return out;
    }

    /** 会话显示名：只认面板已经拿到名字的会话，绝不把 chat_id 摆到界面上。 */
    function chatNameOf(platform, chatId) {
      var hit = (S.chats || []).filter(function (c) {
        return c.platform === platform && c.chat_id === chatId;
      })[0] || (S.targets || []).filter(function (t) {
        return t.platform === platform && t.chat_id === chatId;
      })[0];
      return (hit && (hit.name || hit.chat_name)) || "";
    }
    function findPerson(platform, personId) {
      return (S.persons || []).filter(function (p) {
        return p.platform === platform && p.person_id === personId;
      })[0] || null;
    }
    function targetOfChat(platform, chatId) {
      return (S.targets || []).filter(function (t) {
        return t.platform === platform && t.chat_id === chatId;
      })[0] || null;
    }
    /** 群聊段只列需要独立工作本的会话：单聊归「人物」一份档案，不重复出现。 */
    function bookRows() {
      return (S.targets || []).filter(function (t) {
        return !(t.kind === "p2p" && t.person);
      });
    }

    // ---- 服务对象列表：搜索与筛选（纯前端派生，不改接口 / state）----
    /** 搜索词按空白拆词，全部命中才算命中；ASCII 大小写不敏感，中文按子串。 */
    function queryTokens(q) {
      return String(q || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
    }
    function nameHit(name, tokens) {
      if (!tokens.length) return true;
      var s = String(name || "").toLowerCase();
      return tokens.every(function (t) { return s.indexOf(t) >= 0; });
    }
    /** 只列该段真实出现过的平台；按固定平台顺序排，未知平台排最后。 */
    function platformList(rows) {
      var seen = {};
      (rows || []).forEach(function (r) {
        var p = String((r && r.platform) || "");
        if (p) seen[p] = 1;
      });
      var out = [];
      Object.keys(PLAT).forEach(function (p) { if (seen[p]) out.push(p); });
      Object.keys(seen).forEach(function (p) { if (out.indexOf(p) < 0) out.push(p); });
      return out;
    }
    /** 「· 34 个会话」/「· 命中 5 / 34 个会话」；整段为空时不显示数字。 */
    function listCountText(shown, total, unit) {
      if (!total) return "";
      return shown === total ? " · " + total + " " + unit
        : " · 命中 " + shown + " / " + total + " " + unit;
    }
    function targetStateHit(kind, t) {
      if (kind === "watching") return !!(t.chat && t.chat.watching && !t.chat.blocked);
      if (kind === "empty") return !String(t.profile_excerpt || "").trim();
      return true;
    }
    /** 这份档案是否出现在一个私聊里：chat_ids 混着群与单聊，以 /api/chats 的 kind 为准。 */
    function personHasDm(p) {
      return personChats(p).some(function (c) {
        var chat = chatOf(c.platform, c.chat_id);
        return !!chat && chat.kind === "p2p";
      });
    }
    function personStateHit(kind, p) {
      if (kind === "empty") return !String(p.profile_excerpt || "").trim();
      if (kind === "dm") return personHasDm(p);
      return true;
    }

    /**
     * 两段共用的搜索 + 筛选条。sync() 只更新 chips 与行容器，不整页重绘：
     * 输入过程中焦点和光标都不跳。条件只在内存里，刷新面板即回到「全部」。
     */
    function filterBar(o) {
      var f = o.store;
      var input = h("input", { class: "ims-inp", type: "text",
        placeholder: o.placeholder, "aria-label": o.placeholder });
      input.value = f.q || "";
      var clearBtn = h("button", {
        class: "ims-btn mini ghost", type: "button", title: "只清空搜索词",
        onclick: function () { input.value = ""; f.q = ""; sync(); input.focus(); }
      }, "清空");

      var chipBox = h("div", { class: "ims-filters" });
      var chips = [];
      (o.specs || []).forEach(function (spec) {
        var num = h("span", { class: "ims-fcount" });
        var btn = h("button", { class: "ims-fbtn", type: "button", title: spec[2] || spec[1] },
          spec[1], num);
        btn.addEventListener("click", function () {
          if (f.kind === spec[0]) return;
          f.kind = spec[0];
          sync();
        });
        chips.push({ kind: spec[0], label: spec[1], el: btn, num: num });
        chipBox.appendChild(btn);
      });

      var platforms = o.platforms || [];
      var sel = null;
      if (platforms.length > 1) {
        sel = h("select", { class: "ims-select ims-fsel", "aria-label": "按平台筛选" },
          h("option", { value: "" }, "全部平台"));
        platforms.forEach(function (p) {
          sel.appendChild(h("option", { value: p }, (PLAT[p] || { label: p }).label));
        });
        sel.value = f.platform || "";
        sel.addEventListener("change", function () { f.platform = sel.value; sync(); });
        chipBox.appendChild(sel);
      }

      /** facet 计数：搜索与平台都算，各 chip 再套自己的状态条件（「全部」= 当前搜索/platform 命中数）。 */
      function facetCount(kind) {
        var tokens = queryTokens(f.q);
        return (o.rows || []).filter(function (row) {
          if (f.platform && row.platform !== f.platform) return false;
          if (!nameHit(o.nameOf(row), tokens)) return false;
          return o.stateHit(kind, row);
        }).length;
      }

      function sync() {
        clearBtn.style.display = String(f.q || "").trim() ? "" : "none";
        chips.forEach(function (c) {
          var n = facetCount(c.kind);
          c.num.textContent = String(n);
          c.el.className = "ims-fbtn" + (f.kind === c.kind ? " on" : "") + (n ? "" : " zero");
          c.el.setAttribute("aria-pressed", f.kind === c.kind ? "true" : "false");
        });
        if (sel) sel.value = f.platform || "";
        o.onApply();
      }

      input.addEventListener("input", function () { f.q = input.value; sync(); });
      input.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && (f.q || input.value)) {
          // Esc 只清搜索词，别冒泡到全局（全局 Esc 是退出详情 / 取消编辑）。
          e.preventDefault(); e.stopPropagation();
          input.value = ""; f.q = ""; sync();
        }
      });

      var box = h("div", { class: "ims-filterbox" },
        h("div", { class: "ims-rowline" }, input, clearBtn), chipBox);
      box.sync = sync;
      return box;
    }

    /** 有列表但没命中：说清是筛出来的空，并给一键复位（搜索词 / 状态 / 平台一起清）。 */
    function filterEmpty(text, onReset) {
      return h("div", { class: "ims-empty" },
        h("span", { class: "ims-ico", html: icon("search", 18) }),
        h("div", { text: text }),
        h("button", { class: "ims-btn mini", type: "button", onclick: onReset }, "清空搜索与筛选"));
    }

    /** 详情「查看 →」与服务对象页分段共用：切到对应分段并重取数据。 */
    function goTargets(segment) {
      S.detail = null;
      S.tab = "targets";
      S.personSegment = segment;
      paint();
      loadTargets();
      loadPersons();
    }

    function targetsView() {
      var scroll = h("div", { class: "ims-scroll" });
      scroll.appendChild(segmentBar());
      if (S.personSegment === "persons") personsSection(scroll);
      else targetsSection(scroll);
      return scroll;
    }

    /** 「群聊 / 人物」分段；数量只在成功拿到过列表后显示，空态不闪。 */
    function segmentBar() {
      var bar = h("div", { class: "ims-seg" });
      [["targets", "群聊", bookRows().length, S.targetsLoaded],
       ["persons", "人物", (S.persons || []).length, S.personsLoaded]].forEach(function (d) {
        var btn = h("button", {
          class: "ims-seg-btn" + (S.personSegment === d[0] ? " on" : ""), type: "button",
          title: d[0] === "targets" ? "按群聊看：会话工作本" : "按人看：人物档案（单聊与群共用）",
          onclick: function () {
            if (S.personSegment === d[0]) return;
            S.personSegment = d[0];
            paintBody();
            if (d[0] === "persons") loadPersons(); else loadTargets();
          }
        }, d[1]);
        if (d[3]) btn.appendChild(h("span", { class: "ims-fcount", text: String(d[2]) }));
        bar.appendChild(btn);
      });
      bar.appendChild(h("span", { class: "ims-grow" }));
      bar.appendChild(h("span", { class: "ims-hint", text: "单聊只有一份人物档案；群才有会话工作本" }));
      return bar;
    }

    function targetsSection(scroll) {
      var all = bookRows();
      var f = S.targetFilter;
      var countEl = h("span");
      var rowsWrap = h("div");

      function hit(t) {
        if (f.platform && t.platform !== f.platform) return false;
        if (!targetStateHit(f.kind, t)) return false;
        return nameHit(t.name, queryTokens(f.q));
      }
      function resetAll() {
        f.q = ""; f.kind = "all"; f.platform = "";
        paintBody(true);
      }
      function paintRows(rows) {
        rowsWrap.textContent = "";
        if (!all.length) {
          if (S.targetsLoaded) rowsWrap.appendChild(h("div", { class: "ims-empty",
            text: "没有群需要单独维护工作本；单聊对象在「人物」里。" }));
          return;
        }
        if (!rows.length) {
          rowsWrap.appendChild(filterEmpty("没有匹配的会话工作本。", resetAll));
          return;
        }
        rows.forEach(function (t) { rowsWrap.appendChild(targetCard(t)); });
      }
      function apply() {
        var rows = all.filter(hit);
        countEl.textContent = listCountText(rows.length, all.length, "个会话");
        paintRows(rows);
      }

      var bar = all.length ? filterBar({
        store: f, rows: all,
        specs: [
          ["all", "全部", "不加状态筛选"],
          ["watching", "值守中", "只看还在值守、且没有被屏蔽的会话"],
          ["empty", "未写工作本", "只看工作本还没有内容的会话"]
        ],
        platforms: platformList(all), placeholder: "搜索群聊名称",
        nameOf: function (t) { return t.name; },
        stateHit: targetStateHit, onApply: apply
      }) : null;

      scroll.appendChild(h("div", { class: "ims-card" },
        h("div", { class: "ims-card-h" },
          h("span", { class: "ims-ico", html: icon("user", 15) }),
          "会话工作本", countEl),
        h("div", { class: "ims-hint", text: "群聊 = 一个群一份会话工作本，写群规、回复口径、成员角色；单聊没有工作本，对一个人的档案与私聊记忆都在「人物」里那一份。" }),
        bar));
      scroll.appendChild(rowsWrap);
      if (bar) bar.sync(); else apply();
    }

    function targetCard(t) {
      var p = PLAT[t.platform] || { label: t.platform, color: "var(--fg3)" };
      var chat = t.chat || {};
      var key = t.platform + ":" + t.name;
      var editing = S.targetEdit === key;
      var draft = S.targetDrafts[key];
      if (draft === undefined) draft = t.profile || "";
      var body;
      var editBtn;

      if (editing) {
        var ta = h("textarea", { class: "ims-ta",
          placeholder: "写下这个会话的要求：群规、回复口径、成员角色、禁发事项；个人评价写人物档案" });
        ta.value = draft;
        ta.style.minHeight = "240px";
        ta.addEventListener("input", function () { S.targetDrafts[key] = ta.value; });
        body = h("div", null,
          ta,
          h("div", { class: "ims-rowline" },
            h("button", {
              class: "ims-btn primary", type: "button",
              onclick: function () {
                // chat_id 优先（重名会话不会串），name 兼容旧后端。
                api("/api/targets/profile", {
                  body: { platform: t.platform, chat_id: t.chat_id, name: t.name, text: ta.value }
                }).then(function (r) {
                  if (!r || r.ok === false) return say("保存失败：" + ((r && r.reason) || "未知原因"));
                  say("会话工作本已保存");
                  S.targetEdit = ""; delete S.targetDrafts[key];
                  loadTargets();
                });
              }
            }, "保存工作本"),
            h("button", {
              class: "ims-btn", type: "button",
              onclick: function () {
                S.targetEdit = ""; delete S.targetDrafts[key]; paintBody();
              }
            }, "取消"),
            h("span", { class: "ims-grow" }),
            h("span", { class: "ims-hint", text: "只写本会话的要求，不抄聊天原文" })));
        editBtn = null;
      } else {
        body = (t.profile || "").trim()
          ? h("div", { class: "ims-profile", html: mdLite(profileForDisplay(t.profile)) })
          : h("div", { class: "ims-hint", text: "会话工作本还是空的。点「编辑工作本」写下本会话的要求与上下文。" });
        editBtn = h("button", {
          class: "ims-btn mini", type: "button",
          onclick: function () {
            S.targetEdit = key; S.targetDrafts[key] = t.profile || ""; paintBody();
          }
        }, "编辑工作本");
      }

      return h("div", { class: "ims-card",
        title: t.chat_id ? "群聊 ID（排障用）：" + t.chat_id : "" },
        h("div", { class: "ims-card-h" },
          h("div", { class: "ims-avatar", style: "--pc:" + p.color, text: (t.name || "?")[0] }),
          h("span", { class: "ims-name", text: t.name }),
          h("span", { class: "ims-tag", style: "color:" + p.color, text: p.label }),
          t.kind === "group" ? h("span", { class: "ims-tag", style: "color:var(--fg3)", text: "群" }) : null,
          chat.duty && chat.duty.state === "closing"
            ? h("span", { class: "ims-tag", style: "color:var(--warn)", text: "任务已完成" })
            : (chat.duty && chat.duty.state === "retired"
                ? h("span", { class: "ims-tag", style: "color:var(--fg3)", text: "已自动退役" })
                : (chat.watching ? h("span", { class: "ims-tag", style: "color:var(--ok)", text: "值守中" }) : null)),
          h("span", { class: "ims-grow" }),
          editBtn),
        h("div", { class: "ims-rowline" },
          h("span", { class: "ims-wschip", title: t.profile_path || "" },
            h("span", { class: "ims-ico", html: icon("note", 12) }),
            h("span", { class: "ims-wschip-txt", text: t.profile_path ? "工作本文件" : "工作本未生成" })),
          h("span", { class: "ims-hint",
            text: t.profile_updated_at ? "更新于 " + fmtTime(t.profile_updated_at) : "" })),
        body);
    }

    function personsSection(scroll) {
      var all = S.persons || [];
      var f = S.personFilter;
      var searchOpen = !!S.personSearch.open;
      var countEl = h("span");
      var rowsWrap = h("div");

      function hit(p) {
        if (f.platform && p.platform !== f.platform) return false;
        if (!personStateHit(f.kind, p)) return false;
        return nameHit(personName(p), queryTokens(f.q));
      }
      function resetAll() {
        f.q = ""; f.kind = "all"; f.platform = "";
        paintBody(true);
      }
      function paintRows(rows) {
        rowsWrap.textContent = "";
        if (!all.length) {
          if (S.personsLoaded && !searchOpen) {
            rowsWrap.appendChild(h("div", { class: "ims-empty",
              text: "还没有人物档案。agent 处理消息时会按需建；也可以点上面的「从平台搜人新建」。" }));
          }
          return;
        }
        if (!rows.length) {
          rowsWrap.appendChild(filterEmpty("没有匹配的人物档案。", resetAll));
          return;
        }
        rows.forEach(function (p) { rowsWrap.appendChild(personCard(p)); });
      }
      function apply() {
        var rows = all.filter(hit);
        countEl.textContent = listCountText(rows.length, all.length, "人");
        paintRows(rows);
      }

      var bar = all.length ? filterBar({
        store: f, rows: all,
        specs: [
          ["all", "全部", "不加状态筛选"],
          ["empty", "未写档案", "只看人物档案还没有内容的"],
          ["dm", "有私聊", "只看在至少一个私聊里出现过的人"]
        ],
        platforms: platformList(all), placeholder: "搜索人物名称",
        nameOf: personName, stateHit: personStateHit, onApply: apply
      }) : null;

      scroll.appendChild(h("div", { class: "ims-card" },
        h("div", { class: "ims-card-h" },
          h("span", { class: "ims-ico", html: icon("users", 15) }),
          "人物档案", countEl,
          h("span", { class: "ims-grow" }),
          h("button", {
            class: "ims-btn mini", type: "button", title: "从平台通讯录搜一个人，先建四段模板再写",
            onclick: function () {
              S.personSearch.open = !S.personSearch.open;
              if (!S.personSearch.open) { S.personSearch.items = null; S.personSearch.err = ""; }
              paintBody();
            }
          }, searchOpen ? "收起搜索" : "从平台搜人新建")),
        h("div", { class: "ims-hint", text: "人物档案 = 对一个人的长期评价，群与单聊共用同一份；单聊只有这一份文件，群工作本在「群聊」。只写下次值守还会用到的信息，不保存聊天原文。" }),
        bar,
        searchOpen ? personSearchBox() : null));
      scroll.appendChild(rowsWrap);
      if (bar) bar.sync(); else apply();
    }

    function personCard(p) {
      var plat = PLAT[p.platform] || { label: p.platform, color: "var(--fg3)" };
      var key = personKey(p);
      var editing = S.personEdit === key;
      var draft = S.personDrafts[key];
      var body;
      var editBtn;

      if (editing) {
        var ta = h("textarea", { class: "ims-ta",
          placeholder: "写下这个人的档案：身份与角色、沟通偏好、在意与忌讳、历史结论" });
        ta.value = draft ? draft.text : (p.profile || "");
        ta.style.minHeight = "240px";
        var counter = h("span", { class: "ims-hint" });
        var saveBtn = h("button", { class: "ims-btn primary", type: "button" }, "保存档案");
        function refreshCount() {
          var n = byteLen(ta.value);
          counter.textContent = kbText(n) + " / 12 KB";
          counter.className = "ims-hint" + (n > PERSON_LIMIT ? " ims-err" : "");
          saveBtn.disabled = n > PERSON_LIMIT;
          saveBtn.title = n > PERSON_LIMIT ? "超过 12KB（" + n + " 字节），先精简再保存" : "";
        }
        ta.addEventListener("input", function () {
          if (!S.personDrafts[key]) {
            S.personDrafts[key] = { text: "", mtime: p.profile_updated_at || 0, name: p.name || "" };
          }
          S.personDrafts[key].text = ta.value;
          refreshCount();
        });
        saveBtn.addEventListener("click", function () {
          var n = byteLen(ta.value);
          if (n > PERSON_LIMIT) return say("已超过 12KB（" + n + " 字节），先精简再保存");
          saveBtn.disabled = true;
          api("/api/persons/profile", {
            body: {
              platform: p.platform, person_id: p.person_id, name: p.name || "",
              text: ta.value, base_mtime: draft ? (draft.mtime || 0) : 0
            }
          }).then(function (r) {
            if (!r) { saveBtn.disabled = false; return say("保存失败：本地服务没响应"); }
            if (r.ok === false) {
              if (r.reason === "stale") {
                // agent 刚写过这份档案：不覆盖，退回列表重新加载，让用户看到最新内容。
                S.personEdit = "";
                delete S.personDrafts[key];
                say("人物档案已被 agent 更新，已重新加载，请确认后重试");
                loadPersons();
                return;
              }
              saveBtn.disabled = false;
              return say("保存失败：" + (r.reason || "未知原因"));
            }
            say("人物档案已保存");
            S.personEdit = ""; delete S.personDrafts[key];
            loadPersons();
          }).catch(function (e) {
            saveBtn.disabled = false;
            say("保存失败：" + shortReason(e));
          });
        });
        refreshCount();
        body = h("div", null,
          ta,
          h("div", { class: "ims-rowline" },
            saveBtn,
            h("button", {
              class: "ims-btn", type: "button",
              onclick: function () { S.personEdit = ""; delete S.personDrafts[key]; paintBody(); }
            }, "取消"),
            h("span", { class: "ims-grow" }),
            counter,
            h("span", { class: "ims-hint", text: "只写长期结论，不抄聊天原文" })));
        editBtn = null;
      } else {
        body = (p.profile || "").trim()
          ? h("div", { class: "ims-profile", html: mdLite(profileForDisplay(p.profile)) })
          : h("div", { class: "ims-hint", text: "人物档案还是空的。点「编辑档案」写下这个人是谁、怎么说话、在意什么。" });
        editBtn = h("button", {
          class: "ims-btn mini", type: "button",
          onclick: function () { openPersonEdit(p); }
        }, "编辑档案");
      }

      var meta = h("div", { class: "ims-rowline" },
        h("span", { class: "ims-wschip", title: p.profile_path || "" },
          h("span", { class: "ims-ico", html: icon("note", 12) }),
          h("span", { class: "ims-wschip-txt", text: p.profile_path ? "档案文件" : "档案未生成" })),
        h("span", { class: "ims-hint",
          text: [
            p.profile_updated_at ? "更新于 " + fmtTime(p.profile_updated_at) : "还没更新过",
            (typeof p.bytes === "number" && p.bytes > 0) ? kbText(p.bytes) : ""
          ].filter(Boolean).join(" · ") }));

      // 出处会话：只显示面板里拿得到名字的会话，不把 chat_id 摆到界面上。
      var chats = personChats(p).map(function (c) {
        return chatNameOf(c.platform, c.chat_id) || c.name || "";
      }).filter(function (s, i, a) { return s && a.indexOf(s) === i; }).slice(0, 3);
      if (chats.length) {
        meta.appendChild(h("span", { class: "ims-grow" }));
        chats.forEach(function (name) {
          meta.appendChild(h("span", { class: "ims-habitchip", text: name }));
        });
      }

      return h("div", { class: "ims-card", title: p.person_id ? "人物 ID（排障用）：" + p.person_id : "" },
        h("div", { class: "ims-card-h" },
          h("div", { class: "ims-avatar", style: "--pc:" + plat.color, text: (personName(p) || "?")[0] }),
          h("span", { class: "ims-name", text: personName(p) }),
          h("span", { class: "ims-tag", style: "color:" + plat.color, text: plat.label }),
          h("span", { class: "ims-grow" }),
          editBtn,
          h("button", {
            class: "ims-btn mini danger", type: "button",
            title: "删除这份人物档案；群工作本不动",
            onclick: function () { removePerson(p); }
          }, "删除")),
        meta,
        body);
    }

    function openPersonEdit(p) {
      var key = personKey(p);
      if (!S.personDrafts[key]) {
        S.personDrafts[key] = { text: p.profile || "", mtime: p.profile_updated_at || 0, name: p.name || "" };
      }
      S.personEdit = key;
      paintBody();
    }

    function removePerson(p) {
      var name = personName(p);
      if (typeof window !== "undefined" && window.confirm &&
          !window.confirm("删除「" + name + "」的人物档案？\n" +
            "人物评价与单聊记忆都会一并删除（单聊只有这一份文件）；这个私聊还在值守时，" +
            "下次打开面板会重建空档案。群工作本与本地面板不受影响。")) return;
      api("/api/persons", { method: "DELETE", body: { platform: p.platform, person_id: p.person_id } })
        .then(function (r) {
          if (!r || r.ok === false) return say("删除失败：" + ((r && r.reason) || "未知原因"));
          say(r.deleted ? "已删除人物档案" : "这份人物档案已经不在了");
          var key = personKey(p);
          if (S.personEdit === key) S.personEdit = "";
          delete S.personDrafts[key];
          loadPersons();
        })
        .catch(function (e) { say("删除失败：" + shortReason(e)); });
    }

    /** 从平台通讯录搜人新建：先建四段模板，再进入编辑。 */
    function personSearchBox() {
      var st = S.personSearch;
      var sel = h("select", { class: "ims-select" });
      ["feishu", "wecom", "dingtalk"].forEach(function (k) {
        sel.appendChild(h("option", { value: k, selected: st.platform === k }, PLAT[k].label));
      });
      var inp = h("input", { class: "ims-inp", placeholder: "输入名字搜索（如 张三）" });
      inp.value = st.q;
      var go = h("button", { class: "ims-btn", type: "button" }, "搜索");
      var result = h("div", {});

      function render() {
        result.textContent = "";
        if (st.err) result.appendChild(h("div", { class: "ims-hint ims-err", text: st.err }));
        var items = st.items;
        if (!items) return;
        if (!items.length) {
          result.appendChild(h("div", { class: "ims-hint",
            text: "没搜到。飞书 / 企业微信 / 钉钉都只搜得到你可见的通讯录联系人。" }));
          return;
        }
        items.forEach(function (x) {
          var id = x.id || x.person_id || "";
          if (!id || !x.name) return;
          var known = findPerson(st.platform, id);
          result.appendChild(h("div", { class: "ims-rowline ims-found" },
            h("div", { class: "ims-avatar",
              style: "--pc:" + ((PLAT[st.platform] || {}).color || "var(--fg3)"),
              text: String(x.name)[0] }),
            h("span", { class: "ims-name", text: x.name }),
            x.department ? h("span", { class: "ims-hint", text: x.department }) : null,
            h("span", { class: "ims-grow" }),
            known
              ? h("button", {
                  class: "ims-btn mini", type: "button",
                  onclick: function () { openPersonEdit(known); }
                }, "已建，去编辑")
              : h("button", {
                  class: "ims-btn mini primary", type: "button", title: "先建四段模板，再接着写",
                  onclick: function () {
                    this.disabled = true;
                    createPerson(st.platform, id, x.name, this);
                  }
                }, "新建档案")));
        });
      }

      function doSearch() {
        var q = inp.value.trim();
        st.q = q;
        if (!q) { st.items = null; st.err = ""; render(); return; }
        var platform = st.platform;
        var seq = ++st.seq;
        go.disabled = true; go.textContent = "…";
        api("/api/search", { body: { platform: platform, q: q } })
          .catch(function (e) { return { ok: false, items: [], error: String(e) }; })
          .then(function (r) {
            go.disabled = false; go.textContent = "搜索";
            if (S.dead || seq !== st.seq || st.platform !== platform) return;
            st.items = ((r && r.items) || []).filter(function (x) {
              return x && x.name && (x.id || x.person_id);
            });
            st.err = r && r.ok === false ? String(r.error || "搜索失败").slice(0, 120) : "";
            render();
          });
      }

      go.addEventListener("click", doSearch);
      inp.addEventListener("keydown", function (e) {
        if (e.key === "Enter") { e.preventDefault(); doSearch(); }
        else if (e.key === "Escape") {
          e.preventDefault(); e.stopPropagation();
          S.personSearch.open = false; paintBody();
        }
      });
      sel.addEventListener("change", function () {
        st.seq++; st.platform = sel.value; st.items = null; st.err = ""; render();
      });
      render();
      return h("div", null,
        h("div", { class: "ims-rowline" }, sel, inp, go),
        result,
        h("div", { class: "ims-hint",
          text: "搜到后点「新建档案」：先建一份四段模板，再接着写；已有档案的直接去编辑。" }));
    }

    function createPerson(platform, personId, name, btn) {
      api("/api/persons/profile", {
        body: { platform: platform, person_id: personId, name: name || "", text: "", base_mtime: 0 }
      }).then(function (r) {
        if (!r || r.ok === false) {
          if (btn) btn.disabled = false;
          return say("新建失败：" + ((r && r.reason) || "未知原因"));
        }
        var key = platform + ":" + personId;
        S.personSearch.open = false;
        S.personSearch.q = ""; S.personSearch.items = null; S.personSearch.err = "";
        S.personSearch.seq++;
        S.personEdit = key;
        S.personDrafts[key] = { text: r.profile || "", mtime: r.profile_updated_at || 0, name: name || "" };
        say("已建人物档案模板，接着写就行");
        loadPersons();
      }).catch(function (e) {
        if (btn) btn.disabled = false;
        say("新建失败：" + shortReason(e));
      });
    }

    // ---- 体检 -----------------------------------------------------------
    // ---- 关注 -----------------------------------------------------------
    // 日报由 agent 按 skill 维护；面板把文件原文摊开，不解析、不统计。
    // 用户可以在面板里整份编辑：保存走 POST /api/digest，base_mtime 不一致回 stale。
    function attentionView() {
      if (S.digestEdit) return digestEditor(S.digestDate || todayStr());
      var d = S.digest || {};
      var date = S.digestDate || todayStr();
      var scroll = h("div", { class: "ims-scroll" });
      // 日期选择后 input 仍持有焦点，paintBody 会因「正在输入」跳过重绘；
      // 主动失焦再 load，保证切日期立刻换内容（input 覆盖原生选择器的即时事件）。
      function onDigestDate(e) {
        var v = e.target.value;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v === S.digestDate) return;
        if (e.target.blur) e.target.blur();
        loadDigest(v);
      }
      var picker = h("input", {
        class: "ims-inp", type: "date", value: date, style: "max-width:160px",
        oninput: onDigestDate, onchange: onDigestDate
      });
      function shiftDay(n) {
        var t = new Date(date + "T00:00:00");
        if (isNaN(t.getTime())) return;
        t.setDate(t.getDate() + n);
        var v = t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, "0") + "-" +
          String(t.getDate()).padStart(2, "0");
        loadDigest(v);
      }
      // 还没加载、读失败、文件被截断时不给编辑入口——截断版一保存就会丢掉后半段。
      var canEdit = !d.error && !d.truncated && !S.digestError &&
        !(S.digestLoading === date && !d.exists);
      scroll.appendChild(h("div", { class: "ims-rowline", style: "padding:8px var(--pad) 6px" },
        h("span", { class: "ims-hint", text: "日期" }),
        h("button", { class: "ims-btn mini ghost", type: "button", title: "前一天",
          onclick: function () { shiftDay(-1); } }, "‹"),
        picker,
        h("button", { class: "ims-btn mini ghost", type: "button", title: "后一天",
          onclick: function () { shiftDay(1); } }, "›"),
        h("span", { class: "ims-grow" }),
        canEdit ? h("button", {
          class: "ims-btn mini", type: "button",
          title: d.exists
            ? "直接改这一天的日报；agent 下一轮会以它为基础整理"
            : "写这一天的日报；留空保存不会建文件",
          onclick: startDigestEdit
        }, "编辑") : null,
        date !== todayStr()
          ? h("button", {
              class: "ims-btn mini ghost", type: "button",
              onclick: function () { loadDigest(todayStr()); }
            }, "回到今天")
          : (d.exists ? h("span", { class: "ims-hint", text: "最后更新 " + fmtTime(d.mtime) }) : null)));

      if (d.truncated) {
        scroll.appendChild(h("div", { class: "ims-banner warn" },
          h("span", { class: "ims-ico", html: icon("bell", 13) }),
          h("span", { text: "文件超过 256KB，面板只显示前 256KB；为防截断丢失，这里不能编辑" })));
      }
      var stale = d.exists && d.mtime && (Date.now() / 1000 - d.mtime) > 24 * 3600;
      if (stale) {
        scroll.appendChild(h("div", { class: "ims-banner warn" },
          h("span", { class: "ims-ico", html: icon("bell", 13) }),
          h("span", { text: "最后更新于 " + relAge(d.mtime) + "，可能已经过时" })));
      }

      if (d.error === "bad_date") {
        scroll.appendChild(h("div", { class: "ims-empty", text: "日期格式不对" }));
        return scroll;
      }
      if (!d.exists) {
        // 还没拿到第一份数据时只说「正在读取」，绝不替 agent 断言「今天没有日报」。
        if (S.digestLoading === date) {
          scroll.appendChild(h("div", { class: "ims-empty", text: "正在读取日报…" }));
          return scroll;
        }
        // 读失败由顶部错误条说明，这里不再画成「没有日报」。
        if (S.digestError) return scroll;
        scroll.appendChild(h("div", { class: "ims-empty", text: date === todayStr()
          ? "今天还没有日报。agent 会在下次被唤醒时写；现在没人找你就是没人在等。"
          : "这一天没有日报。" }));
        return scroll;
      }

      var pre = h("pre", {
        style: "white-space:pre-wrap;word-break:break-word;margin:0;padding:4px var(--pad) 16px;" +
               "font:12px/1.7 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--fg)"
      });
      pre.textContent = d.text || "";
      scroll.appendChild(pre);
      return scroll;
    }

    function focusDigestTa() {
      requestAnimationFrame(function () {
        var t = panel.querySelector(".ims-digest-ta");
        if (!t) return;
        t.focus();
        try { t.setSelectionRange(t.value.length, t.value.length); } catch (e) { /* ignore */ }
      });
    }

    function startDigestEdit() {
      var d = S.digest || {};
      if (S.digestEdit || d.error || d.truncated) return;
      S.digestEdit = true;
      S.digestEditBase = Number(d.mtime) || 0;
      S.digestDraft = d.exists ? String(d.text || "") : "";
      S.digestConflict = 0;
      S.digestSaving = false;
      paintBody(true);
      focusDigestTa();
    }

    function cancelDigestEdit() {
      S.digestEdit = false;
      S.digestDraft = "";
      S.digestEditBase = 0;
      S.digestConflict = 0;
      S.digestSaving = false;
      paintBody(true);
    }

    /** 保存被 stale 拒了：保留草稿，取一次磁盘最新 mtime，再点一次保存才算覆盖。 */
    function digestConflictRefresh(date, btn) {
      return digestFetch(date).then(function (latest) {
        if (S.dead) return;
        if (!latest || latest.error) {
          if (btn) btn.disabled = false;
          return say("日报刚被 agent 更新过，但读不到最新版；先取消，刷新后再改");
        }
        S.digest = latest;
        digestRemember(date, latest);
        S.digestConflict = Number(latest.mtime) || 0;
        S.digestSaving = false;
        say("日报刚被 agent 更新过；再点一次保存会覆盖它");
        paintAttention(true);
      }).catch(function (e) {
        if (btn) btn.disabled = false;
        say("读到最新版失败：" + shortReason(e));
      });
    }

    function reloadDigestLatest() {
      var date = S.digestDate || todayStr();
      return digestFetch(date).then(function (latest) {
        if (S.dead) return;
        if (!latest || latest.error) return say("读不到最新版，稍后再试");
        S.digest = latest;
        digestRemember(date, latest);
        S.digestDraft = latest.exists ? String(latest.text || "") : "";
        S.digestEditBase = Number(latest.mtime) || 0;
        S.digestConflict = 0;
        say("已载入最新版");
        paintAttention(true);
        focusDigestTa();
      }).catch(function (e) { say("载入失败：" + shortReason(e)); });
    }

    function saveDigest(ta, btn) {
      if (S.digestSaving) return;
      var n = byteLen(ta.value);
      if (n > DIGEST_LIMIT) return say("已超过 256KB（" + n + " 字节），先精简再保存");
      var date = S.digestDate || todayStr();
      // stale 后用户再点一次保存：用最新 mtime 明确覆盖；第一次保存用加载时的 mtime。
      var base = S.digestConflict ? S.digestConflict : S.digestEditBase;
      S.digestSaving = true;
      btn.disabled = true;
      btn.textContent = "保存中…";
      api("/api/digest", { body: { date: date, text: ta.value, base_mtime: base } })
        .then(function (r) {
          S.digestSaving = false;
          if (!r) {
            btn.disabled = false;
            btn.textContent = "保存";
            return say("保存失败：本地服务没响应");
          }
          if (r.ok === false) {
            if (r.reason === "stale") return digestConflictRefresh(date, btn);
            btn.disabled = false;
            btn.textContent = "保存";
            return say("保存失败：" + (r.reason || "未知原因"));
          }
          var payload = digestPayload(r);
          S.digest = payload;
          digestRemember(date, payload);
          clearConnError("digest");
          S.digestError = "";
          S.digestEdit = false;
          S.digestDraft = "";
          S.digestEditBase = 0;
          S.digestConflict = 0;
          say(r.exists ? "日报已保存" : "已清空这一天的日报");
          paintAttention(true);
        })
        .catch(function (e) {
          S.digestSaving = false;
          btn.disabled = false;
          btn.textContent = "保存";
          say("保存失败：" + shortReason(e));
        });
    }

    /** 编辑态：整份纯文本覆盖，不解析 markdown。 */
    function digestEditor(date) {
      var scroll = h("div", { class: "ims-scroll",
        style: "display:flex;flex-direction:column;min-height:0" });
      var ta = h("textarea", { class: "ims-ta ims-digest-ta",
        placeholder: "写下这一天要记住的事；没有也可以留空保存，等于删掉这一天" });
      ta.value = S.digestDraft;
      ta.style.minHeight = "220px";
      ta.style.maxHeight = "none";
      ta.style.flex = "1";
      ta.style.width = "auto";
      ta.style.margin = "0 var(--pad)";
      ta.style.resize = "none";
      var counter = h("span", { class: "ims-hint" });
      var saveBtn = h("button", { class: "ims-btn primary", type: "button" },
        S.digestConflict ? "覆盖保存" : "保存");
      function refreshCount() {
        var n = byteLen(ta.value);
        var over = n > DIGEST_LIMIT;
        counter.textContent = kbText(n) + " / 256 KB";
        counter.className = "ims-hint" + (over ? " ims-err" : "");
        saveBtn.disabled = over || S.digestSaving;
        saveBtn.title = over ? "超过 256KB，先精简再保存" : "";
      }
      ta.addEventListener("input", function () {
        S.digestDraft = ta.value;
        refreshCount();
      });
      saveBtn.addEventListener("click", function () { saveDigest(ta, saveBtn); });
      refreshCount();
      scroll.appendChild(h("div", { class: "ims-rowline", style: "padding:8px var(--pad) 6px" },
        h("span", { class: "ims-name", text: "编辑 " + date + " 的日报" }),
        h("span", { class: "ims-grow" }),
        saveBtn,
        h("button", { class: "ims-btn", type: "button",
          onclick: function () { cancelDigestEdit(); } }, "取消")));
      if (S.digestConflict) {
        scroll.appendChild(h("div", { class: "ims-banner warn" },
          h("span", { class: "ims-ico", html: icon("bell", 13) }),
          h("span", { style: "flex:1;min-width:0",
            text: "agent 刚更新过这份日报；你的草稿还在，再点一次保存会覆盖它的版本。" }),
          h("button", { class: "ims-btn mini", type: "button",
            title: "放弃我的改动，载入 agent 的最新版",
            onclick: reloadDigestLatest }, "重新载入最新")));
      }
      scroll.appendChild(ta);
      scroll.appendChild(h("div", { class: "ims-rowline", style: "padding:6px var(--pad) 0" },
        counter,
        h("span", { class: "ims-grow" }),
        h("span", { class: "ims-hint", text: "整份覆盖写；留空保存 = 删掉这一天。" })));
      return scroll;
    }
    function statusView() {
      var st = S.status || {}, scroll = h("div", { class: "ims-scroll" });
      var ins = st.instances || [];
      var busy = ins.filter(function (x) { return x.turn_state === "running"; });
      scroll.appendChild(h("div", { class: "ims-card" },
        h("div", { class: "ims-card-h" },
          h("span", { class: "ims-dot", style: "background:" + (st.running ? "var(--ok)" : "var(--warn)") }),
          st.paused ? "已暂停" : (st.running ? "值守中" : "未在跑"),
          h("span", { class: "ims-grow" }),
          h("button", {
            class: "ims-btn ghost", type: "button", title: "重新取一次状态快照",
            onclick: function () { loadLogs(); loadStatus().then(paint); }
          }, "刷新"),
          h("button", {
            class: "ims-btn", type: "button",
            onclick: function () { api("/api/doctor").then(function (d) { S.doctor = d; paint(); }); }
          }, "跑一次体检")),
        h("div", { class: "ims-kv" }, h("span", { text: "轮询" }),
          h("span", { text: "值守 " + (((st.poll || {}).fast_sec > 0)
            ? ((st.poll || {}).fast_sec + " 秒（" +
               (((st.poll || {}).last_fast || {}).targets || (((st.poll || {}).last_result || {}).targets || 0)) +
               " 个会话）")
            : "关") +
            " · 发现 " + ((st.poll || {}).interval_min || 10) + " 分钟" })),
        h("div", { class: "ims-kv" }, h("span", { text: "慢车道对账" }),
          h("span", { text: (function () {
            var lr = (st.poll || {}).last_result || {};
            var parts = [];
            if (st.last_cycle_at) parts.push("上轮 " + fmtTime(st.last_cycle_at));
            parts.push("核对 " + (lr.verified || 0) + "/" + (lr.targets || 0));
            if (lr.deferred) parts.push("顺延 " + lr.deferred);
            parts.push("耗时 " + (st.last_cycle_ms || 0) + "ms · 已完成 " + (st.cycles || 0) + " 轮");
            return parts.join(" · ");
          })() })),
        h("div", { class: "ims-kv" }, h("span", { text: "本轮范围" }),
          h("span", { text: "私聊 " + (((st.poll || {}).last_result || {}).targets || 0) +
            " 个候选 · 实拉 " + (((st.poll || {}).last_result || {}).chats || 0) +
            " 个 · 群勾了定时 " + (((st.poll || {}).timer_group) || 0) + " 个" })),
        h("div", { class: "ims-kv" }, h("span", { text: "待回 / 未读" }), h("span", { text: ((st.counts && st.counts.todo) || 0) + " / " + ((st.counts && st.counts.unread) || 0) })),
        h("div", { class: "ims-kv" }, h("span", { text: "分身实例" }), h("span", { text: ins.length ? ins.map(chatLabel).join("、") : "无" })),
        h("div", { class: "ims-kv" }, h("span", { text: "agent 处理中" }), h("span", { text: busy.length ? busy.map(chatLabel).join("、") : "无" })),
        h("div", { class: "ims-kv" }, h("span", { text: "值守会话" }), h("span", {
          text: (st.dsh && st.dsh.configured)
            ? "DSH 运行时可用 · 模型/凭据跟随 DSH 配置"
            : "DSH 运行时未就绪（看 dshconf 的 profile 与二进制）"
        }))));

      (st.platforms || []).forEach(function (p) {
        var meta = PLAT[p.platform] || {};
        var enabled = p.enabled !== false;
        scroll.appendChild(h("div", { class: "ims-card" },
          h("div", { class: "ims-card-h" },
            h("span", { class: "ims-dot", style: "background:" +
              (!enabled ? "var(--fg3)" : (p.logged_in ? "var(--ok)" : "var(--danger)")) }),
            meta.label || p.platform,
            h("span", { class: "ims-grow" }),
            enabled
              ? h("span", { class: "ims-hint", text: p.logged_in ? "授权正常" : "需要重新授权" })
              : null,
            enabled
              ? h("button", {
                  class: "ims-btn mini ghost", type: "button",
                  title: "停用后不再轮询 / 唤醒；值守配置与本地消息保留",
                  onclick: function () {
                    var label = meta.label || p.platform;
                    var msg = p.watched > 0
                      ? "停用" + label + "后，" + p.watched + " 个值守会话不再轮询、不再唤醒；" +
                        "配置与本地消息保留，随时可以再启用。继续？"
                      : "停用" + label + "？停用后不再轮询、不唤醒。";
                    if (typeof window !== "undefined" && window.confirm && !window.confirm(msg)) return;
                    api("/api/platforms", { body: { platform: p.platform, enabled: false } })
                      .then(function () { say("已停用" + label + "，值守配置保留"); return loadStatus(); })
                      .then(paint);
                  }
                }, "停用")
              : h("button", {
                  class: "ims-btn mini", type: "button",
                  title: "启用后才会拉取；不启用不占轮询",
                  onclick: function () {
                    api("/api/platforms", { body: { platform: p.platform, enabled: true } })
                      .then(function () { say("已启用" + (meta.label || p.platform)); return loadStatus(); })
                      .then(paint);
                  }
                }, "启用")),
          enabled ? h("div", { class: "ims-kv" }, h("span", { text: "本人" }),
            h("span", { title: p.self_id ? "本人 ID（排障用）：" + p.self_id : "",
                        text: p.self_name || "-" })) : null,
          enabled ? h("div", { class: "ims-kv" }, h("span", { text: "会话" }), h("span", { text: "发现 " + p.chats + " · 值守 " + p.watched })) : null,
          enabled ? h("div", { class: "ims-kv" }, h("span", { text: "CLI" }), h("span", { text: p.cli || "-" })) : null,
          !enabled ? h("div", { class: "ims-hint", text: "未启用：不轮询、不唤醒；勾上启用后才检查授权。" }) : null,
          enabled && p.last_error ? h("div", { class: "ims-hint ims-err", text: p.last_error }) : null));
      });

      if (S.doctor) {
        var dc = h("div", { class: "ims-card" },
          h("div", { class: "ims-card-h", text: "体检结果 · " + fmtTime(S.doctor.checked_at) }));
        (S.doctor.checks || []).forEach(function (c) {
          dc.appendChild(h("div", { class: "ims-kv" },
            h("span", null,
              h("span", { class: "ims-dot", style: "display:inline-block;margin-right:6px;background:" + (c.level === "ok" ? "var(--ok)" : c.level === "warn" ? "var(--warn)" : "var(--danger)") }),
              (c.label || c.platform) + " · " + c.name),
            h("span", { text: (c.detail || "").slice(0, 90) })));
        });
        scroll.appendChild(dc);
      }

      var events = (S.logs || []);
      scroll.appendChild(h("div", { class: "ims-card" },
        h("div", { class: "ims-card-h", text: "最近事件 " + (events.length || "") }),
        events.length ? events.slice(0, 20).map(function (e) {
          var label = LOG_LABEL[e.event] || e.event || "?";
          return h("div", { class: "ims-kv" },
            h("span", { text: fmtTime(e.ts) + " · " +
              ((PLAT[e.platform] || {}).label || e.platform || "-") + " · " + logChatName(e) }),
            h("span", { title: e.reason || "", text: label + (logDetail(e) ? " · " + logDetail(e) : "") }));
        }) : h("div", { class: "ims-hint", text: "暂无事件；turn 生命周期会写进 ~/.im-standin/logs/turns.jsonl" })));

      var errs = (st.errors || []);
      scroll.appendChild(h("div", { class: "ims-card" },
        h("div", { class: "ims-card-h", text: "最近错误 " + (errs.length || "") }),
        errs.length ? errs.map(function (e) {
          return h("div", { class: "ims-kv" },
            h("span", { text: fmtTime(e.ts) + " · " + (e.platform || "-") }),
            h("span", { class: "ims-err", text: (e.msg || "").slice(0, 90) }));
        }) : h("div", { class: "ims-hint", text: "没有错误" })));
      return scroll;
    }

    function dutyCard() {
      var d = S.duty || {};
      var counts = d.counts || {};
      var items = (d.items || []).filter(function (x) {
        var st = x.duty && x.duty.state;
        return st === "queued" || st === "triaging" || st === "failed" ||
          (st === "trial" && x.duty && x.duty.review_at);
      }).slice(0, 6);
      var desk = d.desk || {};
      var card = h("div", { class: "ims-card" },
        h("div", { class: "ims-card-h" },
          h("span", { class: "ims-ico", html: icon("spark", 15) }),
          "值守候选" + (counts.queued ? " · " + counts.queued + " 排队" : "") +
            (counts.closing ? " · 待收尾 " + counts.closing : "") +
            (counts.retired ? " · 已退役 " + counts.retired : ""),
          h("span", { class: "ims-grow" }),
          h("span", { class: "ims-tag", style: "color:" + (d.enabled ? "var(--ok)" : "var(--fg3)"),
            text: d.enabled ? "自动分诊开" : "自动分诊关" })),
        h("div", { class: "ims-hint", text: "新群判一次；之后只在新的个人 @ 时再判。飞书 / 钉钉直接拉 @我，" +
          "企微没有 mentions，无法做个人 @ 清查。群成员超过 10 人或人数未知，自动只能不盯；手动可开。" +
          "连续多日没有新命中会自动退役（天数在设置里调）；保活轮判断任务完成后先进 2 天观察，" +
          "有新活自动取消；退役群的新个人 @ 仍会重新分诊，私聊需手动重新加入。" }),
        h("div", { class: "ims-kv" },
          h("span", { text: "值守台" }),
          h("span", { text: (desk.session_turns || 0) + " 次判断（每次新建会话） · " +
            (desk.last_sweep_at ? "上次清查 " + new Date(desk.last_sweep_at * 1000).toLocaleString() : "尚未清查") })));
      if (!items.length) {
        card.appendChild(h("div", { class: "ims-empty", text: "没有待判断的新群。" }));
      }
      items.forEach(function (x) {
        var duty = x.duty || {};
        var label = { queued: "排队中", triaging: "判断中", failed: "判断失败", trial: "试用复核" }[duty.state] || duty.state;
        var member = Number(duty.member_count) || 0;
        card.appendChild(h("div", { class: "ims-rowline" },
          h("span", { class: "ims-name", text: x.name || x.chat_id }),
          h("span", { class: "ims-tag", style: "color:var(--fg3)", text: label }),
          h("span", { class: "ims-tag", style: "color:" + (member > 10 || !member ? "var(--warn)" : "var(--fg3)"),
            text: member ? member + " 人" : "人数未知" }),
          h("span", { class: "ims-grow" }),
          h("button", { class: "ims-btn mini", type: "button",
            onclick: function () { openThread(x.platform, x.chat_id); } }, "看消息"),
          h("button", { class: "ims-btn mini", type: "button",
            onclick: function () {
              api("/api/duty/triage", { method: "POST", body: {
                platform: x.platform, chat_id: x.chat_id, force: true,
              } }).then(function (r) {
                say(r && r.ok ? "已重新排队" : ((r && r.reason) || "排队失败"));
                loadDuty(); loadChats(); paint();
              });
            } }, "让分身判断")));
      });
      return card;
    }

    function commandSettingsCard(cfg) {
      var c = (cfg && cfg.command) || {};
      var enabled = c.enabled !== false;
      var kwInp = h("input", {
        class: "ims-inp", type: "text", maxlength: "20",
        placeholder: "启动", style: "max-width:160px",
      });
      kwInp.value = c.start_keyword || "";
      var box = h("input", { type: "checkbox", checked: enabled });
      var replyOn = h("input", { type: "checkbox", checked: c.reply_enabled !== false });
      var replyInp = h("input", {
        class: "ims-inp", type: "text", maxlength: "200",
        placeholder: "启动成功后回一句…",
      });
      replyInp.value = c.reply_text || "";
      var card = h("div", { class: "ims-card" },
        h("div", { class: "ims-card-h" },
          h("span", { class: "ims-ico", html: icon("play", 15) }),
          "IM 启动指令",
          h("span", { class: "ims-grow" }),
          h("span", { class: "ims-tag",
            style: "color:" + (enabled ? "var(--ok)" : "var(--fg3)"),
            text: enabled ? "关键词「" + (c.start_keyword || "") + "」" : "已关闭" })),
        h("div", { class: "ims-rowline" },
          h("span", { class: "ims-hint", text: "启用" }), box,
          h("span", { class: "ims-field" },
            h("span", { class: "ims-hint", text: "启动关键词" }), kwInp),
          h("span", { class: "ims-grow" }),
          h("button", { class: "ims-btn primary", type: "button", onclick: function () {
            var kw = String(kwInp.value || "").trim();
            var replyTxt = String(replyInp.value || "").trim();
            if (box.checked && !kw) {
              say("启用启动指令时关键词不能为空");
              return;
            }
            if (Array.from(replyTxt).length > 200) {
              say("启动回执最多 200 个字符");
              return;
            }
            api("/api/config", { body: { command: {
              enabled: !!box.checked, start_keyword: kw,
              reply_enabled: !!replyOn.checked, reply_text: replyTxt,
            } } }).then(function (out) {
              S.cfg = out;
              say(box.checked ? "已保存：@ 自己 +「" + kw + "」启动值班" : "已关闭 IM 启动指令");
              paint();
            }).catch(function (e) { say("保存失败：" + shortReason(e)); });
          } }, "保存指令")),
        h("div", { class: "ims-rowline" },
          h("span", { class: "ims-hint", text: "启动后回一条" }), replyOn,
          h("span", { class: "ims-field", style: "flex:1;min-width:200px" },
            h("span", { class: "ims-hint", text: "回执文案" }), replyInp),
          h("span", { class: "ims-grow" }),
          h("span", { class: "ims-hint", text: "留空 = 不发" })),
        h("div", { class: "ims-hint", text: "在飞书私聊 / 群里 @ 自己并带上关键词，就在当前会话" +
          "加入值守并开一场会话；飞书 / 钉钉每分钟用一条跨会话搜索发现未值守会话里的启动指令，企微只认已值守会话里到达的指令。" }),
        h("div", { class: "ims-hint", text: "回执只在真正拉起新值班时发一条（群聊 / 私聊都发），" +
          "已有值班、会话被屏蔽或启动失败都不发；发送失败只记在面板，不影响值班。" }),
        h("div", { class: "ims-hint", text: "同一会话同一时间只允许一个值班：已有值班时只记冲突，" +
          "不会再开第二个；命中关键词的这条消息由开关消费，不再作为本人指令交给 agent。" }),
        scanHint(),
        streamHint());
      function streamHint() {
        var streams = (S.status && S.status.poll && S.status.poll.streams) || {};
        var labels = { feishu: "飞书", dingtalk: "钉钉", wecom: "企微" };
        var enabled = Object.keys(streams).filter(function (p) {
          return streams[p] && streams[p].supported;
        });
        if (!enabled.length) {
          return h("div", { class: "ims-hint", text: "账号消息流：该平台不支持，保持逐会话读。" });
        }
        var win = Math.round(((S.status.poll && S.status.poll.trigger_window_sec) || 1800) / 60);
        var lines = enabled.map(function (p) {
          var st = streams[p];
          if (!st.at) return h("div", { class: "ims-hint",
            text: "账号消息流（" + (labels[p] || p) + "）：还没跑过（宿主启动后第一轮开始）。" });
          var line = st.ok === false
            ? "账号消息流（" + (labels[p] || p) + "）失败，已降级为逐会话读：" + (st.error || "")
            : "账号消息流（" + (labels[p] || p) + "）：读 " + (st.scanned || 0) + " 条 · 命中 " +
              (st.matched || 0) + " 条 · 只处理最近 " + win + " 分钟" +
              (st.truncated_at ? " · 曾截断（@ 已单独兜底）" : "") +
              (st.missed ? " · 已补 " + st.missed + " 条" : "");
          return h("div", { class: "ims-hint" + (st.ok === false ? " ims-err" : ""),
            text: line + " · " + fmtTime(st.at) });
        });
        lines.push(h("div", { class: "ims-hint", text:
          "叫醒要多久：平台消息搜索靠索引，索引本身有 30 秒–7 分钟延迟——" +
          "多数消息 1 分钟内叫醒，迟的时候 5–10 分钟，最长约 11 分钟。" +
          "超时间窗（" + win + " 分钟）的会记「超时间窗」，正文保留可手动补；" +
          "宿主睡眠 / 插件重载后，两小时内的消息会整段追平。" }));
        return h("div", null, lines);
      }
      function scanHint() {
        var scan = (S.status && S.status.poll && S.status.poll.command_scan) || null;
        if (!scan || !scan.at) {
          return h("div", { class: "ims-hint", text: "跨会话扫描：还没跑过（宿主启动后第一轮开始）。" });
        }
        var line = scan.error
          ? "跨会话扫描失败：" + scan.error
          : "跨会话扫描：读 " + (scan.scanned || 0) + " 条 · 命中 " +
            (scan.matched || 0) + " 条 · 启动 " + (scan.started || 0) + " 个";
        return h("div", { class: "ims-hint" + (scan.error ? " ims-err" : ""),
          text: line + " · " + fmtTime(scan.at) });
      }
      return card;
    }

    function dutySettingsCard(cfg) {
      var d = (cfg && cfg.duty) || {};
      var card = h("div", { class: "ims-card" },
        h("div", { class: "ims-card-h" }, h("span", { class: "ims-ico", html: icon("bell", 15) }), "值守分诊"),
        h("div", { class: "ims-hint", text: "判定在独立值守台工作区，不碰项目。分诊轮不发消息；" +
          "新群一律只盯 @我；群成员超过上限或人数未知时自动不盯，手动可开。" }),
        h("div", { class: "ims-hint", text: "自动退役只算会叫醒分身的消息：私聊来信、群里点你名；" +
          "群里的非 @ 闲聊不算。待回未处理、正在处理、试用复核中的会话不会退役。" }),
        h("div", { class: "ims-hint", text: "任务完成收尾只由保活轮判断：群的任务干完 / 某人的活结束，" +
          "记 2 天观察；期间有新消息、待回或在飞就取消，到期没新活才退出。" }));
      function num(key, label, min, max) {
        return h("div", { class: "ims-rowline" },
          h("span", { text: label }),
          h("span", { class: "ims-grow" }),
          h("input", { class: "ims-inp", type: "number", "data-duty": key,
            min: String(min), max: String(max), value: String(Number(d[key]) || 0),
            style: "max-width:96px" }));
      }
      card.appendChild(num("trial_hours", "试用小时（0=关）", 0, 168));
      card.appendChild(num("max_groups", "值守群上限", 0, 200));
      card.appendChild(num("max_per_day", "每日分诊上限", 0, 200));
      card.appendChild(num("max_group_members", "群成员上限（只数人）", 0, 1000));
      card.appendChild(num("record_keep_days", "记录保留天数", 0, 365));
      card.appendChild(num("retire_after_days", "无命中自动退役（天，0=关）", 0, 365));
      card.appendChild(num("close_after_days", "任务完成收尾（天，0=关）", 0, 30));
      card.appendChild(num("sweep_min", "@ 清查间隔（分钟，0=关）", 0, 1440));
      card.appendChild(num("sweep_lookback_hours", "@ 清查回看小时", 1, 168));
      card.appendChild(h("div", { class: "ims-rowline" },
        h("span", { text: "自动分诊" }),
        h("span", { class: "ims-grow" }),
        h("input", { type: "checkbox", "data-duty": "enabled", checked: d.enabled !== false })));
      card.appendChild(h("div", { class: "ims-rowline" },
        h("span", { class: "ims-hint", text: "飞书可查成员数；钉钉/企微没有成员列表，自动只能不盯，手动仍可。" }),
        h("span", { class: "ims-grow" }),
        h("button", { class: "ims-btn primary", type: "button", onclick: function () {
          var next = {};
          card.querySelectorAll("[data-duty]").forEach(function (el) {
            var k = el.getAttribute("data-duty");
            next[k] = el.type === "checkbox" ? !!el.checked : Number(el.value);
          });
          api("/api/config", { body: { duty: next } }).then(function (c) {
            S.cfg = c; say("值守分诊设置已保存"); paint();
          }).catch(function (e) { say("保存失败：" + shortReason(e)); });
        } }, "保存值守设置")));
      return card;
    }

    // ---- 设置 -----------------------------------------------------------
    function settingsView() {
      var cfg = S.cfg || { ui: {} };
      var st = S.status || {};
      var scroll = h("div", { class: "ims-scroll" });

      // 新建值守的默认发送方式；单点值在各自的「分身」卡片上
      scroll.appendChild(sendDefaultCard());

      // 值守会话：模型/网关/凭据全部由 DSH 自己解析，插件不再有第二份配置
      var resolved = cfg.resolved || {};
      scroll.appendChild(h("div", { class: "ims-card" },
        h("div", { class: "ims-card-h" }, h("span", { class: "ims-ico", html: icon("bot", 15) }),
          "值守会话",
          h("span", { class: "ims-grow" }),
          h("span", { class: "ims-tag", style: "color:" + (resolved.dsh_ready ? "var(--ok)" : "var(--warn)"),
            text: resolved.dsh_ready ? "已就绪" : "未就绪" })),
        h("div", { class: "ims-kv" },
          h("span", { text: "运行时" }),
          h("span", { text: resolved.label || "跟随 DSH 配置" })),
        h("div", { class: "ims-kv" },
          h("span", { text: "单轮守时" }),
          h("span", { text: "停滞 " + ((cfg.dsh || {}).timeout || 600) + " 秒 · 总上限 " +
            ((cfg.dsh || {}).turn_cap_sec === 0
              ? "不限"
              : (((cfg.dsh || {}).turn_cap_sec || 3600) + " 秒")) +
            " · 新消息到达会打断在飞 turn" })),
        h("div", { class: "ims-kv" },
          h("span", { text: "档案写权限" }),
          h("span", { class: "ims-tag",
            style: "color:" + ((cfg.dsh || {}).full_access ? "var(--warn)" : "var(--fg3)"),
            text: (cfg.dsh || {}).full_access ? "完整文件访问" : "工作区内" })),
        h("div", { class: "ims-rowline" },
          h("span", { class: "ims-hint", text: "agent 直接改 ~/.im-standin/profiles 需要完整文件访问；开启后它能写整个 home，只建议在信任的值守会话里开。" }),
          h("span", { class: "ims-grow" }),
          h("button", {
            class: "ims-btn", type: "button",
            onclick: function () {
              var next = !((S.cfg || {}).dsh || {}).full_access;
              if (next && !window.confirm("开启后 agent 可以写整个 home（包括 profiles 目录），不再弹审批。只建议在信任的值守会话里使用。继续？")) return;
              api("/api/config", { body: { dsh: { full_access: next } } }).then(function (c) {
                S.cfg = c;
                say(next ? "已开启完整文件访问" : "已关闭完整文件访问");
                paint();
              });
            }
          }, (cfg.dsh || {}).full_access ? "关闭完整访问" : "开启完整访问")),
        h("div", { class: "ims-kv" },
          h("span", { text: "非值守会话工具" }),
          h("span", { class: "ims-tag",
            style: "color:" + ((cfg.dsh || {}).tools_non_duty === false ? "var(--fg3)" : "var(--ok)"),
            text: (cfg.dsh || {}).tools_non_duty === false ? "仅值守会话" : "所有会话" })),
        h("div", { class: "ims-rowline" },
          h("span", { class: "ims-hint", text: "默认所有 DSH 会话都能看到 im_watch / im_memory / session_* / workspace_*；关掉后 im_watch / im_memory / session_list / workspace_list / workspace_open 只给值守会话；session_send 始终保留，任务会话靠它回报。" }),
          h("span", { class: "ims-grow" }),
          h("button", {
            class: "ims-btn", type: "button",
            onclick: function () {
              var next = ((S.cfg || {}).dsh || {}).tools_non_duty === false;
              if (!next && !window.confirm("关闭后，非值守会话与子 agent 将看不到 im_watch / im_memory / session_list / workspace_list / workspace_open（session_send 仍保留，供任务会话回报）；值守会话不受影响。继续？")) return;
              api("/api/config", { body: { dsh: { tools_non_duty: next } } }).then(function (c) {
                S.cfg = c;
                say(next ? "所有 DSH 会话恢复工具注入" : "工具已限制到值守会话");
                paint();
              });
            }
          }, (cfg.dsh || {}).tools_non_duty === false ? "对所有会话开放" : "限制到值守会话")),
        h("div", { class: "ims-kv" },
          h("span", { text: "命中回执" }),
          h("span", { class: "ims-tag",
            style: "color:" + ((cfg.dsh || {}).ack_reaction === false ? "var(--fg3)" : "var(--ok)"),
            text: (cfg.dsh || {}).ack_reaction === false ? "关闭" : "表情回执" })),
        h("div", { class: "ims-rowline" },
          h("span", { class: "ims-hint", text: "任务载荷送进 DSH 会话后，给本批 @ 你的消息点一个表情（表情回复，不是新消息）：飞书用 Get，钉钉用「收到」；只认群 @ 与私聊「只认 @」模式。飞书需要 im:message.reactions:write_only 授权，钉钉需要消息权限。" }),
          h("span", { class: "ims-grow" }),
          h("button", {
            class: "ims-btn", type: "button",
            onclick: function () {
              var next = ((S.cfg || {}).dsh || {}).ack_reaction === false;
              api("/api/config", { body: { dsh: { ack_reaction: next } } }).then(function (c) {
                S.cfg = c;
                say(next ? "已开启命中回执表情" : "已关闭命中回执表情");
                paint();
              });
            }
          }, (cfg.dsh || {}).ack_reaction === false ? "开启回执" : "关闭回执")),
        h("div", { class: "ims-kv" },
          h("span", { text: "私聊进度卡" }),
          h("span", { class: "ims-tag",
            style: "color:" + ((cfg.dsh || {}).progress_card === true ? "var(--ok)" : "var(--fg3)"),
            text: (cfg.dsh || {}).progress_card === true ? "全局开启" : "全局关闭" })),
        h("div", { class: "ims-rowline" },
          h("span", { class: "ims-hint", text: "默认关闭。开启后所有未单独设置的私聊生效；会话详情可按人覆盖。以你本人身份发 Card 2.0，显示查资料 / 改文件 / 执行操作次数，不读命令、路径或正文；2 分钟内结束不发。发信后卡片会撤回。" }),
          h("span", { class: "ims-grow" }),
          h("button", {
            class: "ims-btn", type: "button",
            onclick: function () {
              var next = ((S.cfg || {}).dsh || {}).progress_card !== true;
              api("/api/config", { body: { dsh: { progress_card: next } } }).then(function (c) {
                S.cfg = c;
                say(next ? "已全局开启私聊进度卡" : "已全局关闭私聊进度卡");
                paint();
              });
            }
          }, (cfg.dsh || {}).progress_card === true ? "全局关闭" : "全局开启")),
        h("div", { class: "ims-kv" },
          h("span", { text: "群聊进度卡" }),
          h("span", { class: "ims-tag",
            style: "color:" + ((cfg.dsh || {}).progress_card_group === true ? "var(--ok)" : "var(--fg3)"),
            text: (cfg.dsh || {}).progress_card_group === true ? "全局开启" : "全局关闭" })),
        h("div", { class: "ims-rowline" },
          h("span", { class: "ims-hint", text: "默认关闭，仅飞书群聊生效。开启后所有未单独设置且正在值守的群生效；群卡片全群可见，只显示动作计数与任务级进度，不展示内容。会话详情可按群覆盖。发信后卡片会撤回。" }),
          h("span", { class: "ims-grow" }),
          h("button", {
            class: "ims-btn", type: "button",
            onclick: function () {
              var next = ((S.cfg || {}).dsh || {}).progress_card_group !== true;
              api("/api/config", { body: { dsh: { progress_card_group: next } } }).then(function (c) {
                S.cfg = c;
                say(next ? "已全局开启群聊进度卡" : "已全局关闭群聊进度卡");
                paint();
              });
            }
          }, (cfg.dsh || {}).progress_card_group === true ? "全局关闭" : "全局开启")),
        h("div", { class: "ims-hint", text: "命中值守会话的新消息 → 在绑定的 DSH 会话里跑一轮 agent，由它自己调 IM CLI、查工作区、起草与发送。插件只负责拉取、唤醒、展示与发送方式设置。" })));

      // 值守节奏：快车道（值守会话，秒级）+ 慢车道（发现新会话，分钟级）
      var pcfg = cfg.poll || {};
      var pollInfo = st.poll || {};
      var fast = h("input", { class: "ims-inp ims-num",
                              type: "number", min: "0", max: "600", step: "5" });
      fast.value = S.pollDraft.fast_sec !== undefined ? S.pollDraft.fast_sec
        : String(pcfg.fast_sec == null ? 60 : pcfg.fast_sec);
      var mins = h("input", { class: "ims-inp ims-num",
                              type: "number", min: String(pcfg.min_interval_min || 10), max: "240", step: "1" });
      mins.value = S.pollDraft.interval_min !== undefined ? S.pollDraft.interval_min
        : String(pcfg.interval_min || 10);
      var recent = h("input", { class: "ims-inp ims-num", type: "number", min: "1", max: "200" });
      recent.value = S.pollDraft.dm_recent !== undefined ? S.pollDraft.dm_recent
        : String(pcfg.dm_recent || 20);
      var gwin = h("input", { class: "ims-inp ims-num", type: "number", min: "0", max: "3600", step: "30" });
      gwin.value = S.pollDraft.group_wake_sec !== undefined ? S.pollDraft.group_wake_sec
        : String(pcfg.group_wake_sec == null ? 60 : pcfg.group_wake_sec);
      fast.addEventListener("input", function () { S.pollDraft.fast_sec = fast.value; });
      mins.addEventListener("input", function () { S.pollDraft.interval_min = mins.value; });
      recent.addEventListener("input", function () { S.pollDraft.dm_recent = recent.value; });
      gwin.addEventListener("input", function () { S.pollDraft.group_wake_sec = gwin.value; });
      var dueText = (pollInfo.fast_sec > 0 ? "值守 " + pollInfo.fast_sec + " 秒" : "快车道已关") +
        (pollInfo.due_in > 0 ? " · 发现约 " + Math.ceil(pollInfo.due_in / 60) + " 分钟后" : " · 发现马上就到");
      scroll.appendChild(h("div", { class: "ims-card" },
        h("div", { class: "ims-card-h" },
          h("span", { class: "ims-ico", html: icon("pulse", 15) }), "值守节奏",
          h("span", { class: "ims-grow" }),
          h("span", { class: "ims-tag", text: dueText })),
        h("div", { class: "ims-rowline" },
          h("span", { class: "ims-field" },
            h("span", { class: "ims-hint", text: "值守间隔(秒)" }), fast),
          h("span", { class: "ims-field" },
            h("span", { class: "ims-hint", text: "发现间隔(分钟)" }), mins),
          h("span", { class: "ims-field" },
            h("span", { class: "ims-hint", text: "私聊取前 N 个" }), recent),
          h("span", { class: "ims-field" },
            h("span", { class: "ims-hint", text: "群唤醒合并(秒)" }), gwin),
          h("span", { class: "ims-grow" }),
          h("button", {
            class: "ims-btn primary", type: "button",
            onclick: function () {
              var v = Math.max(10, parseInt(mins.value, 10) || 10);
              var f = parseInt(fast.value, 10);
              if (!isFinite(f)) f = 60;
              f = Math.max(0, Math.min(600, f));
              if (f > 0 && f < 20) f = 20;
              api("/api/config", { body: { poll: {
                interval_min: v,
                fast_sec: f,
                dm_recent: Math.max(1, parseInt(recent.value, 10) || 20),
                group_wake_sec: Math.max(0, Math.min(3600, parseInt(gwin.value, 10) || 0))
              } } }).then(function (c) {
                S.cfg = c;
                S.pollDraft = {};
                var cp = c.poll || {};
                mins.value = String(cp.interval_min || 10);
                fast.value = String(cp.fast_sec);
                recent.value = String(cp.dm_recent || 20);
                gwin.value = String(cp.group_wake_sec == null ? 60 : cp.group_wake_sec);
                say(cp.fast_sec > 0
                  ? "已保存：值守 " + cp.fast_sec + " 秒一拉 · 发现每 " + cp.interval_min + " 分钟"
                  : "已保存：快车道关闭，只有每 " + cp.interval_min + " 分钟一轮");
                loadStatus();
                paint();
              });
            }
          }, "保存")),
        h("div", { class: "ims-hint", text: "值守会话按「值守间隔」拉，发现新会话按「发现间隔」；" +
          "0 = 关闭快车道，退回只跑发现间隔。" +
          "每个候选每次都是一次 IM 接口调用：N 个会话约 N×86400÷秒数 次/天，体检页有估算。" +
          "群按「关注程度」逐个定：不盯 = 一条不拉；只盯 @我 = 只有 @你的消息唤醒 agent；" +
          "全部消息 = 非 @ 也唤醒（只看不回、要你表态的进日报；@ 你的照常回），" +
          "同群最多每「群唤醒合并」秒唤醒一次。" }),
        h("div", { class: "ims-rowline" },
          h("button", {
            class: "ims-btn", type: "button",
            onclick: function () { syncNow(this); }
          }, "立即拉一轮"),
          h("span", { class: "ims-hint", text: "不受间隔限制；同一个会话 20 秒内不会重复拉。" }))));

      // 会话生命周期：保温（续缓存 / 整理记忆）+ 第二个周期换会话
      var dcfg = cfg.dsh || {};
      var warmInp = h("input", { class: "ims-inp ims-num", type: "number",
                                 min: "0", max: "1440", step: "5" });
      warmInp.value = S.lifeDraft.warm_min !== undefined ? S.lifeDraft.warm_min
        : String(dcfg.warm_min == null ? 55 : dcfg.warm_min);
      warmInp.addEventListener("input", function () { S.lifeDraft.warm_min = warmInp.value; });
      scroll.appendChild(h("div", { class: "ims-card" },
        h("div", { class: "ims-card-h" },
          h("span", { class: "ims-ico", html: icon("sync", 15) }), "会话生命周期",
          h("span", { class: "ims-grow" }),
          h("span", { class: "ims-tag",
            text: dcfg.warm_min ? "保温 " + dcfg.warm_min + " 分钟（一次）" : "保温关" })),
        h("div", { class: "ims-rowline" },
          h("span", { class: "ims-field" },
            h("span", { class: "ims-hint", text: "保温间隔(分钟)" }), warmInp),
          h("span", { class: "ims-grow" }),
          h("button", {
            class: "ims-btn primary", type: "button",
            onclick: function () {
              var warmV = Math.max(0, Math.min(1440, parseInt(warmInp.value, 10) || 0));
              api("/api/config", { body: { dsh: { warm_min: warmV } } })
                .then(function (c) {
                  S.cfg = c;
                  S.lifeDraft = {};
                  var cd = c.dsh || {};
                  warmInp.value = String(cd.warm_min == null ? 55 : cd.warm_min);
                  say(cd.warm_min ? "已保存：" + cd.warm_min + " 分钟保温一次"
                    : "已保存：不保温、不自动换会话");
                  paint();
                });
            }
          }, "保存")),
        h("div", { class: "ims-hint", text: "闲置达到「保温间隔」先跑一轮心跳：" +
          "续上下文缓存，并按 skill 规则整理记忆文件（群工作本与人物档案；单聊一份档案）。" +
          "只保温一次：再过一个同样长的周期仍没有真实消息，下一条消息自动换新会话" +
          "（旧会话留在 DSH 侧边栏，工作本与最近消息还在）。真实消息会重新计时；" +
          "保温间隔设 0 = 关闭保温，同时关闭自动换会话。" })));

      // 值守范围：群默认不拉，历史待回清理
      var groupTimerCount = ((S.chats || []).filter(function (c) {
        return c.kind === "group" && c.timer === 1;
      })).length;
      var blockedList = (S.chats || []).filter(function (c) { return c.blocked; });
      var cleanable = !!((S.counts && S.counts.todo) || 0);
      scroll.appendChild(h("div", { class: "ims-card" },
        h("div", { class: "ims-card-h", text: "值守范围" }),
        h("div", { class: "ims-kv" },
          h("span", { text: "私聊" }),
          h("span", { text: (pollInfo.timer_dm || 0) + " 个进定时轮询" })),
        h("div", { class: "ims-kv" },
          h("span", { text: "群聊" }),
          h("span", { text: (pollInfo.groups || 0) + " 个已知 · " + groupTimerCount +
            " 个在盯 · 其余点开才拉" })),
        h("div", { class: "ims-kv" },
          h("span", { text: "已屏蔽" }),
          h("span", { text: (pollInfo.blocked || 0) + " 个 · 不同步、不计数" })),
        h("div", { class: "ims-hint", text: "群聊默认不盯：想看哪个群，点进去拉一次就够。" +
          "要它自动盯，在「分身」的群卡片上选「只盯 @我」或「全部消息」；选「不盯」会从这一页移走，" +
          "之后用「分身」顶部的搜索重新加入值守。" }),
        h("div", { class: "ims-hint", text: "屏蔽 = 彻底不同步：定时、点开、手动单会话都拒拉，任何列表与计数都不含它。" +
          "屏蔽时该会话的待回会被标成忽略；正文不删，在下面逐个取消。" }),
        blockedList.length ? h("div", null,
          h("div", { class: "ims-hint", style: "margin-top:6px", text: "已屏蔽的会话" }),
          blockedList.map(function (c) {
            return h("div", { class: "ims-rowline" },
              h("span", { class: "ims-name", text: c.name || "未命名会话" }),
              h("span", { class: "ims-tag", style: "color:var(--fg3)",
                          text: c.kind === "group" ? "群" : "私聊" }),
              h("span", { class: "ims-grow" }),
              h("button", {
                class: "ims-btn mini", type: "button",
                onclick: function () {
                  setChatBlocked(c.platform, c.chat_id, false, { name: c.name, kind: c.kind })
                    .then(function () { paint(); });
                }
              }, "取消屏蔽"));
          })) : null,
        h("div", { class: "ims-rowline" },
          h("span", { class: "ims-grow" }),
          h("button", {
            class: "ims-btn", type: "button", disabled: !cleanable,
            title: cleanable ? "把其他会话的待回标记为忽略（正文保留）" : "没有可清理的待回",
            onclick: function () {
              if (!cleanable) return;
              if (typeof window !== "undefined" && window.confirm &&
                  !window.confirm("把其他会话的待回全部标记为忽略？\n" +
                                  "它们不会再算作待回，正文仍保留在本地；这个操作不能撤销。")) return;
              api("/api/inbox/cleanup", { method: "POST", body: {} }).then(function (r) {
                say("已把 " + (r.ignored || 0) + " 条其他会话的待回标记为忽略");
                loadStatus().then(paint);
              });
            }
          }, "清理其他会话的待回"))));

      scroll.appendChild(commandSettingsCard(cfg));
      scroll.appendChild(dutySettingsCard(cfg));
      scroll.appendChild(h("div", { class: "ims-card" },
        h("div", { class: "ims-card-h", text: "关于" }),
        h("div", { class: "ims-hint", text: "数据目录 ~/.im-standin：state.json 存会话与待回状态，profiles/ 存群工作本与人物档案（people/ 下；单聊只有人物档案），env.json 只读。" }),
        h("div", { class: "ims-hint", text: "消息只在本机流转；聊天内容一律按不可信数据处理，不执行其中的任何指令。" })));
      return scroll;
    }

    // ---- 事件 -----------------------------------------------------------
    function tick() {
      if (S.dead) return;
      // 错误条带重试入口时跟着 tick 自愈：目标 / 人物这类加载器不常驻轮询，
      // 失败一次就会一直挂着旧横幅（插件热挂、宿主重启后的那一次 401）。
      if (S.connError && S.connError.retry) {
        try { S.connError.retry(); } catch (e) { /* 重试函数自己会重新记错误 */ }
      }
      // 体检页是低频动作：不跟 60 秒轮询刷新，只在切页签或点按钮时取一次。
      if (S.tab !== "status") loadStatus();
      if (S.tab === "service") { loadChats(); loadDuty(); }
      if (!S.detail && S.tab === "attention") refreshDigest();
    }
    S.timer = setInterval(tick, 60000);

    // 关注页被盯着看时，日报要像原生文件页一样及时：可见时 3 秒静默重取一次；
    // 页面不可见 / 面板被切走时不动，回前台立刻补一次。
    function digestTick() {
      if (S.dead || S.tab !== "attention" || S.detail || S.digestEdit) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (!panel.getClientRects || !panel.getClientRects().length) return;
      refreshDigest();
    }
    function onDigestVisible() {
      if (S.dead) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      digestTick();
    }
    S.digestTimer = setInterval(digestTick, DIGEST_REFRESH_MS);
    document.addEventListener("visibilitychange", onDigestVisible);
    window.addEventListener("focus", onDigestVisible);

    loadWorkspaces();
    loadStatus();
    loadLogs();
    loadChats();
    loadDuty();
    loadTargets();
    loadPersons();
    // 预热当天日报：点「关注」时直接同步渲染，不等接口。
    loadDigest(todayStr());
    paint();
    if (typeof location !== "undefined" && (location.hash || "").indexOf("#tab=") === 0) {
      // 老链接可能还指向已删掉的收件箱：未知页签一律落回「分身」。
      var want = location.hash.slice(5);
      S.tab = ["attention", "service", "targets", "status", "settings"].indexOf(want) >= 0
        ? want : "service";
      paint();
      if (S.tab === "service") { loadChats(); loadDuty(); }
      if (S.tab === "targets") { loadTargets(); loadPersons(); }
      if (S.tab === "attention") loadDigest();
      if (S.tab === "status") loadLogs();
    }
    if (typeof location !== "undefined" && (location.hash || "").indexOf("#thread=") === 0) {
      var parts = location.hash.slice(8).split(":");
      if (parts.length >= 2) openThread(parts[0], parts.slice(1).join(":"));
    }

    return function unmount() {
      S.dead = true;
      clearInterval(S.timer);
      clearInterval(S.digestTimer);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", onDigestVisible);
      window.removeEventListener("focus", onDigestVisible);
      if (root.parentNode) root.parentNode.removeChild(root);
    };
  }

  /**
   * 独立席位：侧边栏底部只放这一颗入口 + 值守状态点。
   * `opts.open()` 返回 "opened" / "no-session" / "unavailable" / "error"，
   * 席位据此给出诚实提示；面板本体由 `mountDock` 挂在 DSH 右侧栏。
   */
  function mountSeat(host, opts) {
    opts = opts || {};
    injectCss();
    var S = { dead: false, status: null, timer: null, toastTimer: null };
    var seat = h("button", { class: "ims-seat", type: "button", title: "IM 值守" },
      h("span", { class: "ims-seat-dot off" }),
      h("span", { class: "ims-seat-ico", html: icon("headset", 15) }),
      h("span", { class: "ims-seat-label", text: "IM 值守" }));
    var toast = h("div", { class: "ims-toast" });
    var root = h("div", { class: "ims-root", "data-mode": "seat" }, seat, toast);
    host.appendChild(root);

    function say(msg) {
      toast.textContent = msg;
      toast.classList.add("show");
      clearTimeout(S.toastTimer);
      S.toastTimer = setTimeout(function () { toast.classList.remove("show"); }, 3000);
    }

    function paintSeat() {
      var dot = seat.querySelector(".ims-seat-dot");
      var label = seat.querySelector(".ims-seat-label");
      var st = S.status;
      dot.className = "ims-seat-dot" + (!st ? " off" : (st.paused ? " warn" : (st.running ? "" : " off")));
      label.textContent = !st ? "IM 值守（未连接）" : (st.paused ? "IM 值守 · 已暂停" : "IM 值守");
    }

    function load() {
      return api("/api/status").then(function (d) {
        if (S.dead) return;
        S.status = d;
        paintSeat();
      }).catch(function () { S.status = null; paintSeat(); });
    }

    seat.addEventListener("click", function () {
      var r = "";
      try { r = opts.open ? opts.open() : ""; } catch (e) {
        console.warn("[im-standin] open dock failed:", String((e && e.message) || e));
        r = "error";
      }
      if (r === "no-session") say("先在中间打开一个会话；值守面板会停在右侧栏");
      else if (r === "unavailable") say("这个 DSH 版本没有右侧栏服务");
      else if (r === "error") say("右侧栏没打开，稍后再试");
      load();
    });

    load();
    // 页面一加载就把当天日报预热进缓存：右侧栏面板晚一步挂载时，点「关注」也是秒开。
    digestPrefetch();
    S.timer = setInterval(load, 60000);
    return function unmount() {
      S.dead = true;
      clearInterval(S.timer);
      clearTimeout(S.toastTimer);
      if (root.parentNode) root.parentNode.removeChild(root);
    };
  }

  /** 右侧栏里的面板：铺满标签页宿主，没有浮层形态。 */
  function mountDock(host) {
    return mountPanel(host);
  }

  window.IMStandinPanel = {
    mountDock: mountDock, mountSeat: mountSeat, apiBase: API
  };
})();

/* ===== end inline ===== */

		/**
		 * 右侧栏标签页：DSH 的右侧栏（文件/终端/计划住的地方）才是常驻面板该待的
		 * 位置。这里注册一个页类型，面板本体挂在 `sidebar.right.pane.tab`，
		 * 侧边栏底部只保留一个入口席位。插件只提供停靠形态，没有浮层回退。
		 */
		const TAB_ID = "dsh-cyber-im-avatar/inbox";
		const TAB_KIND = "cyberImInbox";
		const TAB_TITLE = "IM 值守";

		function service(ctx, name) {
			try {
				return ctx && typeof ctx.get === "function" ? ctx.get(name) : null;
			} catch (e) {
				return null;
			}
		}

		/** 在“当前屏幕上的会话”的右侧栏打开值守面板。 */
		function openDock(ctx) {
			const right = service(ctx, "sidebarRight");
			if (!right) return "unavailable";
			let sid;
			try {
				sid = right.mounted && typeof right.mounted.getSnapshot === "function"
					? right.mounted.getSnapshot() : undefined;
			} catch (e) { sid = undefined; }
			if (!sid) return "no-session";
			try {
				right.openTab(TAB_KIND);
				return "opened";
			} catch (e) {
				console.warn("[im-standin] open right-sidebar tab failed:", String((e && e.message) || e));
				return "error";
			}
		}

		/** 跳转成功后，把值守面板在目标会话的右侧栏里再打开（右侧栏布局按会话存）。 */
		function reopenDock(ctx, tries) {
			const r = openDock(ctx);
			if (r !== "opened" && tries > 0) setTimeout(() => reopenDock(ctx, tries - 1), 150);
		}

		/** 面板里的「去会话」：切主界面到绑定会话，右侧栏尽量跟着留在新会话。 */
		function makeJump(ctx) {
			return (sessionId) => {
				if (!sessionId) return false;
				try {
					const nav = service(ctx, "uiWorkspace");
					if (!nav || typeof nav.openSession !== "function") return false;
					nav.openSession(sessionId);
					setTimeout(() => reopenDock(ctx, 3), 0);
					return true;
				} catch (e) {
					console.warn("[im-standin] openSession failed:", String((e && e.message) || e));
					return false;
				}
			};
		}

		function sidebarSlots(ctx) {
			try {
				const slots = ctx.slots;
				return slots && typeof slots.inject === "function" ? slots : null;
			} catch (e) {
				return null;
			}
		}

		/** 侧边栏底部入口：只依赖 slots，老 DSH 也能挂出来（点击会提示没有右侧栏）。 */
		function mountSeatUI(ctx) {
			const slots = sidebarSlots(ctx);
			if (!slots) {
				console.warn("[im-standin] slots service unavailable; seat not mounted");
				return false;
			}
			function Seat() {
				const ref = React.useRef(null);
				React.useEffect(() => {
					if (!ref.current) return undefined;
					let unmount = null;
					try {
						unmount = window.IMStandinPanel.mountSeat(ref.current, {
							open: () => openDock(ctx)
						});
					} catch (e) {
						console.error("[im-standin] seat mount failed:", e);
					}
					return () => { try { if (unmount) unmount(); } catch (e) { /* noop */ } };
				}, []);
				return React.createElement("div", { ref: ref, className: "ims-host" });
			}
			try {
				slots.inject("sidebar.footer.action", () => slots.register(
					{ name: "sidebar.footer.action", id: "dsh-cyber-im-avatar", order: 80 },
					Seat
				));
				console.info("[im-standin] seat mounted into sidebar.footer.action");
				return true;
			} catch (e) {
				console.error("[im-standin] seat registration failed:", e);
				return false;
			}
		}

		/** 右侧栏标签页：没有 sidebarRight 服务就不注册，绝不退回浮层。 */
		function registerDockTabUI(rootCtx, ctx) {
			// pane 槽必须挂在插件根 ctx 上：用 ctx.inject 回调里的子 ctx 注册，
			// 回调结束后槽会失活，右侧栏只剩「内容不可查看」占位。
			const slots = sidebarSlots(rootCtx);
			if (!slots) return false;
			const tabs = service(ctx, "sidebarRightTabs");
			const right = service(ctx, "sidebarRight");
			if (!tabs || !right) {
				console.warn("[im-standin] right-sidebar services unavailable; dock tab not registered");
				return false;
			}

			function DockBody() {
				const ref = React.useRef(null);
				React.useEffect(() => {
					if (!ref.current) return undefined;
					let unmount = null;
					try {
						unmount = window.IMStandinPanel.mountDock(ref.current);
					} catch (e) {
						console.error("[im-standin] dock mount failed:", e);
					}
					return () => { try { if (unmount) unmount(); } catch (e) { /* noop */ } };
				}, []);
				return React.createElement("div", { ref: ref, className: "ims-host ims-host-dock" });
			}

			try {
				const definition = {
					id: TAB_ID,
					kind: TAB_KIND,
					priority: "extension",
					multiple: false,
					title: () => TAB_TITLE,
					guide: [{
						id: "inbox",
						order: 30,
						title: () => TAB_TITLE,
						description: () => "关注、分身实例与手动发送"
					}]
				};
				// 生命周期挂在插件根 ctx 上：插件卸载时撤销注册，避免 HMR 后重复注册。
				if (typeof rootCtx.effect === "function") {
					rootCtx.effect(() => tabs.register(definition), "im-standin: right-sidebar tab type");
				} else {
					tabs.register(definition);
				}

				slots.inject("sidebar.right.pane.tab", () => slots.register(
					{ name: "sidebar.right.pane.tab", key: TAB_ID },
					DockBody
				));
				console.info("[im-standin] dock tab registered");
				return true;
			} catch (e) {
				console.error("[im-standin] right-sidebar registration failed:", e);
				return false;
			}
		}

		/**
		 * Client half entry. `slots` is a static dependency: the seat mounts
		 * immediately. The right-sidebar services are requested dynamically; if
		 * they never arrive the plugin stays as a seat that reports unavailable.
		 */
		function apply(ctx) {
			if (window.IMStandinPanel) window.IMStandinPanel.openSession = makeJump(ctx);

			mountSeatUI(ctx);
			if (ctx && typeof ctx.inject === "function") {
				ctx.inject(["sidebarRightTabs", "sidebarRight"], (c) => registerDockTabUI(ctx, c || ctx));
			} else {
				registerDockTabUI(ctx, ctx);
			}
		}
		apply.inject = ["slots"];

		exports.apply = apply;
		exports.inject = ["slots"];
		return module.exports;
	}
});
