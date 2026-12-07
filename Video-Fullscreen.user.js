// ==UserScript==
// @name         视频网页全屏 / 画中画
// @namespace    https://github.com/hulatu/Video-Fullscreen
// @version      2.6.0
// @description  按 Esc 一键网页全屏（优先触发 B站 / YouTube / 斗鱼 / 虎牙 / 腾讯视频 / 爱奇艺 / Twitch / 西瓜视频 的原生按钮，其他站点再按 aria / title 里的「网页全屏 / 影院模式」找按钮，最后才走 CSS 兜底），按 F2 无边框画中画；鼠标移到视频上会在右上角浮出两个按钮
// @author       hulatu
// @homepageURL  https://github.com/hulatu/Video-Fullscreen
// @supportURL   https://github.com/hulatu/Video-Fullscreen/issues
// @updateURL    https://raw.githubusercontent.com/hulatu/Video-Fullscreen/main/Video-Fullscreen.user.js
// @downloadURL  https://raw.githubusercontent.com/hulatu/Video-Fullscreen/main/Video-Fullscreen.user.js
// @match        *://*/*
// @exclude      *://*.w3school.com.cn/*
// @license      MIT
// @grant        none
// @run-at       document-start
// @noframes
// ==/UserScript==

(() => {
  'use strict';

  // 同一个页面只跑一次（部分站点会重复注入）
  if (window.__mvfsLoaded) return;

  /* ================================================================
     可调项
     ================================================================ */
  const CFG = {
    uiHideDelay:  2500,   // 鼠标离开视频后多久收起按钮（ms）
    minVideoArea: 0.15,   // 视频至少要占视口 15% 才认作「在看视频」，防止误伤页面上小广告视频
    minVideoSide: 150,    // 视频任一边小于这个值就不算（px）
    // v2.4：大屏上 15% 面积可能只是一个小播放器（4K 屏 + 960×540 只有 6%）。
    // 面积不够时，绝对尺寸达到下面这组值也认作「在看视频」
    minReadableWidth: 640,
    minReadableHeight: 360,
    toastDuration: 2200,  // 提示条停留时长（ms）；长文案 / 错误提示留够阅读时间
    // v2.6：复杂播放器（比如芒果 TV）把控制条挂在外层容器上，搬容器反而会把控制条推出视口。
    // 这类站可以设为 false，只搬 <video> 本身
    preferContainer: true,
    // v2.6：这些域上完全不接管（支持子域，例如 'example.com' 也匹配 'www.example.com'）
    disabledHosts: [],
    zIndex:       2147483000  // 不用 2147483647，给站点自己的弹层留一格
  };

  const SITE_DISABLED = CFG.disabledHosts.some((host) => {
    const h = location.hostname;
    return !!host && (h === host || h.endsWith('.' + host));
  });

  /* ================================================================
     站点规则：优先点站点自己的「网页全屏 / 影院模式」按钮
     —— 想加新站点，照着下面加一行 { host, webBtn, isOn? } 就行：
        host ❯ 用 includes 匹配；webBtn ❯ 逗号分隔的多个选择器；
        isOn ❯ 可选，返回当前是否处于「网页全屏」，用来准确说出
                「已进入 / 已退出」，并在按钮被站点藏起来时仍然能退出
     ================================================================ */
  const siteRules = [
    {
      host: 'bilibili.com',
      // 普通视频 / 番剧 / 直播 三种播放器的网页全屏按钮
      webBtn: '.bpx-player-ctrl-web, .squirtle-video-pagefullscreen, .bilibili-live-player-video-controller-web-fullscreen-btn-span',
      // v2.3：进入网页全屏后 body 会挂 webscreen-fix，按钮自己会挂 bpx-state-entered
      isOn: () => document.body.classList.contains('webscreen-fix') ||
                  !!document.querySelector('.bpx-player-ctrl-web.bpx-state-entered')
    },
    {
      host: 'youtube.com',
      webBtn: '.ytp-size-button',                                  // 影院模式
      // v2.3：影院模式下 <ytd-watch-flexy theater>；普通/全屏模式都没有这个属性
      isOn: () => !!document.querySelector('ytd-watch-flexy[theater]')
    },
    {
      host: 'twitch.tv',
      // 旧版界面用 data-a-target；2026-12 的直播频道里这个属性没了，
      // 按钮只剩 aria-label「影院模式（alt+t）」，靠下面 genericBtn 自动匹配
      webBtn: 'button[data-a-target="player-theatre-mode-button"]',
      // v2.3：Twitch 的影院模式同时会在页面根节点上挂这两个 class
      isOn: () => !!document.querySelector('.persistent-player--theatre, .channel-root__scroll-area--theatre-mode')
    },
    {
      host: 'ixigua.com',
      // v2.3：西瓜视频用 XGPlayer，网页全屏在它这里叫 css fullscreen
      webBtn: '.xgplayer-cssfullscreen',
      isOn: () => !!document.querySelector('.xgplayer-is-cssfullscreen')
    },
    { host: 'douyu.com',   webBtn: 'div[title="网页全屏"], .layout-Player-toolbar-webFull' },
    { host: 'huya.com',    webBtn: '.player-fullpage-btn' },
    { host: 'v.qq.com',    webBtn: '.txp_btn_fake' },
    { host: 'iqiyi.com',   webBtn: '.iqp-btn-webscreen' }
  ];

  /* ---------------- v2.3：没有写进 siteRules 的站点 ----------------
     按无障碍标签 / tooltip / data 属性 / class 里出现的「网页全屏 / 影院模式」找按钮。
     这样新站点、或者老站点改版换了类名，也常常能直接点到原生按钮。
     ⚠️ 只认「网页全屏 / 影院模式」，不认单独的「全屏」—— 那是真全屏，不是网页全屏。 */
  const WEB_FS_LABEL = /网页全屏|页面全屏|影院模式|剧场模式|影院全屏|(?:web|page)[\s_-]*fullscreen|fullscreen[\s_-]*(?:web|page)|css[\s_-]*fullscreen|theat(?:re|er)[\s_-]*mode|cinema[\s_-]*mode/i;

  function labelOf(el) {
    return [
      el.getAttribute('aria-label'),
      el.getAttribute('title'),
      el.getAttribute('data-tooltip'),
      el.getAttribute('data-tip'),
      el.getAttribute('data-title'),
      el.getAttribute('data-a-target')
    ].filter(Boolean).join(' ');
  }

  // class 只在「看起来像按钮」时才认：`webfullscreenBtn` 算，`theatre-mode` 这种状态容器不算，
  // 否则会把「影院模式下整个播放器」当成按钮，一按 Esc 变成点视频播放 / 暂停
  function looksLikeWebFs(el) {
    if (WEB_FS_LABEL.test(labelOf(el))) return true;
    const cls = typeof el.className === 'string' ? el.className : '';
    // v2.4：只排除纯状态容器（xgplayer-is-cssfullscreen、theatre-mode）。
    // 不要因为按钮带 active / --active / is-active 就当成状态容器 ——
    // 否则「已经在网页全屏里，按 Esc 找不到退出按钮，反而叠一层 CSS 兜底」。
    const control = /btn|button|ctrl|control|toggle|action|icon|zoom|cssfullscreen/i;
    if (/\bis-/.test(cls) && !/btn|button|ctrl|control|toggle|action|icon|zoom/i.test(cls)) return false;
    return WEB_FS_LABEL.test(cls) && control.test(cls);
  }

  // 从带标签的节点往上找真正能点的控件；找不到就当作不是按钮（防止点到状态容器）
  function asControl(el) {
    let n = el;
    for (let i = 0; n && i < 4; i++, n = n.parentElement) {
      if (n.matches('button, a, [role="button"], [tabindex]')) return n;
      try { if (getComputedStyle(n).cursor === 'pointer') return n; } catch (_) {}
    }
    return null;
  }

  // v2.5：文档 + 所有开放的 Shadow Root 一起查。
  // document.querySelectorAll 不会穿透 shadow 边界，播放器在 web component 里的站点以前完全找不到按钮。
  function deepQueryAll(selector, root) {
    const out = [];
    const roots = [root || document];
    for (let i = 0; i < roots.length; i++) {
      const r = roots[i];
      try { for (const el of r.querySelectorAll(selector)) out.push(el); } catch (_) {}
      let all;
      try { all = r.querySelectorAll('*'); } catch (_) { continue; }
      for (const el of all) {
        // 不要钻进脚本自己的 UI：里面的「网页全屏」按钮也会被通用匹配命中，
        // 点下去就是自己点自己
        if (el.id === 'mvfs-ui' || el.id === 'mvfs-toast') continue;
        if (el.shadowRoot) roots.push(el.shadowRoot);
      }
    }
    return out;
  }

  const WEB_FS_SELECTOR = '[aria-label], [title], [data-tooltip], [data-tip], [data-title], [data-a-target], [class*="fullscreen" i], [class*="theat" i], [class*="cinema" i]';

  function pickWebFs(nodes) {
    let best = null;
    for (const el of nodes) {
      if (!looksLikeWebFs(el)) continue;
      if (!shown(el)) continue;
      const ctl = asControl(el);
      if (!ctl || !ctl.getClientRects().length) continue;
      // 同一组嵌套里取最里面那个，避免点到包一层的工具栏
      if (!best || ctl.contains(best)) best = ctl;
    }
    return best;
  }

  function genericBtn(video) {
    // v2.6：先看当前视频所在的播放器，避免多播放器页面点到旁边那个
    if (video) {
      const holder = video.closest('[class*="player" i], [id*="player" i]');
      if (holder) {
        let nodes = [];
        try { nodes = deepQueryAll(WEB_FS_SELECTOR, holder); } catch (_) {}
        const inHolder = pickWebFs(nodes);
        if (inHolder) return inHolder;
        // 当前播放器里确实有候选按钮、只是现在不可点：别跳到别的播放器，交给 CSS 兜底
        if (nodes.length) return null;
      }
    }

    // 先查普通 DOM；找得到就不再扫 Shadow DOM（大多数站点都在 light DOM）
    let best = null;
    try { best = pickWebFs(document.querySelectorAll(WEB_FS_SELECTOR)); } catch (_) {}
    if (best) return best;
    try { return pickWebFs(deepQueryAll(WEB_FS_SELECTOR)); } catch (_) { return null; }
  }

  /* ================================================================
     状态
     ================================================================ */
  const state = {
    video: null,        // 最近一次鼠标停留的视频
    hideTimer: 0,
    hostWidth: 0,       // 缓存按钮条宽度，避免每次 mousemove 都读 offsetWidth（会强制重排）
    ownKey: null        // v2.2：上一次按下（非自动重复）的 Esc / F2 是否由脚本处理了
  };

  // 优先用鼠标停过的那个；它可能已经被 SPA 换页摘掉了，那就重新找
  function currentVideo() {
    return bigEnough(state.video) ? state.video : mainVideo();
  }

  /* ================================================================
     工具
     ================================================================ */
  // v2.2：焦点在 Shadow DOM 里时，document.activeElement 只是外层宿主，要一层层钻进去
  function deepActive() {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    return a;
  }

  // 「正在打字」：文本类 <input>、<textarea>、<select>、可编辑区域。
  // v2.2：复选框 / 滑块 / 按钮类 <input> 不算 —— 点了播放器的音量滑块之后按 Esc 应该照常生效
  const NON_TEXT_INPUT = /^(button|checkbox|radio|range|submit|reset|image|color|file)$/i;
  const isTyping = (el) => !!el && (
    (el.tagName === 'INPUT' && !NON_TEXT_INPUT.test(el.type || '')) ||
    el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
  );

  /* ---------------- v2.2：页面上开着的弹层 ----------------
     Esc 的本职是「关掉最上面那一层」。登录框、设置菜单、分享面板开着时按 Esc，
     用户要的是关它，不是让视频全屏 —— 以前这里一律抢走，连原生 <dialog> 都关不掉。 */
  function shown(el) {
    if (!el || !el.getClientRects().length) return false;

    // v2.4：checkVisibility 会连祖先的 opacity / visibility 一起看；
    // 以前只看元素自己的 opacity，父级 opacity:0 的隐藏抽屉也会被当成「开着」，
    // 于是 Esc 永远让给它，视频全屏怎么按都没反应
    if (typeof el.checkVisibility === 'function') {
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    } else {
      for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) <= 0.05) return false;
      }
    }

    // 被移到视口外的抽屉 / 菜单也不算「开着」
    const r = el.getBoundingClientRect();
    return !(r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight);
  }

  // Shadow host 本身被隐藏 / aria-hidden / inert 时，里面的东西也不算「开着」
  function hostHidden(el) {
    let root = el.getRootNode();
    while (root && root.host) {
      const host = root.host;
      if (host.getAttribute('aria-hidden') === 'true' || host.hasAttribute('inert')) return true;
      const cs = getComputedStyle(host);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) <= 0.05) return true;
      root = host.getRootNode();
    }
    return false;
  }

  // 弹层专用的「可见」：再排除 aria-hidden / inert 的抽屉。
  // ⚠️ 这一条不能放进 shown()：Twitch 把播放器的控制条包在
  //    <section aria-hidden="true">（skip-link 容器）里，按钮本身却是可见可点的。
  function overlayShown(el) {
    return !!el && !el.closest('[aria-hidden="true"], [inert]') && !hostHidden(el) && shown(el);
  }

  function anyShown(sel) {
    try {
      // 先查 light DOM，没有再看开放的 Shadow Root（web component 里的弹层）
      if (Array.from(document.querySelectorAll(sel)).some(overlayShown)) return true;
      return deepQueryAll(sel).some(overlayShown);
    } catch (_) {
      return false;
    }
  }

  // 浏览器顶层（top layer）里的弹层：模态 <dialog> 与 popover，盖在一切之上，兜底全屏时也看得见
  function topLayerOpen() {
    let modal;
    try { modal = Array.from(document.querySelectorAll('dialog:modal')); }
    catch (_) { modal = Array.from(document.querySelectorAll('dialog[open]')); }
    if (modal.some(overlayShown)) return true;

    // Shadow Root 里的 <dialog> 也是 top layer，document.querySelectorAll 看不到
    try { modal = deepQueryAll('dialog:modal'); }
    catch (_) { modal = deepQueryAll('dialog[open]'); }
    if (modal.some(overlayShown)) return true;

    return anyShown(':popover-open');
  }

  // 页面上有任何「Esc 应该先关它」的东西。
  // ⚠️ role="dialog" / "menu" 只在**焦点在里面**时才算：很多站把 cookie 横幅也标成
  //    role="dialog" 并一直挂着，只按「可见」判断的话，那些站上 Esc 就永远不生效了。
  function overlayOpen() {
    if (topLayerOpen()) return true;
    if (anyShown('dialog[open], [aria-modal="true"], [role="alertdialog"]')) return true;
    const a = deepActive();
    if (a && a !== document.body && a.closest) {
      if (a.getAttribute('aria-expanded') === 'true') return true;
      if (a.closest('[role="dialog"], [role="menu"], [role="menubar"], [role="listbox"]')) return true;
    }
    return false;
  }

  // 视频在视口里的可见部分（被裁掉的部分不算）
  function visibleBox(el) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return { w: 0, h: 0, area: 0 };
    const w = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
    const h = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
    return { w, h, area: w * h };
  }

  function visibleArea(el) {
    return visibleBox(el).area;
  }

  // 「这个视频值得接管」的统一判定：够大、没被裁掉、且确实在视口里
  // —— 按钮浮出、Esc 兜底、画中画 三处必须用同一把尺子，
  //    否则会出现「按钮出来了但按 Esc 没反应」这种自相矛盾
  function bigEnough(v) {
    if (!v || !v.isConnected) return false;
    const r = v.getBoundingClientRect();
    if (r.width < CFG.minVideoSide || r.height < CFG.minVideoSide) return false;

    const box = visibleBox(v);
    if (box.area / Math.max(1, innerWidth * innerHeight) >= CFG.minVideoArea) return true;

    // v2.4：大屏 / 高分屏上，一个正常大小的播放器可能只占几个百分点
    // （4K 屏 + 960×540 只有 6%）。面积不够时再看绝对尺寸和宽度占比：
    // 够大就算；带鱼屏 / 宽银幕这种「很宽但不高」的也算。
    return (box.w >= CFG.minReadableWidth && box.h >= CFG.minReadableHeight) ||
           (box.w >= innerWidth * 0.5 && box.h >= 240);
  }

  // v2.5：deepQueryAll 要扫全文档找 Shadow Root，按键时别每次都扫。
  // 500ms 内的结果直接复用；元素是否还连着由 bigEnough 再验一次。
  let videoCacheAt = 0;
  let videoCache = null;

  function allVideos() {
    const now = performance.now();
    if (videoCache && now - videoCacheAt < 500) return videoCache;

    // 普通 DOM 里已经有够大的视频，就不必扫 Shadow DOM
    const light = Array.from(document.querySelectorAll('video'));
    if (light.some((v) => bigEnough(v))) {
      videoCache = light;
      videoCacheAt = now;
      return light;
    }

    const list = deepQueryAll('video');
    videoCache = list;
    videoCacheAt = now;
    return list;
  }

  // 页面上最大的那个视频；不够大就当作「这页没有在看的视频」
  function mainVideo() {
    let best = null;
    let bestArea = 0;
    for (const v of allVideos()) {
      const a = visibleArea(v);
      if (a > bestArea) { bestArea = a; best = v; }
    }
    return bigEnough(best) ? best : null;
  }

  function siteRule() {
    const h = location.hostname;
    return siteRules.find((r) => h === r.host || h.endsWith('.' + r.host)) || null;
  }

  // 当前站点的原生网页全屏按钮（优先可见的那个）
  // allowHidden：只有「已经确认在网页全屏里」时才允许点隐藏的按钮 ——
  // 有些站点进入网页全屏后会把整条控制栏 display:none，按钮还在 DOM 里，.click() 照样能触发
  function nativeBtn(allowHidden) {
    const rule = siteRule();
    if (!rule) return null;
    // 先查普通 DOM（YouTube / B 站这类都在 light DOM），没有才扫 Shadow DOM；
    // 避免每次按 Esc 都在大页面上做一次全量 shadow 遍历
    let btns = Array.from(document.querySelectorAll(rule.webBtn));
    if (!btns.length) btns = deepQueryAll(rule.webBtn);
    const visible = (b) => b.getClientRects().length > 0;

    // v2.3：先找和当前视频同一个播放器里的按钮 —— 页面上同时有主播放器和迷你播放器时，
    // 别把 Esc 点到迷你播放器的影院模式上
    const video = currentVideo();
    if (video) {
      const holder = video.closest('[class*="player" i], [id*="player" i]');
      if (holder) {
        const inside = btns.filter((b) => holder.contains(b) && (visible(b) || allowHidden));
        if (inside.length) return inside[0];
      }
    }

    // v2.2：只认渲染出来的按钮（控制条自动隐藏用的是 opacity，仍然算渲染了）。
    // 以前找不到可见的就退回 btns[0] —— 页面上藏着一个没显示的播放器时（比如首页的预览播放器），
    // 没在看视频也会抢 Esc，与「页面上没有像样的视频就不接管」那条承诺矛盾。
    return btns.find(visible) || (allowHidden ? btns[0] : null) || null;
  }

  // null = 这个站点没有状态检测；true / false = 当前是否在网页全屏里
  function nativeOn() {
    const rule = siteRule();
    if (!rule || typeof rule.isOn !== 'function') return null;
    try { return !!rule.isOn(); } catch (_) { return null; }
  }

  // 按钮现在真的能点吗：在视口里、且没有被别的页面内容盖住。
  // 例：芒果 TV 的控制条要鼠标移上去才滑进播放器，没唤出来时按钮停在页面内容下面，
  // 这时 .click() 不会生效 —— 与其吞掉 Esc 什么也不做，不如让给 CSS 兜底。
  // a 是否包含 b（允许跨开放 Shadow Root 边界）
  function containsAcrossShadow(a, b) {
    if (!a || !b) return false;
    if (a === b || a.contains(b)) return true;
    let root = b.getRootNode();
    while (root && root.host) {
      const host = root.host;
      if (a === host || a.contains(host)) return true;
      root = host.getRootNode();
    }
    return false;
  }

  function clickableNow(btn) {
    const r = btn.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    const cx = Math.max(0, Math.min(innerWidth - 1, r.left + r.width / 2));
    const cy = Math.max(0, Math.min(innerHeight - 1, r.top + r.height / 2));
    let hit = null;
    try { hit = document.elementFromPoint(cx, cy); } catch (_) { return true; }
    if (!hit) return true;
    // 命中的可能是 Shadow DOM 里的按钮本身，也可能是它外层的 host
    if (containsAcrossShadow(hit, btn) || containsAcrossShadow(btn, hit)) return true;
    // 命中的多半是播放器自己的控制条 / 遮罩 / 视频本身
    return !!hit.closest('[class*="player" i], [class*="control" i], [class*="video" i], [class*="media" i]');
  }

  /* ================================================================
     样式注入：优先 constructable stylesheet
     —— adoptedStyleSheets 不受页面 style-src CSP 限制，也能注入 Shadow DOM；
        老浏览器回退 <style>
     ================================================================ */
  const styleRefs = new WeakMap();

  function applyCSS(root, css, marker) {
    if (!root) return;
    const prev = styleRefs.get(root);
    if (prev) {
      if (prev.sheet) {
        if (root.adoptedStyleSheets && Array.prototype.includes.call(root.adoptedStyleSheets, prev.sheet)) return;
      } else if (prev.el && prev.el.isConnected) {
        return;
      }
    }

    if (root.adoptedStyleSheets &&
        typeof CSSStyleSheet === 'function' &&
        typeof CSSStyleSheet.prototype.replaceSync === 'function') {
      try {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(css);
        root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
        styleRefs.set(root, { sheet });
        return;
      } catch (_) { /* 回退 <style> */ }
    }

    const el = document.createElement('style');
    el.textContent = css;
    if (marker) el.setAttribute(marker, '1');
    const container = root.nodeType === 9 ? (document.head || document.documentElement) : root;
    container.appendChild(el);
    styleRefs.set(root, { el });
  }

  // Shadow DOM 里的兜底样式：不含 body 锁（body 在文档里，单独一段）
  const FALLBACK_CSS = `
    .mv-fallback-fs {
      position: fixed !important;
      top: 0 !important;
      left: 0 !important;
      width: 100vw !important;
      height: 100vh !important;
      height: 100dvh !important;
      max-width: none !important;
      max-height: none !important;
      z-index: ${CFG.zIndex} !important;
      background: #000 !important;
      /* 全屏的往往就是 video 自己，不写这一条会按 fill 拉变形（16:9 塞进 16:10 会纵向拉伸） */
      object-fit: contain !important;
      transform: none !important;
    }
    .mv-fallback-fs video {
      object-fit: contain !important;
      width: 100% !important;
      height: 100% !important;
    }
    /* v2.2：除了 transform，filter / contain / will-change / perspective 也会让祖先变成
       position: fixed 的包含块，视频就被困在原来的格子里铺不满 */
    .mv-fallback-ancestor {
      transform: none !important;
      filter: none !important;
      contain: none !important;
      will-change: auto !important;
      perspective: none !important;
      z-index: ${CFG.zIndex - 1} !important;
    }
  `;

  const PAGE_CSS = `
    body.mv-fallback-active { overflow: hidden !important; }
  ` + FALLBACK_CSS;


  /* ================================================================
     UI：按钮条 + 提示气泡，都放进 Shadow DOM
     —— 站点自己的 CSS 再怎么激进也影响不到这里
     ================================================================ */
  const UI_CSS = `
    :host { all: initial; }
    .bar {
      display: flex;
      gap: 8px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", Roboto, sans-serif;
    }
    button {
      all: unset;
      box-sizing: border-box;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 7px 13px;
      border-radius: 7px;
      background: rgba(28, 28, 30, .82);
      color: #fff;
      font-size: 13px;
      line-height: 1;
      cursor: pointer;
      border: 1px solid rgba(255, 255, 255, .18);
      box-shadow: 0 4px 14px rgba(0, 0, 0, .35);
      -webkit-backdrop-filter: blur(10px);
      backdrop-filter: blur(10px);
      transition: background .18s ease, border-color .18s ease, transform .12s ease;
    }
    button:hover { background: rgba(39, 116, 216, .95); border-color: rgba(255, 255, 255, .45); }
    button:active { transform: scale(.97); }
    button:focus-visible { outline: 2px solid #4c9aff; outline-offset: 2px; }
    .ico { font-size: 14px; line-height: 1; }
    /* v2.6：触屏加大点击区 */
    @media (pointer: coarse) {
      button { padding: 11px 15px; font-size: 14px; }
    }
    @media (prefers-reduced-motion: reduce) {
      :host, button { transition: none !important; }
    }
  `;

  const host = document.createElement('div');
  host.id = 'mvfs-ui';
  Object.assign(host.style, {
    position: 'fixed',
    top: '0',
    left: '0',
    zIndex: String(CFG.zIndex),
    opacity: '0',
    visibility: 'hidden',
    transition: 'opacity .22s ease, visibility .22s ease',
    pointerEvents: 'none'
  });

  const root = host.attachShadow({ mode: 'open' });

  // v2.3：不能用 innerHTML。YouTube 等站开了 Trusted Types（require-trusted-types-for 'script'），
  // 往 ShadowRoot 赋 innerHTML 会抛 TypeError。以前这里一抛，整个 IIFE 当场中断，
  // __mvfsLoaded 却已经置 true —— 表现就是「YouTube 上脚本完全没反应，连按钮都不浮」。
  function makeEl(tag, props, ...kids) {
    const n = document.createElement(tag);
    for (const k in props) {
      if (k === 'text') n.textContent = props[k];
      else if (k === 'cls') n.className = props[k];
      else n.setAttribute(k, props[k]);
    }
    n.append(...kids);
    return n;
  }

  const mkBtn = (act, icon, label, title, keys) => makeEl('button', {
    type: 'button', 'data-act': act, title, 'aria-keyshortcuts': keys, 'aria-pressed': 'false'
  }, makeEl('span', { cls: 'ico', 'aria-hidden': 'true', text: icon }), label);

  const bar = makeEl('div', { cls: 'bar' },
    mkBtn('fs', '⛶', '网页全屏', '网页全屏 / 退出（Esc）', 'Escape'),
    mkBtn('pip', '◱', '画中画', '画中画 / 退出（F2）', 'F2'));
  applyCSS(root, UI_CSS, 'data-mvfs');
  root.append(bar);

  const fsBtn = root.querySelector('[data-act="fs"]');
  const pipBtn = root.querySelector('[data-act="pip"]');

  /* ---------------- 提示气泡 ---------------- */
  const toastHost = document.createElement('div');
  toastHost.id = 'mvfs-toast';
  Object.assign(toastHost.style, {
    position: 'fixed',
    left: '50%',
    bottom: '56px',
    transform: 'translateX(-50%) translateY(8px)',
    zIndex: String(CFG.zIndex),
    opacity: '0',
    visibility: 'hidden',
    transition: 'opacity .2s ease, transform .2s ease, visibility .2s ease',
    pointerEvents: 'none'
  });

  const tRoot = toastHost.attachShadow({ mode: 'open' });
  const TOAST_CSS = `
    :host { all: initial; }
    .t {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", Roboto, sans-serif;
      font-size: 13px;
      line-height: 1.35;
      color: #fff;
      background: rgba(28, 28, 30, .88);
      border: 1px solid rgba(255, 255, 255, .16);
      border-radius: 999px;
      padding: 10px 16px;
      box-shadow: 0 6px 20px rgba(0, 0, 0, .4);
      -webkit-backdrop-filter: blur(10px);
      backdrop-filter: blur(10px);
      white-space: normal;
      max-width: min(560px, calc(100vw - 32px));
      text-align: center;
    }
  `;

  // v2.3：同样避开 innerHTML（见上面 makeEl 的说明）
  const toastText = document.createElement('div');
  toastText.className = 't';
  toastText.setAttribute('role', 'status');
  toastText.setAttribute('aria-live', 'polite');
  applyCSS(tRoot, TOAST_CSS, 'data-mvfs');
  tRoot.append(toastText);
  let toastTimer = 0;

  // v2.2：提示是 role="status" 的播报区，读屏也能听到「已进入网页全屏」。
  // 先清空、下一帧再写字 —— 同一段文字连着出现两次时，读屏也会再念一次
  function toast(msg) {
    mountUI();
    toastText.textContent = '';
    requestAnimationFrame(() => { toastText.textContent = msg; });
    toastHost.style.opacity = '1';
    toastHost.style.visibility = 'visible';
    toastHost.style.transform = 'translateX(-50%) translateY(0)';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastHost.style.opacity = '0';
      toastHost.style.visibility = 'hidden';
      toastHost.style.transform = 'translateX(-50%) translateY(8px)';
    }, CFG.toastDuration);
  }

  function mountUI() {
    if (!document.body) return;
    if (!host.isConnected) document.body.appendChild(host);
    if (!toastHost.isConnected) document.body.appendChild(toastHost);
  }

  /* ================================================================
     按钮条定位
     ================================================================ */
  function place(video) {
    const r = video.getBoundingClientRect();
    if (!state.hostWidth) state.hostWidth = host.offsetWidth || 0;
    host.style.top = `${Math.max(10, r.top + 14)}px`;
    host.style.left = `${Math.max(10, r.right - state.hostWidth - 20)}px`;
  }

  function showBar(video) {
    mountUI();
    syncFsLabel();
    place(video);
    host.style.opacity = '1';
    host.style.visibility = 'visible';
    host.style.pointerEvents = 'auto';
    clearTimeout(state.hideTimer);
    state.hideTimer = setTimeout(hideBar, CFG.uiHideDelay);
  }

  function hideBar() {
    host.style.opacity = '0';
    host.style.visibility = 'hidden';
    host.style.pointerEvents = 'none';
  }

  /* ================================================================
     核心动作 1：网页全屏
     ================================================================ */
  // v2.4：兜底状态一律从 DOM 读，不再维护 state.fallback 布尔值。
  // 布尔值会在 SPA 换页 / 站点重渲染后和真实 DOM 脱节：视频被摘掉了，
  // body 上的滚动锁还在，用户不按 Esc 就一直是锁住的。
  // v2.5：兜底元素可能是播放器容器，不一定是 video 本身。
  let fallbackTarget = null;

  function fallbackEl() {
    if (fallbackTarget && fallbackTarget.isConnected &&
        fallbackTarget.classList.contains('mv-fallback-fs')) return fallbackTarget;
    const light = document.querySelector('.mv-fallback-fs');
    if (light) return (fallbackTarget = light);
    fallbackTarget = deepQueryAll('.mv-fallback-fs')[0] || null;
    return fallbackTarget;
  }

  let fallbackWatch = null;
  let fallbackCheckTimer = 0;

  function clearFallback() {
    if (document.body) document.body.classList.remove('mv-fallback-active');
    // 不靠记着「是哪个 video」——SPA 换页可能已经把整个播放器换掉了，
    // 直接按 class 扫一遍（包括 Shadow DOM），永远不会漏掉残留的锁滚动
    deepQueryAll('.mv-fallback-fs').forEach((el) => el.classList.remove('mv-fallback-fs'));
    deepQueryAll('.mv-fallback-ancestor').forEach((el) => el.classList.remove('mv-fallback-ancestor'));
    fallbackTarget = null;
    hideBar();
    if (fallbackWatch) {
      fallbackWatch.disconnect();
      fallbackWatch = null;
    }
    clearTimeout(fallbackCheckTimer);
    fallbackCheckTimer = 0;
  }

  function fallbackAlive(el) {
    if (!el || !el.isConnected || !el.getClientRects().length) return false;
    // 容器还在但 video 被摘掉了，也算失效
    return el.tagName === 'VIDEO' || !!el.querySelector('video');
  }

  // 兜底期间视频被 SPA 换页摘掉 / 隐藏了：自动解锁，不用等用户再按一次 Esc
  function cleanupStaleFallback() {
    if (!document.body || !document.body.classList.contains('mv-fallback-active')) return false;
    if (fallbackAlive(fallbackEl())) return false;
    clearFallback();
    return true;
  }

  function scheduleFallbackCheck() {
    if (!document.body || !document.body.classList.contains('mv-fallback-active')) return;
    if (fallbackCheckTimer) return;
    // DOM 变动可能很频繁，250ms 内只看一次；React 把视频挪走又挪回来也不会误清
    fallbackCheckTimer = setTimeout(() => {
      fallbackCheckTimer = 0;
      cleanupStaleFallback();
    }, 250);
  }

  function watchFallback() {
    if (fallbackWatch || !document.documentElement) return;
    fallbackWatch = new MutationObserver(scheduleFallbackCheck);
    fallbackWatch.observe(document.documentElement, { childList: true, subtree: true });
  }

  // v2.5：优先把「播放器容器」撑满，而不是裸 <video>。
  // 很多站的控制条、弹幕层和 video 是兄弟节点，只搬 video 会把它们留在原位。
  // 只认尺寸和视频基本一致、且 class/id 像播放器（或同尺寸下还有别的子节点）的祖先，
  // 找不到就退回 video。
  function playerBox(video) {
    const vr = video.getBoundingClientRect();
    let candidate = video;
    let mediaHint = null;
    let n = video.parentElement;
    for (let i = 0; n && n !== document.body && i < 6; i++, n = n.parentElement) {
      const r = n.getBoundingClientRect();
      const close = Math.abs(r.width - vr.width) <= Math.max(24, vr.width * 0.15) &&
                    Math.abs(r.height - vr.height) <= Math.max(24, vr.height * 0.15);
      if (!close) break;

      const cls = typeof n.className === 'string' ? n.className : '';
      const id = n.id || '';
      // `player` 是最强信号：mgtv-player-wrap / html5-video-player / vp-player 都靠它；
      // `video` 只当备选 —— kernel-video-element 这种壳也带 video，但控制条在它外面
      if (/player/i.test(cls) || /player/i.test(id)) return n;
      if (!mediaHint && (/video|media|movie|html5/i.test(cls) || /video|media/i.test(id))) {
        mediaHint = n;
      }
      if (candidate === video && n.children.length > 1) candidate = n;
    }
    return mediaHint || candidate;
  }

  // target 所在的 Shadow Root 链（含 document）
  function fallbackRoots(el) {
    const roots = [];
    let root = el.getRootNode();
    while (root) {
      if (root.nodeType === 9) {
        roots.push(document);
        break;
      }
      roots.push(root);
      if (!root.host) break;
      root = root.host.getRootNode();
    }
    return roots;
  }

  // target 的祖先链，跨开放 Shadow Root 边界
  function fallbackAncestors(el) {
    const out = [];
    let n = el.parentElement;
    let root = el.getRootNode();
    for (;;) {
      while (n) {
        if (n !== document.documentElement) out.push(n);
        n = n.parentElement;
      }
      if (!root || !root.host) break;
      const host = root.host;
      if (host === document.documentElement) break;
      out.push(host);
      n = host.parentElement;
      root = host.getRootNode();
    }
    return out;
  }

  function enterFallback(video) {
    const target = CFG.preferContainer ? playerBox(video) : video;
    for (const root of fallbackRoots(target)) {
      applyCSS(root, root.nodeType === 9 ? PAGE_CSS : FALLBACK_CSS, 'data-mvfs');
    }
    for (const p of fallbackAncestors(target)) p.classList.add('mv-fallback-ancestor');
    target.classList.add('mv-fallback-fs');
    fallbackTarget = target;
    document.body.classList.add('mv-fallback-active');
    watchFallback();
  }

  // 返回 true = 这次按键确实做了事（外部才 preventDefault）
  function doWebFullscreenCore() {
    // v2.4：先把「视频已经没了、但滚动锁还在」的残留状态清掉。
    // 清掉了就算这次按键已经做了事，不要再顺手给新视频套一层全屏
    if (cleanupStaleFallback()) {
      toast('已退出网页全屏');
      return true;
    }

    // v2.2：已经在兜底全屏里就先退出 —— 不管视频还在不在。
    // 以前要先找到视频才退：SPA 换页把视频摘掉以后，Esc 找不到视频就放行，
    // body 的滚动锁再也解不开，只能刷新页面
    if (fallbackEl()) {
      clearFallback();
      toast('已退出网页全屏');
      return true;
    }

    // v2.3：先看站点自己有没有宣布「现在就在网页全屏里」。
    // 在的话直接退出；按钮被藏起来也点（allowHidden），实在找不到按钮就把 Esc 让给站点
    // —— 很多站点自己按 Esc 就能退，别用 CSS 兜底再盖一层。
    const on = nativeOn();
    if (on === true) {
      const btn = nativeBtn(true) || genericBtn(currentVideo());
      if (!btn) return false;
      btn.click();
      toast('已退出网页全屏');
      return true;
    }

    // v2.3：没有像样的视频就不接管。以前先点原生按钮、后找视频，
    // 站点首页那种藏在角落里的预览播放器也会被 Esc 点一下
    const video = currentVideo();
    if (!video) return false;

    const btn = nativeBtn(false) || genericBtn(video);
    if (btn && clickableNow(btn)) {
      btn.click();
      // 有状态检测的站点能说准方向；没有的只能报「已切换」
      toast(on === false ? '已进入网页全屏' : '已切换网页全屏');
      return true;
    }

    enterFallback(video);
    toast('已进入网页全屏');
    return true;
  }

  // v2.6：动作结束后同步按钮文案；原生站点的状态可能晚一拍，补一次 120ms 后的同步
  function doWebFullscreen() {
    const handled = doWebFullscreenCore();
    if (handled) {
      syncFsLabel();
      setTimeout(syncFsLabel, 120);
    }
    return handled;
  }

  /* ================================================================
     核心动作 2：画中画
     ================================================================ */
  function setPipLabel(on) {
    pipBtn.replaceChildren(
      makeEl('span', { cls: 'ico', 'aria-hidden': 'true', text: '◱' }),
      on ? '退出画中画' : '画中画'
    );
    pipBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    // v2.2：文案变长，缓存的按钮条宽度作废，否则「退出画中画」会冲出视频右缘
    state.hostWidth = 0;
    if (state.video && host.style.visibility === 'visible') place(state.video);
  }

  // v2.6：网页全屏按钮也跟状态变文案 + aria-pressed
  let fsLabelOn = false;
  function setFsLabel(on) {
    on = !!on;
    fsBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (on === fsLabelOn && fsBtn.textContent) return;
    fsLabelOn = on;
    fsBtn.replaceChildren(
      makeEl('span', { cls: 'ico', 'aria-hidden': 'true', text: '⛶' }),
      on ? '退出网页全屏' : '网页全屏'
    );
    fsBtn.title = on ? '退出网页全屏（Esc）' : '网页全屏（Esc）';
    state.hostWidth = 0;
    if (state.video && host.style.visibility === 'visible') place(state.video);
  }

  // 用 body 上的锁判断兜底，避免为了同步按钮文案去做一次深查询
  function fsIsOn() {
    return !!(document.body && document.body.classList.contains('mv-fallback-active')) ||
           nativeOn() === true;
  }

  function syncFsLabel() {
    setFsLabel(fsIsOn());
  }

  // v2.2：「要不要管」必须**同步**判断。以前整个函数是 async，返回的是 Promise ——
  // 按键处理里的 `if (!doPiP()) return` 永远不成立，于是**任何页面**上的 F2 都被吞掉
  // （Google 表格编辑单元格、在线 IDE / 网盘重命名全部失灵）。现在判断同步做完，
  // 只有真正的画中画请求是异步的。
  function doPiP() {
    if (document.pictureInPictureElement) {
      document.exitPictureInPicture().catch(() => {});
      return true;
    }
    const video = currentVideo();
    if (!video) return false;

    if (!document.pictureInPictureEnabled || video.disablePictureInPicture) {
      toast('这个视频不支持画中画');
      return true;
    }
    enterPiP(video);
    return true;
  }

  // v2.6：把常见的 DOMException 翻译成人话
  function pipErrorText(err) {
    const name = err && err.name;
    if (name === 'NotAllowedError') return '浏览器不允许画中画：先点一下视频，再按 F2';
    if (name === 'NotSupportedError') return '这个视频不支持画中画';
    if (name === 'SecurityError') return '这个视频受版权保护，不能画中画';
    return `进入画中画失败${name ? '：' + name : ''}`;
  }

  // ⚠️ readyState ≥ 1 时 requestPictureInPicture 在第一个 await 之前就同步调用，
  //    仍在按键的用户激活里；别在它前面加 await
  async function enterPiP(video) {
    try {
      if (video.readyState < 1) {
        // 还没开始加载就点，浏览器会直接拒；先试着播一下
        await video.play().catch(() => {});
      }
      await video.requestPictureInPicture();
    } catch (err) {
      toast(pipErrorText(err));
    }
  }

  /* ================================================================
     监听：鼠标停在视频上才浮出按钮
     —— 用 composedPath 才能抓到 Shadow DOM 里的视频；
        节流 80ms，别让每次 mousemove 都触发一次重排
     ================================================================ */
  let lastMove = 0;

  document.addEventListener('mousemove', (e) => {
    if (SITE_DISABLED) return;
    const now = performance.now();
    if (now - lastMove < 80) return;

    const path = e.composedPath();

    // 鼠标停在按钮条自己身上：续命，别让它在你正要点的瞬间消失。
    // 这里用坐标判定而不是 path.includes(host)——document 层的监听拿到的
    // composedPath 里没有 Shadow 内部节点，靠 path 判断会永远失效。
    if (host.style.visibility === 'visible') {
      const b = host.getBoundingClientRect();
      if (e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom) {
        lastMove = now;
        clearTimeout(state.hideTimer);
        state.hideTimer = setTimeout(hideBar, CFG.uiHideDelay);
        return;
      }
    }

    const video = path.find((el) => el.tagName === 'VIDEO');
    if (!video || !bigEnough(video)) return;

    lastMove = now;
    state.video = video;
    showBar(video);
  }, { passive: true });

  // v2.6：触屏 / 触控笔没有 mousemove，点一下视频也把按钮条唤出来
  document.addEventListener('pointerdown', (e) => {
    if (SITE_DISABLED || e.pointerType === 'mouse') return;
    const video = e.composedPath().find((el) => el.tagName === 'VIDEO');
    if (!video || !bigEnough(video)) return;
    state.video = video;
    showBar(video);
  }, { passive: true });

  // 滚动 / 缩放时按钮会跟丢，重新贴一次（不重置自动隐藏的计时）
  addEventListener('scroll', () => {
    if (state.video && host.style.visibility === 'visible') place(state.video);
  }, { passive: true });

  addEventListener('resize', () => {
    state.hostWidth = 0;
    if (state.video && host.style.visibility === 'visible') place(state.video);
  }, { passive: true });

  // v2.4：SPA 换页时浏览器不会触发 load / DOMContentLoaded，但会触发 popstate。
  // pushState 换页没有事件，交给兜底期间挂上的 MutationObserver 处理。
  addEventListener('popstate', scheduleFallbackCheck);

  /* ================================================================
     监听：快捷键
     ================================================================ */
  function swallow(e) {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  }

  // Esc 专用的判断顺序（v2.2）：
  //   兜底全屏中：只有顶层弹层（模态 <dialog> / popover，盖在视频之上看得见）开着时让给它，否则退出全屏；
  //   其余时候：页面上开着任何弹层 / 菜单就让给站点，否则才进网页全屏
  function escAction() {
    if (fallbackEl() || (document.body && document.body.classList.contains('mv-fallback-active'))) {
      if (topLayerOpen()) return false;
      return doWebFullscreen();
    }
    if (overlayOpen()) return false;
    return doWebFullscreen();
  }

  addEventListener('keydown', (e) => {
    const isEsc = e.key === 'Escape' || e.key === 'Esc' || e.keyCode === 27;
    const isF2 = e.key === 'F2' || e.keyCode === 113;
    if (!isEsc && !isF2) return;
    if (SITE_DISABLED) return;

    // v2.2：带修饰键（⌘Esc、Ctrl+F2 …）是别的快捷键；输入法组字时 Esc 是「取消组字」
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (e.isComposing || e.keyCode === 229) return;

    // v2.2：长按时的自动重复。第一下是脚本处理的，后面的就吞掉 —— 否则会反复进出全屏，
    // 或者漏给站点、让站点自己的 Esc 把刚进的网页全屏又退掉；第一下不是脚本的，就原样放行
    if (e.repeat) {
      if (state.ownKey === e.key) swallow(e);
      return;
    }
    state.ownKey = null;

    // 在输入框 / 可编辑区域里：完全不插手，Esc 交给站点自己处理
    // （以前这里是「blur 掉输入框再吞掉按键」，会在写评论时莫名其妙丢失焦点）
    if (isTyping(deepActive())) return;

    let handled;
    if (isEsc) {
      // 系统级全屏（F11 / video.requestFullscreen）交给浏览器自己退
      if (document.fullscreenElement) return;
      // 开着弹层、没有原生按钮、页面上也没有像样的视频 → 完全不插手，让站点自己处理 Esc
      handled = escAction();
    } else {
      handled = doPiP();
    }
    if (!handled) return;

    state.ownKey = e.key;
    swallow(e);
  }, { capture: true });

  /* ================================================================
     监听：画中画状态 → 按钮文案跟着变
     ================================================================ */
  document.addEventListener('enterpictureinpicture', () => {
    setPipLabel(true);
    // v2.4：画中画和 CSS 兜底互斥。兜底中的 <video> 是 fixed 满屏 + 锁滚动，
    // 进 PiP 后页面会留下一块黑底和滚动锁；站点自己触发的 PiP 也一并处理。
    clearFallback();
  });
  document.addEventListener('leavepictureinpicture', () => setPipLabel(false));

  /* ================================================================
     监听：进/出系统全屏时把按钮收起来
     ================================================================ */
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) hideBar();
  });

  /* ================================================================
     启动
     —— 故意「什么都不做」：UI 和样式都在第一次真正用到时才插进来。
        绝大多数页面没有视频，不该白塞两个 div + 一段 style 进去。
     ================================================================ */

  // 点按钮（Shadow DOM 内的事件不会冒泡到页面，得在这里接）
  fsBtn.addEventListener('click', () => doWebFullscreen());
  pipBtn.addEventListener('click', () => doPiP());

  // v2.5：初始化全部完成后再置位。以前在开头就置 true，
  // 任何初始化异常（比如 2.2 的 Trusted Types）都会让脚本永久静默，连重试机会都没有。
  window.__mvfsLoaded = true;
})();
