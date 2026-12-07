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
  check("严格 CSP：UI 样式生效", csp.radius === "7px", csp);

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

} finally {
  console.log(`\n${pass} passed, ${fail} failed`);
  await task.finish({ keep: [] });
  server.close();
  if (fail) process.exitCode = 1;
}
