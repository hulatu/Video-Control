# 测试

## 跑法

```sh
./tests/run.sh
```

依赖 [ego-browser](https://github.com/hulatu/ego-browser)（用它的 `ego-browser nodejs` TaskSpace API 驱动 Chromium）。不需要装 Playwright / Puppeteer。

## 它做什么

1. 用本地 HTTP server 提供 `tests/fixtures/`，其中 `csp.html` 和 `trusted-types.html` 带响应头：
   - `csp.html`：`style-src 'self'`，验证样式走 `adoptedStyleSheets`
   - `trusted-types.html`：`require-trusted-types-for 'script'`，验证脚本不再用 `innerHTML`
2. 通过 CDP `Page.addScriptToEvaluateOnNewDocument` 在 **document-start** 注入 `Video-Fullscreen.user.js`，模拟真实的 `@run-at document-start`。
3. 发合成 `KeyboardEvent`（PiP 用例用真实点击 + 真实 `keyboard.press` 拿用户激活），检查 DOM 状态。

## 覆盖

| # | 用例 |
| --- | --- |
| 1 | 没有视频：Esc / F2 不被拦，不插 UI |
| 2 | CSS 兜底进入 / 退出 |
| 3 | 兜底中 SPA 换页删掉视频：自动解锁 |
| 4 | 4K 视口 + 900×506 视频：Esc 能进兜底 |
| 5 | 通用按钮（`aria-label=网页全屏`）被点到 |
| 6 | `active` 类按钮仍然被点到 |
| 7 | 被浮层盖住的按钮不点，改走兜底 |
| 8 | 只有 `title=全屏` 的真全屏按钮不误点 |
| 9 | 模态 `<dialog>` 开着时 Esc 让给站点 |
| 10 | 视口外的 `aria-modal` 不算开着 |
| 11 | 父级 `opacity:0` 的抽屉不算开着 |
| 12 | 播放器容器被提升，控制条跟着到底部 |
| 13 | Shadow DOM：不悬停也能找到视频、样式进 shadow root、能退出 |
| 14 | 严格 CSP：兜底样式和 UI 样式都生效 |
| 15 | Trusted Types：脚本能跑、兜底生效 |
| 16 | 兜底中 F2 进 PiP：先清兜底；再按 F2 退出 |
| 17 | 通用匹配不会点到脚本自己的按钮 |
| 18 | Shadow DOM 里的原生「网页全屏」按钮被点到 |
| 19 | Shadow DOM 里的 `<dialog>` / `aria-modal` 开着时 Esc 不拦 |
| 20 | 多播放器：只点当前视频所在播放器的按钮 |
| 21 | 触屏点视频能唤出按钮条 |
| 22 | 网页全屏按钮的 `aria-pressed` / 文案跟着状态变 |
| 23 | 播放速度：按钮浮出、面板选 1.5×、toast、Esc 关面板 |
| 24 | 固定速度：站点重置拉回、新视频套用、跨页面记忆、取消固定 |
| 25 | YouTube 快捷键：K 播放/暂停、J/L、方向键、0–9、音量/静音、逐帧、Shift+,/. 调速并与固定速度联动、`?` 帮助、输入框/修饰键/无视频放行、播放器外壳 role=button（YouTube Shorts）时空格仍控制播放 |
| 26 | 2.9 样式：CSP 下新按钮圆角生效；UI 懒创建后原有全部行为回归 |

## 加用例

- 静态页面放 `tests/fixtures/`。
- 在 `tests/run.js` 里加 `open("xxx.html")` + `press("Escape")` + 断言。
- 需要特殊响应头的页面，在 `run.js` 的 server 里按文件名加 `content-security-policy`。
