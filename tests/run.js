/**
 * Video-Fullscreen 自动回归测试。
 *
 * 运行：./tests/run.sh
 *
 * 依赖：
 *   - ego-browser（脚本通过 `ego-browser nodejs` 的 TaskSpace API 驱动 Chromium）
 *   - 本机 ffmpeg 只需在重新生成 fixtures/test.mp4 时用到，跑测试不需要
 *
 * 做法：
 *   - 用本地 HTTP server 提供 fixtures（CSP / Trusted Types 需要响应头）
 *   - 通过 CDP Page.addScriptToEvaluateOnNewDocument 在 document-start 注入脚本，
 *     模拟真实的 @run-at document-start
 *   - 按键用合成 KeyboardEvent（PiP 用真实 keyboard.press + 真实 click 拿用户激活）
 */

const ROOT = "__ROOT__";

const http = await import("node:http");
const fs = await import("node:fs/promises");
const path = await import("node:path");

const FIXTURES = path.join(ROOT, "tests", "fixtures");
const userscript = await fs.readFile(path.join(ROOT, "Video-Fullscreen.user.js"), "utf8");

/* ---------------- 本地 fixture server ---------------- */
const server = http.createServer(async (req, res) => {
  const name = decodeURIComponent((req.url || "/").split("?")[0]).replace(/^\/+/, "") || "index.html";
  const file = path.normalize(path.join(FIXTURES, name));
  if (!file.startsWith(FIXTURES + path.sep)) {
    res.writeHead(403); res.end("forbidden"); return;
  }

  let data;
  try { data = await fs.readFile(file); }
  catch (_) { res.writeHead(404); res.end("not found"); return; }

  const headers = {
    "content-type": name.endsWith(".mp4") ? "video/mp4" : "text/html; charset=utf-8",
    "cache-control": "no-store"
  };
  // 严格 CSP：注入的样式必须走 adoptedStyleSheets
  if (name === "csp.html") {
    headers["content-security-policy"] = "default-src 'self'; style-src 'self'; script-src 'self'";
  }
  // Trusted Types：脚本不能再用 innerHTML
  if (name === "trusted-types.html") {
    headers["content-security-policy"] = "require-trusted-types-for 'script'";
  }
  headers["accept-ranges"] = "bytes";
  // v2.8：视频要支持 Range 请求才能正常 seek（逐帧 / 进度快捷键测试依赖）
  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (m) {
      let start, end;
      if (!m[1] && m[2]) {
        const suffix = parseInt(m[2], 10);
        start = Math.max(0, data.length - suffix);
        end = data.length - 1;
      } else {
        start = m[1] ? parseInt(m[1], 10) : 0;
        end = m[2] ? parseInt(m[2], 10) : data.length - 1;
      }
      end = Math.min(end, data.length - 1);
      if (start > end || start >= data.length) {
        res.writeHead(416, { "content-range": `bytes */${data.length}` });
        res.end();
        return;
      }
      headers["content-range"] = `bytes ${start}-${end}/${data.length}`;
      headers["content-length"] = String(end - start + 1);
      res.writeHead(206, headers);
      res.end(data.subarray(start, end + 1));
      return;
    }
  }
  res.writeHead(200, headers);
  res.end(data);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const BASE = `http://127.0.0.1:${server.address().port}/`;

/* ---------------- 浏览器 ---------------- */
const task = await taskSpace("video-fullscreen tests");
const page = task.page("p1");
await page.cdp("Page.addScriptToEvaluateOnNewDocument", { source: userscript });

let pass = 0;
let fail = 0;

function check(name, ok, detail) {
  if (ok) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fail++;
    console.log(`  ✗ ${name}${detail === undefined ? "" : "  " + JSON.stringify(detail)}`);
  }
}

async function open(name) {
  await page.goto(BASE + name, { timeout: 20000 }).catch((e) => console.log("  goto:", name, e.message));
  await page.waitForTimeout(400);
  // addScriptToEvaluateOnNewDocument 已经注入；这里只兜底
  const loaded = await page.evaluate(() => !!window.__mvfsLoaded).catch(() => false);
  if (!loaded) {
    console.log(`  ! document-start 注入没生效：${name}，退回 evaluate 注入`);
    await page.evaluate(userscript);
    await page.waitForTimeout(100);
  }
}

async function press(key) {
  await page.evaluate((key) => {
    const opts = { key, keyCode: key === "F2" ? 113 : 27, bubbles: true, cancelable: true };
    window.dispatchEvent(new KeyboardEvent("keydown", opts));
    window.dispatchEvent(new KeyboardEvent("keyup", opts));
  }, key);
  await page.waitForTimeout(500);
}

// v2.8：合成任意按键，返回脚本是否拦下了它（preventDefault）
async function key(opts, wait = 100) {
  const prevented = await page.evaluate((opts) => {
    const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...opts });
    return !window.dispatchEvent(e);
  }, opts);
  await page.waitForTimeout(wait);
  return prevented;
}

const state = () => page.evaluate(() => ({
  loaded: !!window.__mvfsLoaded,
  fb: document.body.classList.contains("mv-fallback-active"),
  overflow: getComputedStyle(document.body).overflow,
  fs: !!document.querySelector(".mv-fallback-fs"),
  toast: document.getElementById("mvfs-toast")?.shadowRoot?.querySelector(".t")?.textContent || null
}));

try {
  /* 1. 没有视频：Esc / F2 都不拦，不插 DOM */
  await open("no-video.html");
  await press("Escape");
  let s = await state();
  let prevented = await page.evaluate(() => ({ esc: window.__escPrevented, f2: window.__f2Prevented }));
  check("没有视频：Esc 不被拦", prevented.esc === false && !s.fb, { prevented, s });
  await press("F2");
  prevented = await page.evaluate(() => ({ esc: window.__escPrevented, f2: window.__f2Prevented }));
  check("没有视频：F2 不被拦", prevented.f2 === false && !s.fb, prevented);
  check("没有视频：不插 UI", await page.evaluate(() => !document.getElementById("mvfs-ui")));

  /* 2. CSS 兜底进入 / 退出 */
  await open("fallback.html");
  await press("Escape");
  s = await state();
  check("兜底：进入", s.fb && s.overflow === "hidden" && s.fs, s);
  let fsBtn = await page.evaluate(() => {
    const b = document.getElementById("mvfs-ui")?.shadowRoot?.querySelector('[data-act="fs"]');
    return b ? { pressed: b.getAttribute("aria-pressed"), text: b.textContent } : null;
  });
  check("网页全屏按钮：进入后 aria-pressed=true", fsBtn && fsBtn.pressed === "true" && fsBtn.text.includes("退出网页全屏"), fsBtn);
  await press("Escape");
  s = await state();
  check("兜底：退出", !s.fb && s.overflow === "visible" && !s.fs, s);
  fsBtn = await page.evaluate(() => {
    const b = document.getElementById("mvfs-ui")?.shadowRoot?.querySelector('[data-act="fs"]');
    return b ? { pressed: b.getAttribute("aria-pressed"), text: b.textContent } : null;
  });
  check("网页全屏按钮：退出后 aria-pressed=false", fsBtn && fsBtn.pressed === "false" && !fsBtn.text.includes("退出"), fsBtn);

  // 触屏点视频也要能唤出按钮条
  await open("fallback.html");
  await page.evaluate(() => {
    const v = document.querySelector("video");
    const r = v.getBoundingClientRect();
    v.dispatchEvent(new PointerEvent("pointerdown", {
      bubbles: true, composed: true, pointerType: "touch",
      clientX: r.left + r.width / 2, clientY: r.top + r.height / 2
    }));
  });
  await page.waitForTimeout(250);
  const touchBar = await page.evaluate(() => {
    const ui = document.getElementById("mvfs-ui");
    return { ui: !!ui, vis: ui ? ui.style.visibility : null };
  });
  check("触屏点视频：按钮条浮出", touchBar.ui && touchBar.vis === "visible", touchBar);

  /* 3. SPA 换页：视频没了自动解锁 */
  await open("fallback.html");
  await press("Escape");
  await page.evaluate(() => {
    document.querySelector("video").remove();
    document.body.appendChild(document.createElement("p"));
  });
  await page.waitForTimeout(600);
  s = await state();
  check("SPA 换页：自动解锁", !s.fb && !s.fs && s.overflow === "visible", s);

  /* 4. 4K 视口 + 900×506 视频 */
  await page.cdp("Emulation.setDeviceMetricsOverride", {
    width: 3840, height: 2160, deviceScaleFactor: 1, mobile: false
  });
  await open("fallback.html");
  await press("Escape");
  s = await state();
  check("4K 视口：Esc 能进兜底", s.fb && s.fs, s);
  await page.cdp("Emulation.clearDeviceMetricsOverride");

  /* 5. 通用按钮 / active 类 / 被盖住 / 真全屏按钮 */
  await open("generic-button.html");
  await press("Escape");
  s = await state();
  check("通用按钮：点到 aria-label=网页全屏", await page.evaluate(() => window.clicks) === 1 && !s.fb, s);

  await open("active-button.html");
  await press("Escape");
  s = await state();
  check("active 类按钮：仍然点到", await page.evaluate(() => window.clicks) === 1 && !s.fb, s);

  await open("covered-button.html");
  await press("Escape");
  s = await state();
  check("被盖住的按钮：不点，改走兜底", await page.evaluate(() => window.clicks) === 0 && s.fb, s);

  await open("fullscreen-only.html");
  await press("Escape");
  s = await state();
  check("只有 title=全屏：不误点", await page.evaluate(() => window.clicks) === 0 && s.fb, s);

  // 两个播放器：鼠标停在第二个上，Esc 只能点第二个的按钮
  await open("two-players.html");
  await page.mouse.move(950, 170);
  await page.waitForTimeout(300);
  await press("Escape");
  const two = await page.evaluate(() => ({
    c1: window.c1,
    c2: window.c2,
    fb: document.body.classList.contains("mv-fallback-active")
  }));
  check("多播放器：点当前视频所在播放器的按钮", two.c1 === 0 && two.c2 === 1 && !two.fb, two);

  /* 6. 弹层：正常模态放行；视口外 / 父级透明不算开着 */
  await open("modal.html");
  await press("Escape");
  s = await state();
  check("模态 dialog 开着：Esc 不拦", !s.fb, s);

  await open("offscreen-modal.html");
  await press("Escape");
  s = await state();
  check("视口外的 aria-modal：不算开着", s.fb, s);

  await open("ancestor-opacity.html");
  await press("Escape");
  s = await state();
  check("父级 opacity:0 的抽屉：不算开着", s.fb, s);

  /* 7. 播放器容器：控制条跟着全屏 */
  await open("player-container.html");
  await press("Escape");
  const pc = await page.evaluate(() => {
    const c = document.querySelector(".player-wrap");
    const ctrl = document.querySelector(".controls");
    const r = c.getBoundingClientRect();
    const cr = ctrl.getBoundingClientRect();
    return {
      cls: c.className,
      pos: getComputedStyle(c).position,
      w: r.width, h: r.height,
      ctrlBottom: cr.bottom,
      iw: innerWidth, ih: innerHeight
    };
  });
  check("播放器容器：成为兜底目标", pc.cls.includes("mv-fallback-fs") && pc.pos === "fixed", pc);
  check("播放器容器：控制条跟着到底部",
    Math.abs(pc.w - pc.iw) < 2 && Math.abs(pc.h - pc.ih) < 2 && Math.abs(pc.ctrlBottom - pc.ih) < 2, pc);

  /* 8. Shadow DOM：不悬停也能找到视频，样式注入 shadow root，退出能清 */
  await open("shadow-player.html");
  await press("Escape");
  const sh = await page.evaluate(() => {
    const c = window.sr.querySelector(".player-wrap");
    const v = window.sr.querySelector("video");
    return {
      cls: c.className,
      pos: getComputedStyle(c).position,
      vw: parseFloat(getComputedStyle(v).width),
      iw: innerWidth,
      fb: document.body.classList.contains("mv-fallback-active")
    };
  });
  check("Shadow DOM：键盘-only 兜底", sh.fb && sh.cls.includes("mv-fallback-fs") && sh.pos === "fixed", sh);
  check("Shadow DOM：video 铺满", sh.vw > sh.iw * 0.9, sh);
  await press("Escape");
  const sh2 = await page.evaluate(() => ({
    cls: window.sr.querySelector(".player-wrap").className,
    fb: document.body.classList.contains("mv-fallback-active")
  }));
  check("Shadow DOM：退出", !sh2.fb && !sh2.cls.includes("mv-fallback-fs"), sh2);

  await open("shadow-button.html");
  await press("Escape");
  const shBtn = await page.evaluate(() => ({
    clicks: window.clicks,
    fb: document.body.classList.contains("mv-fallback-active")
  }));
  check("Shadow DOM 里的网页全屏按钮：点到", shBtn.clicks === 1 && !shBtn.fb, shBtn);

  await open("shadow-modal.html");
  await press("Escape");
  s = await state();
  check("Shadow DOM 里的 aria-modal：Esc 不拦", !s.fb, s);

  await open("shadow-dialog.html");
  await press("Escape");
  s = await state();
  check("Shadow DOM 里的 <dialog>：Esc 不拦", !s.fb, s);

  /* 9. 严格 CSP：adoptedStyleSheets 生效 */
  await open("csp.html");
  await press("Escape");
  const csp = await page.evaluate(() => {
    const ui = document.getElementById("mvfs-ui");
    const btn = ui?.shadowRoot?.querySelector("button");
    return {
      fb: document.body.classList.contains("mv-fallback-active"),
      pos: getComputedStyle(document.querySelector("video")).position,
      radius: btn ? getComputedStyle(btn).borderRadius : null
    };
  });
  check("严格 CSP：兜底样式生效", csp.fb && csp.pos === "fixed", csp);
  check("严格 CSP：UI 样式生效", csp.radius === "8px", csp);

  /* 10. Trusted Types：初始化 + 兜底 */
  await open("trusted-types.html");
  await press("Escape");
  const tt = await page.evaluate(() => ({
    loaded: !!window.__mvfsLoaded,
    fb: document.body.classList.contains("mv-fallback-active"),
    pos: getComputedStyle(document.querySelector("video")).position,
    ui: !!document.getElementById("mvfs-ui")
  }));
  check("Trusted Types：脚本能跑", tt.loaded && tt.ui, tt);
  check("Trusted Types：兜底生效", tt.fb && tt.pos === "fixed", tt);

  /* 11. 兜底中进画中画：先清兜底 */
  await open("video-pip.html");
  const pipEnabled = await page.evaluate(() => !!document.pictureInPictureEnabled);
  if (pipEnabled) {
    await press("Escape");
    let sb = await state();
    check("PiP 前：在兜底里", sb.fb, sb);
    await page.click("video");
    await page.keyboard.press("F2");
    await page.waitForTimeout(1300);
    const pip = await page.evaluate(() => ({
      pip: !!document.pictureInPictureElement,
      fb: document.body.classList.contains("mv-fallback-active"),
      overflow: getComputedStyle(document.body).overflow
    }));
    check("兜底中 F2：进 PiP 并清兜底", pip.pip && !pip.fb && pip.overflow === "visible", pip);
    await press("F2");
    await page.waitForTimeout(500);
    check("再按 F2：退出 PiP", !(await page.evaluate(() => !!document.pictureInPictureElement)));
  } else {
    console.log("  - PiP 未启用，跳过");
  }

  /* 12. 通用匹配不能点到脚本自己的按钮 */
  await open("fallback.html");
  await page.mouse.move(450, 250);
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    window.__uiClicks = 0;
    const b = document.getElementById("mvfs-ui")?.shadowRoot?.querySelector('[data-act="fs"]');
    if (b) b.addEventListener("click", () => window.__uiClicks++);
  });
  await press("Escape");
  const self = await page.evaluate(() => ({
    clicks: window.__uiClicks,
    fb: document.body.classList.contains("mv-fallback-active")
  }));
  check("不会点到脚本自己的按钮", self.clicks === 0 && self.fb, self);

  /* 13. 播放速度：调速 / 固定速度 / 记忆 / Esc 关面板 */
  await page.evaluate(() => { try { localStorage.removeItem("mvfs:speed:v1"); } catch (_) {} });
  await open("fallback.html");
  await page.mouse.move(450, 250);
  await page.waitForTimeout(350);
  const speedBtnState = await page.evaluate(() => {
    const r = document.getElementById("mvfs-ui")?.shadowRoot;
    const btn = r?.querySelector('[data-act="speed"]');
    return btn ? { text: btn.textContent, locked: btn.dataset.locked } : null;
  });
  check("速度按钮：视频上浮出并显示当前速度",
    speedBtnState && speedBtnState.text.includes("1×") && speedBtnState.locked === "false", speedBtnState);

  const pickSpeed = await page.evaluate(async () => {
    const r = document.getElementById("mvfs-ui").shadowRoot;
    const btn = r.querySelector('[data-act="speed"]');
    btn.click();
    const panel = r.querySelector(".panel");
    const open = panel.classList.contains("open");
    const chip = r.querySelector('.chip[data-rate="1.5"]');
    chip.click();
    await new Promise((res) => setTimeout(res, 150));
    return {
      open,
      rate: document.querySelector("video").playbackRate,
      label: btn.textContent,
      expanded: btn.getAttribute("aria-expanded"),
      chipOn: chip.classList.contains("on"),
      chipPressed: chip.getAttribute("aria-pressed"),
      toast: document.getElementById("mvfs-toast")?.shadowRoot?.querySelector(".t")?.textContent
    };
  });
  check("调速：打开面板并点 1.5×",
    pickSpeed.open && pickSpeed.expanded === "true" && Math.abs(pickSpeed.rate - 1.5) < 0.001, pickSpeed);
  check("调速：按钮和预设项跟着更新",
    pickSpeed.label.includes("1.5×") && pickSpeed.chipOn && pickSpeed.chipPressed === "true", pickSpeed);
  check("调速：toast 提示播放速度", pickSpeed.toast === "播放速度 1.5×", pickSpeed);

  const unlockedRate = await page.evaluate(async () => {
    const v = document.querySelector("video");
    v.playbackRate = 1;
    await new Promise((res) => setTimeout(res, 120));
    return v.playbackRate;
  });
  check("未固定：站点改回 1× 不拦截", Math.abs(unlockedRate - 1) < 0.001, unlockedRate);

  const lockedState = await page.evaluate(async () => {
    const r = document.getElementById("mvfs-ui").shadowRoot;
    const v = document.querySelector("video");
    r.querySelector('.chip[data-rate="1.5"]').click(); // 调回 1.5×
    const lockBtn = r.querySelector(".lock-btn");
    lockBtn.click();
    await new Promise((res) => setTimeout(res, 150));
    const afterLock = {
      rate: v.playbackRate,
      pressed: lockBtn.getAttribute("aria-pressed"),
      text: lockBtn.textContent,
      btnLocked: r.querySelector('[data-act="speed"]').dataset.locked,
      stored: localStorage.getItem("mvfs:speed:v1")
    };
    // 站点把当前视频改回 1×
    v.playbackRate = 1;
    await new Promise((res) => setTimeout(res, 120));
    const afterReset = v.playbackRate;
    // 新出现的视频开始播放
    const v2 = document.createElement("video");
    document.body.appendChild(v2);
    v2.dispatchEvent(new Event("play"));
    await new Promise((res) => setTimeout(res, 50));
    const afterNew = v2.playbackRate;
    v2.remove();
    return { afterLock, afterReset, afterNew };
  });
  check("固定速度：按钮高亮 + 状态写入",
    Math.abs(lockedState.afterLock.rate - 1.5) < 0.001 &&
    lockedState.afterLock.pressed === "true" &&
    lockedState.afterLock.text.includes("已固定") &&
    lockedState.afterLock.btnLocked === "true" &&
    !!lockedState.afterLock.stored,
    lockedState.afterLock);
  check("固定速度：站点重置速度后自动拉回", Math.abs(lockedState.afterReset - 1.5) < 0.001, lockedState.afterReset);
  check("固定速度：新视频播放时套用", Math.abs(lockedState.afterNew - 1.5) < 0.001, lockedState.afterNew);

  // 重新打开页面：固定速度按站点记住
  await open("fallback.html");
  const restored = await page.evaluate(() => ({
    rate: document.querySelector("video").playbackRate
  }));
  check("固定速度：重新打开页面仍保持", Math.abs(restored.rate - 1.5) < 0.001, restored);

  await page.mouse.move(450, 250);
  await page.waitForTimeout(350);
  const restoredUi = await page.evaluate(async () => {
    const r = document.getElementById("mvfs-ui").shadowRoot;
    const btn = r.querySelector('[data-act="speed"]');
    const before = { label: btn.textContent, locked: btn.dataset.locked };
    r.querySelector('[data-act="speed"]').click();
    const lockBtn = r.querySelector(".lock-btn");
    lockBtn.click(); // 取消固定
    await new Promise((res) => setTimeout(res, 100));
    const v = document.querySelector("video");
    v.playbackRate = 1;
    await new Promise((res) => setTimeout(res, 120));
    return {
      before,
      afterLocked: btn.dataset.locked,
      pressed: lockBtn.getAttribute("aria-pressed"),
      rate: v.playbackRate,
      toast: document.getElementById("mvfs-toast")?.shadowRoot?.querySelector(".t")?.textContent
    };
  });
  check("固定速度：重开后 UI 显示已固定",
    restoredUi.before.label.includes("1.5×") && restoredUi.before.locked === "true", restoredUi.before);
  check("取消固定：不再拦截站点改速度",
    restoredUi.afterLocked === "false" && restoredUi.pressed === "false" &&
    Math.abs(restoredUi.rate - 1) < 0.001 && restoredUi.toast === "已取消固定速度", restoredUi);

  // Esc 先关速度面板，不全屏
  await page.evaluate(() => { try { localStorage.removeItem("mvfs:speed:v1"); } catch (_) {} });
  await open("fallback.html");
  await page.mouse.move(450, 250);
  await page.waitForTimeout(350);
  await page.evaluate(() => {
    const r = document.getElementById("mvfs-ui").shadowRoot;
    r.querySelector('[data-act="speed"]').click();
  });
  await press("Escape");
  const escPanel = await page.evaluate(() => {
    const r = document.getElementById("mvfs-ui").shadowRoot;
    return {
      open: r.querySelector(".panel").classList.contains("open"),
      fb: document.body.classList.contains("mv-fallback-active")
    };
  });
  check("Esc 先关速度面板，不触发全屏", !escPanel.open && !escPanel.fb, escPanel);

  /* 14. YouTube 风格播放快捷键 */
  await page.evaluate(() => { try { localStorage.removeItem("mvfs:speed:v1"); } catch (_) {} });
  await open("video-pip.html");
  // 等视频元数据就绪并先暂停
  await page.evaluate(() => new Promise((res) => {
    const v = document.querySelector("video");
    v.pause();
    v.currentTime = 0;
    if (v.readyState >= 1) return res();
    v.addEventListener("loadedmetadata", res, { once: true });
    setTimeout(res, 2000);
  }));
  await page.waitForTimeout(150);

  // K 播放 / 暂停
  let keyPrevented = await key({ key: "k", code: "KeyK" });
  let shortState = await page.evaluate(() => ({
    paused: document.querySelector("video").paused,
    toast: document.getElementById("mvfs-toast")?.shadowRoot?.querySelector(".t")?.textContent
  }));
  check("快捷键 K：播放并拦下按键", keyPrevented && !shortState.paused, { keyPrevented, ...shortState });

  keyPrevented = await key({ key: "k", code: "KeyK" });
  shortState = await page.evaluate(() => ({
    paused: document.querySelector("video").paused,
    toast: document.getElementById("mvfs-toast")?.shadowRoot?.querySelector(".t")?.textContent
  }));
  check("快捷键 K：暂停并拦下按键", keyPrevented && shortState.paused && shortState.toast === "已暂停", { keyPrevented, ...shortState });

  // J / L ±10 秒（3 秒视频，验证夹紧）与方向键 ±5 秒
  const seekJ = await page.evaluate(async () => {
    const v = document.querySelector("video");
    v.pause();
    v.currentTime = 1;
    return new Promise((res) => setTimeout(() => res(v.currentTime), 100));
  });
  await key({ key: "l", code: "KeyL" });
  const afterL = await page.evaluate(() => ({
    t: document.querySelector("video").currentTime,
    dur: document.querySelector("video").duration,
    toast: document.getElementById("mvfs-toast")?.shadowRoot?.querySelector(".t")?.textContent
  }));
  check("快捷键 L：快进 10 秒并夹到片尾", afterL.toast === "快进 10 秒" && Math.abs(afterL.t - afterL.dur) < 0.15, { seekJ, afterL });

  await key({ key: "j", code: "KeyJ" });
  const afterJ = await page.evaluate(() => ({
    t: document.querySelector("video").currentTime,
    toast: document.getElementById("mvfs-toast")?.shadowRoot?.querySelector(".t")?.textContent
  }));
  check("快捷键 J：快退 10 秒并夹到片头", afterJ.toast === "快退 10 秒" && afterJ.t < 0.15, afterJ);

  await key({ key: "ArrowRight", code: "ArrowRight" });
  const afterRight = await page.evaluate(() => ({
    t: document.querySelector("video").currentTime,
    dur: document.querySelector("video").duration,
    toast: document.getElementById("mvfs-toast")?.shadowRoot?.querySelector(".t")?.textContent
  }));
  check("快捷键 →：前进 5 秒", afterRight.toast === "快进 5 秒" && Math.abs(afterRight.t - afterRight.dur) < 0.15, afterRight);

  // 0-9 跳到百分比
  await key({ key: "1", code: "Digit1" });
  const afterDigit = await page.evaluate(() => ({
    t: document.querySelector("video").currentTime,
    dur: document.querySelector("video").duration,
    toast: document.getElementById("mvfs-toast")?.shadowRoot?.querySelector(".t")?.textContent
  }));
  check("快捷键 1：跳到 10%", afterDigit.toast === "跳转到 10%" && Math.abs(afterDigit.t - afterDigit.dur * 0.1) < 0.15, afterDigit);

  // 音量 / 静音
  const vol = await page.evaluate(async () => {
    const v = document.querySelector("video");
    v.volume = 0.5;
    v.muted = false;
  });
  await key({ key: "ArrowUp", code: "ArrowUp" });
  const afterVolUp = await page.evaluate(() => ({
    vol: document.querySelector("video").volume,
    toast: document.getElementById("mvfs-toast")?.shadowRoot?.querySelector(".t")?.textContent
  }));
  check("快捷键 ↑：音量 +5%", Math.abs(afterVolUp.vol - 0.55) < 0.001 && afterVolUp.toast === "音量 55%", afterVolUp);

  await key({ key: "m", code: "KeyM" });
  let muted = await page.evaluate(() => ({
    muted: document.querySelector("video").muted,
    toast: document.getElementById("mvfs-toast")?.shadowRoot?.querySelector(".t")?.textContent
  }));
  check("快捷键 M：静音", muted.muted && muted.toast === "已静音", muted);
  await key({ key: "ArrowUp", code: "ArrowUp" });
  muted = await page.evaluate(() => ({
    muted: document.querySelector("video").muted,
    vol: document.querySelector("video").volume
  }));
  check("快捷键 ↑：静音时自动取消静音", !muted.muted && Math.abs(muted.vol - 0.6) < 0.001, muted);

  // 逐帧（暂停时）
  await page.evaluate(() => {
    const v = document.querySelector("video");
    v.pause();
    v.currentTime = 1;
  });
  await page.waitForTimeout(120);
  await key({ key: ".", code: "Period" });
  const frameNext = await page.evaluate(() => ({
    t: document.querySelector("video").currentTime,
    toast: document.getElementById("mvfs-toast")?.shadowRoot?.querySelector(".t")?.textContent
  }));
  check("快捷键 .：下一帧", frameNext.toast === "下一帧" && Math.abs(frameNext.t - (1 + 1 / 30)) < 0.06, frameNext);

  // Shift+. / Shift+, 调速（走 v2.7 的速度系统）
  await key({ key: ">", code: "Period", shiftKey: true });
  await key({ key: ">", code: "Period", shiftKey: true });
  const speedUp = await page.evaluate(() => ({
    rate: document.querySelector("video").playbackRate,
    toast: document.getElementById("mvfs-toast")?.shadowRoot?.querySelector(".t")?.textContent
  }));
  check("快捷键 Shift+.,：1× → 1.25× → 1.5×", Math.abs(speedUp.rate - 1.5) < 0.001 && speedUp.toast === "播放速度 1.5×", speedUp);

  // 固定速度后按 Shift+,：改的是固定目标，并继续拦住站点重置
  await page.evaluate(() => {
    // 前面的快捷键 toast 已经挂载了 UI；直接点面板里的固定按钮
    document.getElementById("mvfs-ui").shadowRoot.querySelector(".lock-btn").click();
  });
  const lockedNow = await page.evaluate(() => ({
    pressed: document.getElementById("mvfs-ui").shadowRoot.querySelector(".lock-btn").getAttribute("aria-pressed"),
    rate: document.querySelector("video").playbackRate
  }));
  check("固定速度（快捷键前）：已固定 1.5×", lockedNow.pressed === "true" && Math.abs(lockedNow.rate - 1.5) < 0.001, lockedNow);
  await key({ key: "<", code: "Comma", shiftKey: true });
  const speedDownLocked = await page.evaluate(async () => {
    const v = document.querySelector("video");
    const rate = v.playbackRate;
    v.playbackRate = 1; // 模拟站点重置
    await new Promise((res) => setTimeout(res, 120));
    return {
      rate,
      afterReset: v.playbackRate,
      locked: document.getElementById("mvfs-ui").shadowRoot.querySelector(".lock-btn").getAttribute("aria-pressed"),
      toast: document.getElementById("mvfs-toast")?.shadowRoot?.querySelector(".t")?.textContent
    };
  });
  check("快捷键 Shift+,：固定状态下改目标并继续锁住",
    Math.abs(speedDownLocked.rate - 1.25) < 0.001 &&
    Math.abs(speedDownLocked.afterReset - 1.25) < 0.001 &&
    speedDownLocked.locked === "true" &&
    speedDownLocked.toast === "已固定速度 1.25×",
    speedDownLocked);
  await page.evaluate(() => { try { localStorage.removeItem("mvfs:speed:v1"); } catch (_) {} });

  // ? 帮助
  await key({ key: "?", code: "Slash", shiftKey: true });
  const helpToast = await page.evaluate(() => document.getElementById("mvfs-toast")?.shadowRoot?.querySelector(".t")?.textContent || "");
  check("快捷键 ?：显示帮助", helpToast.includes("Shift + , / . 调速"), helpToast);

  // 输入框里 / 带修饰键 / 焦点在按钮上按空格：不拦
  const guards = await page.evaluate(() => {
    const fire = (opts) => !window.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...opts }));
    const v = document.querySelector("video");
    v.pause();
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    const inInput = fire({ key: "k", code: "KeyK" });
    input.remove();
    document.body.focus();
    const ctrlK = fire({ key: "k", code: "KeyK", ctrlKey: true });
    const btn = document.createElement("button");
    btn.textContent = "btn";
    document.body.appendChild(btn);
    btn.focus();
    const spaceOnBtn = fire({ key: " ", code: "Space" });
    btn.remove();
    return { inInput, ctrlK, spaceOnBtn, paused: v.paused };
  });
  check("快捷键：输入框 / Ctrl+K / 按钮上的空格都不拦",
    !guards.inInput && !guards.ctrlK && !guards.spaceOnBtn && guards.paused, guards);

  // 播放器外壳是 role="button"（YouTube Shorts）：焦点在里面时空格仍控制播放
  await open("role-button-player.html");
  await page.evaluate(() => new Promise((res) => {
    const v = document.querySelector("video");
    v.pause();
    if (v.readyState >= 1) return res();
    v.addEventListener("loadedmetadata", res, { once: true });
    setTimeout(res, 2000);
  }));
  const shortsFocus = await page.evaluate(() => {
    document.getElementById("shorts-player").focus();
    return document.activeElement && document.activeElement.id;
  });
  const shortsSpace = await key({ key: " ", code: "Space" }, 400);
  const shortsAfter = await page.evaluate(() => ({
    paused: document.querySelector("video").paused,
    toast: document.getElementById("mvfs-toast")?.shadowRoot?.querySelector(".t")?.textContent
  }));
  check("快捷键 空格：播放器外壳 role=button 时不放行",
    shortsFocus === "shorts-player" && shortsSpace && !shortsAfter.paused && shortsAfter.toast === "播放",
    { shortsFocus, shortsSpace, ...shortsAfter });

  const realBtnSpace = await page.evaluate(() => {
    const btn = document.getElementById("real-btn");
    btn.focus();
    return !window.dispatchEvent(new KeyboardEvent("keydown", { key: " ", code: "Space", bubbles: true, cancelable: true }));
  });
  check("快捷键 空格：真正的按钮仍不拦", !realBtnSpace, realBtnSpace);

  // 没有视频的页面：快捷键原样放行
  await open("no-video.html");
  const noVideoKey = await key({ key: "k", code: "KeyK" });
  check("快捷键：没有视频的页面不拦", !noVideoKey, noVideoKey);

} finally {
  console.log(`\n${pass} passed, ${fail} failed`);
  await task.finish({ keep: [] });
  server.close();
  if (fail) process.exitCode = 1;
}
