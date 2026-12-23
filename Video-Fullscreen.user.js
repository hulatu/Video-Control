// ==UserScript==
// @name         视频快捷键控制台
// @namespace    https://github.com/hulatu/Video-Fullscreen
// @version      2.9.1
// @description  按 Esc 一键网页全屏（优先触发 B站 / YouTube / 斗鱼 / 虎牙 / 腾讯视频 / 爱奇艺 / Twitch / 西瓜视频 的原生按钮，其他站点再按 aria / title 里的「网页全屏 / 影院模式」找按钮，最后才走 CSS 兜底），按 F2 无边框画中画；鼠标移到视频上会在右上角浮出按钮，可调播放速度并固定速度；支持 YouTube 风格播放快捷键（空格/K、J/L、方向键、M、0-9、,/.、Shift+,/. 调速）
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

  /* ======================== 可调项 ======================== */
  const CFG = {
    uiHideDelay:  2500,   // 鼠标离开视频后多久收起按钮（ms）
    minVideoArea: 0.15,   // 视频至少要占视口 15% 才认作「在看视频」，防止误伤页面上小广告视频
    minVideoSide: 150,    // 视频任一边小于这个值就不算（px）
    minReadableWidth: 640,   // 面积不够时，绝对尺寸达到这组值也算「在看视频」
    minReadableHeight: 360,
    toastDuration: 2200,     // 提示条停留时长（ms）
    preferContainer: true,   // 兜底优先搬播放器容器；复杂播放器（如芒果 TV）可设 false
    disabledHosts: [],       // 这些域上完全不接管（支持子域）
    speeds:       [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3], // 速度面板预设
    rememberSpeed: true,     // 固定速度按站点记住（localStorage）
    shortcuts:    true,      // YouTube 风格播放快捷键，不需要设 false
    frameStep:    1 / 30,    // 逐帧步长（秒）；拿不到帧率，按 30fps 估算
    zIndex:       2147483000 // 不用 2147483647，给站点自己的弹层留一格
  };

  const SITE_DISABLED = CFG.disabledHosts.some((host) => {
    const h = location.hostname;
    return !!host && (h === host || h.endsWith('.' + host));
  });

  /* ======================== 站点规则 ========================
     加新站点照着写 { host, webBtn, isOn? }：host 匹配域名后缀，webBtn 可逗号分隔多个选择器，
     isOn 可选，返回当前是否处于网页全屏（用于提示方向、以及按钮被藏起来时仍能退出） */
  const siteRules = [
    {
      host: 'bilibili.com',
      // 普通视频 / 番剧 / 直播 三种播放器
      webBtn: '.bpx-player-ctrl-web, .squirtle-video-pagefullscreen, .bilibili-live-player-video-controller-web-fullscreen-btn-span',
      isOn: () => document.body.classList.contains('webscreen-fix') ||
                  !!document.querySelector('.bpx-player-ctrl-web.bpx-state-entered')
    },
    {
      host: 'youtube.com',
      webBtn: '.ytp-size-button',                                  // 影院模式
      isOn: () => !!document.querySelector('ytd-watch-flexy[theater]')
    },
    {
      host: 'twitch.tv',
      // 现版直播页没有 data-a-target，靠下面 genericBtn 按 aria-label 自动匹配
      webBtn: 'button[data-a-target="player-theatre-mode-button"]',
      isOn: () => !!document.querySelector('.persistent-player--theatre, .channel-root__scroll-area--theatre-mode')
    },
    {
      host: 'ixigua.com',
      webBtn: '.xgplayer-cssfullscreen',
      isOn: () => !!document.querySelector('.xgplayer-is-cssfullscreen')
    },
    { host: 'douyu.com',   webBtn: 'div[title="网页全屏"], .layout-Player-toolbar-webFull' },
    { host: 'huya.com',    webBtn: '.player-fullpage-btn' },
    { host: 'v.qq.com',    webBtn: '.txp_btn_fake' },
    { host: 'iqiyi.com',   webBtn: '.iqp-btn-webscreen' }
  ];

  /* ---------------- 通用匹配：按标签 / class 找「网页全屏 / 影院模式」按钮 ----------------
     ⚠️ 不认单独的「全屏」—— 那是真全屏，不是网页全屏 */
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

  // `webfullscreenBtn` 算按钮，`theatre-mode` 这种状态容器不算（否则会点到整个播放器）
  function looksLikeWebFs(el) {
    if (WEB_FS_LABEL.test(labelOf(el))) return true;
    const cls = typeof el.className === 'string' ? el.className : '';
    // 只排除纯状态容器；带 active 的按钮仍然是按钮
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

  // 文档 + 所有开放的 Shadow Root 一起查（querySelectorAll 不穿透 shadow 边界）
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
    // 先看当前视频所在的播放器，避免多播放器页面点到旁边那个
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

  /* ======================== 状态 ======================== */
  const state = {
    video: null,        // 最近一次鼠标停留的视频
    hideTimer: 0,
    hostWidth: 0,       // 缓存按钮条宽度，避免每次 mousemove 都读 offsetWidth（会强制重排）
    ownKey: null        // 上一次按下（非自动重复）的键是否由脚本处理了
  };

  // UI 是懒创建的（第一次真正用到按钮条 / 提示条时才建），这里统一判断按钮条是否可见
  const barVisible = () => !!host && host.style.visibility === 'visible';

  // 优先用鼠标停过的那个；它可能已经被 SPA 换页摘掉了，那就重新找
  function currentVideo() {
    return bigEnough(state.video) ? state.video : mainVideo();
  }

  /* ======================== 播放速度 + 固定速度 ========================
     固定后，站点重置速度 / 换源 / 新视频播放都会立刻改回选定速度；按站点记在 localStorage */
  const SPEED_KEY = 'mvfs:speed:v1';
  const SPEED_MIN = 0.25;
  const SPEED_MAX = 4;

  const clampRate = (r) => {
    r = Number(r);
    if (!Number.isFinite(r)) return 1;
    return Math.min(SPEED_MAX, Math.max(SPEED_MIN, r));
  };

  // 1.5× / 0.75× / 1×（最多两位小数，去掉多余的 0）
  const fmtRate = (r) => `${Math.round(clampRate(r) * 100) / 100}×`;

  function loadSpeedPref() {
    if (!CFG.rememberSpeed) return null;
    try {
      const raw = localStorage.getItem(SPEED_KEY);
      if (!raw) return null;
      const o = JSON.parse(raw);
      if (!o || typeof o !== 'object' || !o.locked) return null;
      return { rate: clampRate(o.rate), locked: true };
    } catch (_) { return null; }
  }

  function saveSpeedPref() {
    if (!CFG.rememberSpeed) return;
    try {
      localStorage.setItem(SPEED_KEY, JSON.stringify({ rate: speed.rate, locked: speed.locked }));
    } catch (_) {}
  }

  const speed = SITE_DISABLED ? { rate: 1, locked: false } : (loadSpeedPref() || { rate: 1, locked: false });
  let speedPanelOpen = false;
  let lastDeepEnforce = 0;

  const watchedVideos = new WeakSet();
  const VIDEO_EVENTS = ['ratechange', 'play', 'playing', 'loadedmetadata', 'loadstart', 'emptied'];
  const rateGuard = new WeakMap();

  function applyRate(video, rate) {
    if (!video || video.tagName !== 'VIDEO') return;
    try { video.defaultPlaybackRate = rate; } catch (_) {}
    try { video.playbackRate = rate; } catch (_) {}
  }

  // 拉回目标速度；站点若在 ratechange 里反复抢，一秒内最多纠正 30 次
  function enforceRate(video) {
    if (!speed.locked || !video || video.tagName !== 'VIDEO') return;
    if (Math.abs(video.playbackRate - speed.rate) < 0.001) return;
    const now = performance.now();
    let g = rateGuard.get(video);
    if (!g || now - g.t > 1000) g = { t: now, n: 0 };
    if (g.n >= 30) return;
    g.n++;
    rateGuard.set(video, g);
    applyRate(video, speed.rate);
  }

  // Shadow DOM 里的媒体事件不会传到 document，直接挂在 video 上
  function watchVideo(video) {
    if (!video || video.tagName !== 'VIDEO' || watchedVideos.has(video)) return;
    watchedVideos.add(video);
    for (const ev of VIDEO_EVENTS) {
      video.addEventListener(ev, () => {
        if (speed.locked) enforceRate(video);
        if (video === state.video && barVisible()) syncSpeedUI(video);
      });
    }
  }

  function enforceAllVideos() {
    if (!speed.locked) return;
    let list = [];
    try { list = deepQueryAll('video'); } catch (_) {}
    for (const v of list) {
      watchVideo(v);
      enforceRate(v);
    }
  }

  // 媒体事件监听也是懒挂的：不在速度/快捷键上折腾的页面，一个媒体监听都不装
  let mediaWatching = false;

  function onMediaEvent(e) {
    const t = e.target;
    if (!t || t.nodeType !== 1) return;
    if (t.tagName === 'VIDEO') {
      if (speed.locked) {
        watchVideo(t);
        enforceRate(t);
      }
      if (t === state.video && barVisible()) syncSpeedUI(t);
    } else if (speed.locked && t.shadowRoot) {
      // e.target 被重定向成 Shadow host：节流扫一次里面的视频
      const now = performance.now();
      if (now - lastDeepEnforce > 250) {
        lastDeepEnforce = now;
        enforceAllVideos();
      }
    }
  }

  function ensureMediaWatch() {
    if (mediaWatching || SITE_DISABLED) return;
    mediaWatching = true;
    for (const ev of VIDEO_EVENTS) document.addEventListener(ev, onMediaEvent, true);
  }

  function syncSpeedUI(video) {
    if (!speedBtn) return;
    const v = video || currentVideo();
    let rate = speed.rate;
    if (!speed.locked && v && Number.isFinite(v.playbackRate) && v.playbackRate > 0) rate = v.playbackRate;

    speedTxt.textContent = fmtRate(rate);
    setIcon(speedIco, speed.locked ? 'lock' : 'speed');
    speedBtn.dataset.locked = speed.locked ? 'true' : 'false';
    speedBtn.setAttribute('aria-expanded', speedPanelOpen ? 'true' : 'false');
    speedBtn.title = speed.locked
      ? `播放速度 ${fmtRate(rate)}（已固定，点击修改）`
      : `播放速度 ${fmtRate(rate)}（点击修改）`;

    for (const chip of speedChips) {
      const on = Math.abs(Number(chip.dataset.rate) - rate) < 0.001;
      chip.classList.toggle('on', on);
      chip.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    lockBtn.setAttribute('aria-pressed', speed.locked ? 'true' : 'false');
    setIcon(lockIco, speed.locked ? 'lock' : 'unlock');
    lockTxt.textContent = speed.locked ? '已固定' : '固定速度';

    refreshBarWidth();
  }

  function setSpeed(rate) {
    rate = clampRate(rate);
    speed.rate = rate;
    const video = currentVideo();
    if (video) applyRate(video, rate);
    if (speed.locked) {
      saveSpeedPref();
      enforceAllVideos();
    }
    if (host) syncSpeedUI(video);
    toast(speed.locked ? `已固定速度 ${fmtRate(rate)}` : `播放速度 ${fmtRate(rate)}`);
  }

  function toggleSpeedLock() {
    speed.locked = !speed.locked;
    if (speed.locked) {
      ensureMediaWatch();
      const video = currentVideo();
      // 以当前画面上的实际速度为准（可能刚被站点自己的菜单改过）
      if (video && Number.isFinite(video.playbackRate) && video.playbackRate > 0) {
        speed.rate = clampRate(video.playbackRate);
      }
      enforceAllVideos();
    }
    saveSpeedPref();
    syncSpeedUI(currentVideo());
    toast(speed.locked ? `已固定速度 ${fmtRate(speed.rate)}` : '已取消固定速度');
  }

  function positionSpeedPanel() {
    if (!speedPanelOpen) return;
    speedPanel.classList.remove('up');
    speedPanel.style.left = '';
    speedPanel.style.right = '';
    const hr = host.getBoundingClientRect();
    const pr = speedPanel.getBoundingClientRect();
    // 下面放不下、上面有空间，就往上弹
    if (hr.bottom + 6 + pr.height > innerHeight - 8 && hr.top - 6 - pr.height > 8) {
      speedPanel.classList.add('up');
    }
    // 靠近视口左侧时，右对齐会冲出屏幕，改成左对齐
    if (hr.right - pr.width < 8) {
      speedPanel.style.right = 'auto';
      speedPanel.style.left = '0';
    }
  }

  function openSpeedPanel() {
    speedPanelOpen = true;
    speedPanel.classList.add('open');
    syncSpeedUI(currentVideo());
    positionSpeedPanel();
    // 面板开着时不自动收起，等用户选完 / 点外面 / 按 Esc
    clearTimeout(state.hideTimer);
  }

  function closeSpeedPanel(scheduleHide) {
    if (!speedPanelOpen) return;
    speedPanelOpen = false;
    speedPanel.classList.remove('open', 'up');
    speedPanel.style.left = '';
    speedPanel.style.right = '';
    speedBtn.setAttribute('aria-expanded', 'false');
    if (scheduleHide && barVisible()) {
      clearTimeout(state.hideTimer);
      state.hideTimer = setTimeout(hideBar, CFG.uiHideDelay);
    }
  }

  /* ======================== YouTube 风格播放快捷键 ========================
     只在页面有「像样的视频」时接管；输入框、组字、弹层菜单、Ctrl/⌘/Alt 组合键放行 */
  const INTERACTIVE_SEL = 'button, a[href], summary, input, select, textarea, [role="button"], [role="link"], [role="menuitem"], [role="checkbox"], [role="radio"], [role="switch"], [role="option"], [role="tab"], [contenteditable=""], [contenteditable="true"]';

  function isInteractive(el, video) {
    if (!el || typeof el.closest !== 'function') return false;
    const hit = el.closest(INTERACTIVE_SEL);
    if (!hit) return false;
    // 播放器外壳常标成 role="button" 来接点击（YouTube Shorts 的 #player-container 就是），
    // 它包着正在播放的视频，不是普通控件：空格仍该控制播放
    if (video && hit.contains(video)) return false;
    return true;
  }

  function togglePlay(video) {
    if (video.paused || video.ended) {
      toast('播放');
      const p = video.play();
      if (p && typeof p.catch === 'function') p.catch(() => toast('这个视频没法播放'));
    } else {
      video.pause();
      toast('已暂停');
    }
  }

  function seekBy(video, delta, label) {
    let target = (video.currentTime || 0) + delta;
    const d = video.duration;
    if (Number.isFinite(d) && d > 0) target = Math.min(d, Math.max(0, target));
    else target = Math.max(0, target);
    try { video.currentTime = target; } catch (_) { return false; }
    toast(label);
    return true;
  }

  function seekPercent(video, pct) {
    const d = video.duration;
    if (!Number.isFinite(d) || d <= 0) return false;
    try { video.currentTime = d * pct; } catch (_) { return false; }
    toast(`跳转到 ${Math.round(pct * 100)}%`);
    return true;
  }

  function changeVolume(video, delta) {
    const next = Math.round(Math.min(1, Math.max(0, video.volume + delta)) * 100) / 100;
    try { video.volume = next; } catch (_) { return; }
    if (delta > 0 && video.muted) video.muted = false;
    toast(`音量 ${Math.round(next * 100)}%`);
  }

  function toggleMute(video) {
    video.muted = !video.muted;
    toast(video.muted ? '已静音' : '取消静音');
  }

  function stepFrame(video, dir) {
    const step = CFG.frameStep > 0 ? CFG.frameStep : 1 / 30;
    const target = Math.max(0, (video.currentTime || 0) + dir * step);
    try { video.currentTime = target; } catch (_) { return false; }
    toast(dir < 0 ? '上一帧' : '下一帧');
    return true;
  }

  // Shift+,/. 在 CFG.speeds 里降 / 升一档；固定速度开着时改的是固定目标
  function stepSpeed(video, dir) {
    const presets = (CFG.speeds && CFG.speeds.length ? CFG.speeds : [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3])
      .map(clampRate).sort((a, b) => a - b);
    const cur = speed.locked
      ? speed.rate
      : (Number.isFinite(video.playbackRate) && video.playbackRate > 0 ? video.playbackRate : speed.rate);
    let next;
    if (dir > 0) {
      next = presets.find((r) => r > cur + 0.001);
      if (next === undefined) next = presets[presets.length - 1];
    } else {
      next = [...presets].reverse().find((r) => r < cur - 0.001);
      if (next === undefined) next = presets[0];
    }
    setSpeed(next);
  }

  function showShortcutHelp() {
    toast('空格 / K 播放暂停 · J / L ±10 秒 · ← / → ±5 秒\n↑ / ↓ 音量 · M 静音 · 0–9 跳到百分比\n, / . 逐帧（暂停时） · Shift + , / . 调速');
  }

  // 返回 true = 这个键脚本处理了（调用方 preventDefault + 吞掉）
  function doVideoShortcut(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const video = currentVideo();
    if (!video) return false;

    const key = e.key;
    const code = e.code || '';
    const lower = key.length === 1 ? key.toLowerCase() : key;
    const isComma = code === 'Comma' || key === ',' || key === '<';
    const isPeriod = code === 'Period' || key === '.' || key === '>';

    if (e.shiftKey) {
      if (isComma) { stepSpeed(video, -1); return true; }
      if (isPeriod) { stepSpeed(video, 1); return true; }
      if (key === '?') { showShortcutHelp(); return true; }
      return false;
    }

    if (lower === ' ' || code === 'Space' || lower === 'k') {
      // 焦点在按钮 / 链接 / 复选框上时，空格应该激活那个控件，不该抢来播放
      if ((lower === ' ' || code === 'Space') && isInteractive(deepActive(), video)) return false;
      togglePlay(video);
      return true;
    }
    if (lower === 'j') { seekBy(video, -10, '快退 10 秒'); return true; }
    if (lower === 'l') { seekBy(video, 10, '快进 10 秒'); return true; }
    if (key === 'ArrowLeft') { seekBy(video, -5, '快退 5 秒'); return true; }
    if (key === 'ArrowRight') { seekBy(video, 5, '快进 5 秒'); return true; }
    if (key === 'ArrowUp') { changeVolume(video, 0.05); return true; }
    if (key === 'ArrowDown') { changeVolume(video, -0.05); return true; }
    if (lower === 'm') { toggleMute(video); return true; }
    if (key.length === 1 && key >= '0' && key <= '9') {
      return seekPercent(video, Number(key) / 10);
    }
    if (isComma || isPeriod) {
      if (!video.paused) return false;
      return stepFrame(video, isComma ? -1 : 1);
    }
    return false;
  }

  /* ======================== 工具 ======================== */
  // 焦点在 Shadow DOM 里时，activeElement 只是宿主，要一层层钻进去
  function deepActive() {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    return a;
  }

  // 「正在打字」：文本类 <input>、<textarea>、<select>、可编辑区域；按钮/滑块类 <input> 不算
  const NON_TEXT_INPUT = /^(button|checkbox|radio|range|submit|reset|image|color|file)$/i;
  const isTyping = (el) => !!el && (
    (el.tagName === 'INPUT' && !NON_TEXT_INPUT.test(el.type || '')) ||
    el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
  );

  /* ---------------- 页面上开着的弹层：Esc 应该先关它们 ---------------- */
  function shown(el) {
    if (!el || !el.getClientRects().length) return false;
    // checkVisibility 会连祖先的 opacity / visibility 一起看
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

  // Shadow host 被隐藏 / aria-hidden / inert 时，里面的东西也不算「开着」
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

  // 弹层专用「可见」：排除 aria-hidden / inert。
  // ⚠️ 不能放进 shown()：Twitch 控制条包在 aria-hidden 容器里，按钮本身仍可点
  function overlayShown(el) {
    return !!el && !el.closest('[aria-hidden="true"], [inert]') && !hostHidden(el) && shown(el);
  }

  function anyShown(sel) {
    try {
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

  // 页面上有「Esc 应该先关它」的东西。
  // ⚠️ role=dialog/menu 只在焦点在里面时才算（cookie 横幅也常标 role=dialog 并一直挂着）
  function overlayOpen() {
    if (topLayerOpen()) return true;
    if (anyShown('dialog[open], [aria-modal="true"], [role="alertdialog"]')) return true;
    const a = deepActive();
    // 脚本自己的按钮条 / 速度面板不算站点弹层
    const own = !!a && !!host && !!host.shadowRoot && host.shadowRoot.contains(a);
    if (a && a !== document.body && a.closest && !own) {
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

  // 「这个视频值得接管」的统一判定：够大、没被裁掉、且在视口里（三处共用）
  function bigEnough(v) {
    if (!v || !v.isConnected) return false;
    const r = v.getBoundingClientRect();
    if (r.width < CFG.minVideoSide || r.height < CFG.minVideoSide) return false;

    const box = visibleBox(v);
    if (box.area / Math.max(1, innerWidth * innerHeight) >= CFG.minVideoArea) return true;

    // 大屏上 15% 面积可能只是小播放器，再看绝对尺寸和宽度占比
    return (box.w >= CFG.minReadableWidth && box.h >= CFG.minReadableHeight) ||
           (box.w >= innerWidth * 0.5 && box.h >= 240);
  }

  // deepQueryAll 要扫全文档找 Shadow Root，500ms 内缓存复用
  let videoCacheAt = 0;
  let videoCache = null;

  function allVideos() {
    const now = performance.now();
    if (videoCache && now - videoCacheAt < 500) return videoCache;

    // 普通 DOM 里已经有够大的视频，就不必扫 Shadow DOM
    const light = Array.from(document.querySelectorAll('video'));
    if (light.some((v) => bigEnough(v))) {
      if (speed.locked) light.forEach(watchVideo);
      videoCache = light;
      videoCacheAt = now;
      return light;
    }

    const list = deepQueryAll('video');
    if (speed.locked) list.forEach(watchVideo);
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

  // 当前站点的原生网页全屏按钮（优先可见的）；allowHidden 用于已确认在全屏里时点被藏起的按钮
  function nativeBtn(allowHidden) {
    const rule = siteRule();
    if (!rule) return null;
    // 先查普通 DOM，没有才扫 Shadow DOM
    let btns = Array.from(document.querySelectorAll(rule.webBtn));
    if (!btns.length) btns = deepQueryAll(rule.webBtn);
    const visible = (b) => b.getClientRects().length > 0;

    // 优先当前视频所在播放器里的按钮（页面可能同时有迷你播放器）
    const video = currentVideo();
    if (video) {
      const holder = video.closest('[class*="player" i], [id*="player" i]');
      if (holder) {
        const inside = btns.filter((b) => holder.contains(b) && (visible(b) || allowHidden));
        if (inside.length) return inside[0];
      }
    }

    // 只认渲染出来的按钮（控制条自动隐藏用 opacity，仍算渲染）
    return btns.find(visible) || (allowHidden ? btns[0] : null) || null;
  }

  // null = 这个站点没有状态检测；true / false = 当前是否在网页全屏里
  function nativeOn() {
    const rule = siteRule();
    if (!rule || typeof rule.isOn !== 'function') return null;
    try { return !!rule.isOn(); } catch (_) { return null; }
  }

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

  // 按钮真的能点吗：在视口里且没被别的页面内容盖住；被盖住就让给 CSS 兜底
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

  // 样式注入：优先 adoptedStyleSheets（不受 CSP style-src 限制），老浏览器回退 <style>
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
    /* filter / contain / will-change / perspective 也会让祖先成为 fixed 的包含块 */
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
     UI：按钮条 + 速度面板 + 提示气泡，全部放进 Shadow DOM
     —— 站点样式影响不到这里；UI 懒创建，没用到按钮条/提示条的页面零 DOM 开销
     ================================================================ */
  const UI_CSS = `
    :host {
      all: initial;
      --font: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", Roboto, sans-serif;
      --bg: rgba(18, 18, 22, .82);
      --line: rgba(255, 255, 255, .14);
      --accent: #3b82f6;
    }
    .bar {
      display: flex;
      align-items: center;
      gap: 2px;
      padding: 3px;
      border-radius: 11px;
      background: var(--bg);
      border: 1px solid var(--line);
      box-shadow: 0 6px 22px rgba(0, 0, 0, .35), inset 0 1px 0 rgba(255, 255, 255, .06);
      -webkit-backdrop-filter: blur(14px) saturate(1.25);
      backdrop-filter: blur(14px) saturate(1.25);
      font-family: var(--font);
    }
    .btn {
      all: unset;
      box-sizing: border-box;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 7px 10px;
      border-radius: 8px;
      color: rgba(255, 255, 255, .92);
      font-size: 12.5px;
      line-height: 1;
      white-space: nowrap;
      cursor: pointer;
      transition: background .16s ease, color .16s ease, transform .12s ease;
    }
    .btn:hover { background: rgba(255, 255, 255, .12); color: #fff; }
    .btn:active { transform: scale(.96); }
    .btn:focus-visible { outline: 2px solid #60a5fa; outline-offset: 1px; }
    .btn[aria-pressed="true"],
    .speed-btn[data-locked="true"] { background: var(--accent); color: #fff; }
    .btn[aria-pressed="true"]:hover,
    .speed-btn[data-locked="true"]:hover { background: #2f74e0; }
    .ico { width: 15px; height: 15px; flex: none; display: block; }
    .panel {
      display: none;
      position: absolute;
      top: calc(100% + 6px);
      right: 0;
      box-sizing: border-box;
      width: 228px;
      padding: 9px;
      border-radius: 12px;
      background: rgba(18, 18, 22, .9);
      border: 1px solid var(--line);
      box-shadow: 0 10px 28px rgba(0, 0, 0, .4), inset 0 1px 0 rgba(255, 255, 255, .06);
      -webkit-backdrop-filter: blur(14px) saturate(1.25);
      backdrop-filter: blur(14px) saturate(1.25);
      color: #fff;
      font-family: var(--font);
    }
    .panel.open { display: block; animation: mvfs-pop .14s ease; }
    .panel.up { top: auto; bottom: calc(100% + 6px); animation-name: mvfs-pop-up; }
    @keyframes mvfs-pop { from { opacity: 0; transform: translateY(-4px) scale(.98); } }
    @keyframes mvfs-pop-up { from { opacity: 0; transform: translateY(4px) scale(.98); } }
    .panel-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin: 0 1px 7px 2px;
    }
    .panel-title {
      font-size: 11px;
      line-height: 1;
      color: rgba(255, 255, 255, .55);
      letter-spacing: .03em;
    }
    .speeds {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 6px;
    }
    .panel .chip,
    .panel .lock-btn {
      all: unset;
      box-sizing: border-box;
      border-radius: 7px;
      background: rgba(255, 255, 255, .07);
      color: rgba(255, 255, 255, .92);
      line-height: 1;
      cursor: pointer;
      font-variant-numeric: tabular-nums;
      transition: background .15s ease, color .15s ease, transform .12s ease;
    }
    .panel .chip {
      display: block;
      width: 100%;
      padding: 7px 0;
      font-size: 12px;
      text-align: center;
    }
    .panel .lock-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 5px 8px;
      font-size: 11px;
    }
    .panel .lock-btn .ico { width: 12px; height: 12px; }
    .panel .chip:hover,
    .panel .lock-btn:hover { background: rgba(255, 255, 255, .15); color: #fff; }
    .panel .chip.on,
    .panel .lock-btn[aria-pressed="true"] { background: var(--accent); color: #fff; }
    .panel .chip:active,
    .panel .lock-btn:active { transform: scale(.96); }
    .panel .chip:focus-visible,
    .panel .lock-btn:focus-visible { outline: 2px solid #60a5fa; outline-offset: 1px; }
    @media (pointer: coarse) {
      .btn { padding: 10px 13px; font-size: 14px; }
      .panel .chip { padding: 10px 0; font-size: 13px; }
      .panel .lock-btn { padding: 8px 10px; font-size: 12px; }
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation: none !important; transition: none !important; }
    }
  `;

  const TOAST_CSS = `
    :host { all: initial; }
    .t {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", Roboto, sans-serif;
      font-size: 12.5px;
      line-height: 1.45;
      color: #fff;
      background: rgba(18, 18, 22, .88);
      border: 1px solid rgba(255, 255, 255, .14);
      border-radius: 12px;
      padding: 9px 15px;
      box-shadow: 0 8px 26px rgba(0, 0, 0, .35), inset 0 1px 0 rgba(255, 255, 255, .06);
      -webkit-backdrop-filter: blur(14px) saturate(1.2);
      backdrop-filter: blur(14px) saturate(1.2);
      white-space: normal;
      max-width: min(560px, calc(100vw - 32px));
      text-align: center;
      letter-spacing: .01em;
    }
  `;

  /* ---------------- 图标：内联 SVG，不依赖站点 / 系统 emoji 字体 ---------------- */
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ICONS = {
    fs: 'M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3',
    fsExit: 'M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3',
    pip: ['M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M13 13h5v4h-5z'],
    speed: ['M4.9 17.5a8.5 8.5 0 1 1 14.2 0', 'M12 13l3-3'],
    lock: ['M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z', 'M8 11V7a4 4 0 0 1 8 0v4'],
    unlock: ['M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z', 'M8 11V7a4 4 0 0 1 7.5-2']
  };

  function setIcon(svg, name) {
    const ds = [].concat(ICONS[name] || ICONS.speed);
    svg.replaceChildren(...ds.map((d) => {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      return p;
    }));
  }

  function icon(name) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'ico');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    setIcon(svg, name);
    return svg;
  }

  // v2.3：不能用 innerHTML。YouTube 等站开了 Trusted Types，往 ShadowRoot 赋 innerHTML 会抛 TypeError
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

  /* ---------------- UI 引用（懒创建） ---------------- */
  let host = null;
  let fsBtn, fsIco, fsTxt, pipBtn, pipTxt;
  let speedBtn, speedIco, speedTxt, speedPanel, speedChips = [], lockBtn, lockIco, lockTxt;
  let toastHost = null, toastText = null, toastTimer = 0;
  let pipOn = false;
  let fsLabelOn = false;

  function buildUI() {
    if (host) return;

    host = document.createElement('div');
    host.id = 'mvfs-ui';
    host.style.cssText = `position:fixed;left:0;top:0;z-index:${CFG.zIndex};opacity:0;visibility:hidden;pointer-events:none;transition:opacity .2s ease,visibility .2s ease`;
    const root = host.attachShadow({ mode: 'open' });

    fsBtn = makeEl('button', {
      type: 'button', cls: 'btn', 'data-act': 'fs',
      title: '网页全屏 / 退出（Esc）', 'aria-keyshortcuts': 'Escape', 'aria-pressed': 'false'
    }, fsIco = icon('fs'), fsTxt = makeEl('span', { text: '网页全屏' }));

    pipBtn = makeEl('button', {
      type: 'button', cls: 'btn', 'data-act': 'pip',
      title: '画中画 / 退出（F2）', 'aria-keyshortcuts': 'F2', 'aria-pressed': 'false'
    }, icon('pip'), pipTxt = makeEl('span', { text: '画中画' }));

    speedBtn = makeEl('button', {
      type: 'button', cls: 'btn speed-btn', 'data-act': 'speed', 'data-locked': 'false',
      title: '播放速度（点击修改）', 'aria-haspopup': 'true', 'aria-expanded': 'false'
    }, speedIco = icon('speed'), speedTxt = makeEl('span', { text: fmtRate(speed.locked ? speed.rate : 1) }));

    const bar = makeEl('div', { cls: 'bar' }, fsBtn, pipBtn, speedBtn);

    speedChips = CFG.speeds.map((r) => makeEl('button', {
      type: 'button', cls: 'chip', 'data-rate': String(r), 'aria-pressed': 'false'
    }, fmtRate(r)));
    const speedGrid = makeEl('div', { cls: 'speeds' }, ...speedChips);
    speedGrid.addEventListener('click', (e) => {
      const chip = e.target && e.target.closest ? e.target.closest('.chip') : null;
      if (chip) setSpeed(Number(chip.dataset.rate));
    });

    lockBtn = makeEl('button', {
      type: 'button', cls: 'lock-btn', 'aria-pressed': 'false',
      title: '固定后：新视频、站点重置速度时自动保持这个速度'
    }, lockIco = icon('unlock'), lockTxt = makeEl('span', { text: '固定速度' }));

    speedPanel = makeEl('div', { cls: 'panel', role: 'group', 'aria-label': '播放速度' },
      makeEl('div', { cls: 'panel-head' },
        makeEl('span', { cls: 'panel-title', text: '播放速度' }),
        lockBtn
      ),
      speedGrid
    );

    applyCSS(root, UI_CSS, 'data-mvfs');
    root.append(bar, speedPanel);

    fsBtn.addEventListener('click', () => { closeSpeedPanel(false); doWebFullscreen(); });
    pipBtn.addEventListener('click', () => { closeSpeedPanel(false); doPiP(); });
    speedBtn.addEventListener('click', () => {
      if (speedPanelOpen) closeSpeedPanel(true);
      else openSpeedPanel();
    });
    lockBtn.addEventListener('click', toggleSpeedLock);

    toastHost = document.createElement('div');
    toastHost.id = 'mvfs-toast';
    toastHost.style.cssText = `position:fixed;left:50%;bottom:56px;transform:translate(-50%,8px);z-index:${CFG.zIndex};opacity:0;visibility:hidden;pointer-events:none;transition:opacity .2s ease,transform .2s ease,visibility .2s ease`;
    const tRoot = toastHost.attachShadow({ mode: 'open' });
    toastText = makeEl('div', { cls: 't', role: 'status', 'aria-live': 'polite' });
    applyCSS(tRoot, TOAST_CSS, 'data-mvfs');
    tRoot.append(toastText);

    // 跨页恢复的固定速度：按钮一创建就显示锁定态（之后 showBar 会再按当前视频同步）
    if (speed.locked) {
      speedBtn.dataset.locked = 'true';
      setIcon(speedIco, 'lock');
      lockBtn.setAttribute('aria-pressed', 'true');
      setIcon(lockIco, 'lock');
      lockTxt.textContent = '已固定';
    }
    if (pipOn) setPipLabel(true);
  }

  function mountUI() {
    buildUI();
    ensureMediaWatch();
    if (!document.body) return;
    if (!host.isConnected) document.body.appendChild(host);
    if (!toastHost.isConnected) document.body.appendChild(toastHost);
  }

  // v2.2：提示是 role="status" 的播报区，读屏也能听到。
  // 先清空、下一帧再写字 —— 同一段文字连着出现两次时，读屏也会再念一次
  function toast(msg) {
    mountUI();
    if (!toastText) return;
    toastText.textContent = '';
    requestAnimationFrame(() => { toastText.textContent = msg; });
    toastHost.style.opacity = '1';
    toastHost.style.visibility = 'visible';
    toastHost.style.transform = 'translate(-50%,0)';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastHost.style.opacity = '0';
      toastHost.style.visibility = 'hidden';
      toastHost.style.transform = 'translate(-50%,8px)';
    }, CFG.toastDuration);
  }

  /* ================================================================
     按钮条定位
     ================================================================ */
  function place(video) {
    if (!host) return;
    const r = video.getBoundingClientRect();
    if (!state.hostWidth) state.hostWidth = host.offsetWidth || 0;
    host.style.top = `${Math.max(10, r.top + 14)}px`;
    host.style.left = `${Math.max(10, r.right - state.hostWidth - 20)}px`;
  }

  function refreshBarWidth() {
    state.hostWidth = 0;
    if (state.video && barVisible()) place(state.video);
  }

  function pointIn(el, x, y) {
    const b = el.getBoundingClientRect();
    return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
  }

  function showBar(video) {
    mountUI();
    syncFsLabel();
    setPipLabel(pipOn);
    syncSpeedUI(video);
    if (speed.locked) { watchVideo(video); enforceRate(video); }
    place(video);
    host.style.opacity = '1';
    host.style.visibility = 'visible';
    host.style.pointerEvents = 'auto';
    clearTimeout(state.hideTimer);
    state.hideTimer = setTimeout(hideBar, CFG.uiHideDelay);
  }

  function hideBar() {
    if (!host) return;
    closeSpeedPanel(false);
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
    on = !!on;
    pipOn = on;
    if (!pipBtn) return;
    pipBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    pipTxt.textContent = on ? '退出画中画' : '画中画';
    // 文案变长，缓存的按钮条宽度作废，否则会冲出视频右缘
    refreshBarWidth();
  }

  function setFsLabel(on) {
    on = !!on;
    if (!fsBtn) return;
    fsBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (on === fsLabelOn && fsTxt.textContent) return;
    fsLabelOn = on;
    fsTxt.textContent = on ? '退出网页全屏' : '网页全屏';
    setIcon(fsIco, on ? 'fsExit' : 'fs');
    fsBtn.title = on ? '退出网页全屏（Esc）' : '网页全屏（Esc）';
    refreshBarWidth();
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

  // 鼠标停在视频上才浮出按钮：composedPath 才能抓到 Shadow DOM 里的视频，节流 80ms
  let lastMove = 0;

  document.addEventListener('mousemove', (e) => {
    if (SITE_DISABLED) return;
    const now = performance.now();
    if (now - lastMove < 80) return;

    const path = e.composedPath();

    // 鼠标停在按钮条 / 速度面板上：续命（composedPath 在 document 监听里拿不到 shadow 内部节点，用坐标判断）
    if (barVisible()) {
      const onBar = pointIn(host, e.clientX, e.clientY);
      const onPanel = speedPanelOpen && pointIn(speedPanel, e.clientX, e.clientY);
      if (onBar || onPanel) {
        lastMove = now;
        clearTimeout(state.hideTimer);
        if (!speedPanelOpen) state.hideTimer = setTimeout(hideBar, CFG.uiHideDelay);
        return;
      }
    }

    const video = path.find((el) => el.tagName === 'VIDEO');
    if (!video || !bigEnough(video)) return;

    lastMove = now;
    if (state.video !== video) closeSpeedPanel(false);
    state.video = video;
    showBar(video);
  }, { passive: true });

  // 触屏 / 触控笔没有 mousemove，点一下视频也把按钮条唤出来
  document.addEventListener('pointerdown', (e) => {
    if (SITE_DISABLED || e.pointerType === 'mouse') return;
    const video = e.composedPath().find((el) => el.tagName === 'VIDEO');
    if (!video || !bigEnough(video)) return;
    state.video = video;
    showBar(video);
  }, { passive: true });

  // 点面板外面就收起速度面板
  document.addEventListener('pointerdown', (e) => {
    if (speedPanelOpen && !e.composedPath().includes(host)) closeSpeedPanel(true);
  }, true);

  // 滚动 / 缩放时按钮会跟丢，重新贴一次（不重置自动隐藏的计时）
  addEventListener('scroll', () => {
    if (state.video && barVisible()) place(state.video);
  }, { passive: true });

  addEventListener('resize', () => {
    state.hostWidth = 0;
    if (state.video && barVisible()) place(state.video);
  }, { passive: true });

  // SPA 换页会触发 popstate；pushState 换页交给兜底期间的 MutationObserver
  addEventListener('popstate', scheduleFallbackCheck);

  function swallow(e) {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  }

  // Esc 的判断顺序：兜底中只让顶层弹层（dialog / popover）；其余时候有弹层/菜单就让给站点
  function escAction() {
    if (fallbackEl() || (document.body && document.body.classList.contains('mv-fallback-active'))) {
      if (topLayerOpen()) return false;
      return doWebFullscreen();
    }
    if (overlayOpen()) return false;
    return doWebFullscreen();
  }

  addEventListener('keydown', (e) => {
    if (SITE_DISABLED) return;
    // 输入法组字时：Esc 是「取消组字」，其他键也在输入法里，一律不碰
    if (e.isComposing || e.keyCode === 229) return;

    const isEsc = e.key === 'Escape' || e.key === 'Esc' || e.keyCode === 27;
    const isF2 = e.key === 'F2' || e.keyCode === 113;

    // Esc / F2 之外的键走 YouTube 风格播放快捷键
    if (!isEsc && !isF2) {
      if (!CFG.shortcuts) return;
      if (e.repeat) {
        if (state.ownKey === e.key) swallow(e);
        return;
      }
      state.ownKey = null;
      if (isTyping(deepActive())) return;
      if (overlayOpen()) return;
      if (doVideoShortcut(e)) {
        state.ownKey = e.key;
        swallow(e);
      }
      return;
    }

    // 带修饰键（⌘Esc、Ctrl+F2 …）放行
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;

    // 长按只算一次：第一下由脚本处理就吞掉后续重复，第一下没处理就原样放行
    if (e.repeat) {
      if (state.ownKey === e.key) swallow(e);
      return;
    }
    state.ownKey = null;

    // 输入框 / 可编辑区域里完全不插手
    if (isTyping(deepActive())) return;

    // 速度面板开着时，Esc 先关面板，不顺手全屏
    if (isEsc && speedPanelOpen) {
      closeSpeedPanel(true);
      state.ownKey = e.key;
      swallow(e);
      return;
    }

    let handled;
    if (isEsc) {
      if (document.fullscreenElement) return; // 系统全屏交给浏览器自己退
      handled = escAction();
    } else {
      handled = doPiP();
    }
    if (!handled) return;

    state.ownKey = e.key;
    swallow(e);
  }, { capture: true });

  // 画中画状态 → 按钮文案；PiP 与 CSS 兜底互斥（进 PiP 先清兜底，站点自己触发的也处理）
  document.addEventListener('enterpictureinpicture', () => {
    setPipLabel(true);
    clearFallback();
  });
  document.addEventListener('leavepictureinpicture', () => setPipLabel(false));

  // 进出系统全屏时收起按钮
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) hideBar();
  });

  // 启动：什么都不做 —— UI 和样式都在第一次真正用到时才创建/插入
  // 固定速度如果是从 localStorage 恢复的，页面一加载就挂媒体监听并套到已有视频上
  if (!SITE_DISABLED && speed.locked) {
    ensureMediaWatch();
    const kick = () => enforceAllVideos();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', kick, { once: true });
    else kick();
    addEventListener('load', kick, { once: true });
  }

  // 初始化全部完成后再置位，避免异常被 __mvfsLoaded 掩盖成永久静默
  window.__mvfsLoaded = true;
})();
