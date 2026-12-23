<div align="center">

# 🎬 视频快捷键控制台

**一个 Tampermonkey 用户脚本：按 `Esc` 让视频铺满窗口，按 `F2` 塞进画中画，还能调速度、固定速度，以及一整套 YouTube 风格播放快捷键。**

[![version](https://img.shields.io/badge/version-2.9.1-1b1917?style=flat-square)](Video-Fullscreen.user.js)
[![userscript](https://img.shields.io/static/v1?label=%E7%B1%BB%E5%9E%8B&message=UserScript&color=2f7d5d&style=flat-square)](https://www.tampermonkey.net/)
[![scope](https://img.shields.io/static/v1?label=%E9%80%82%E7%94%A8&message=%E4%BB%BB%E6%84%8F%E7%AB%99%E7%82%B9&color=4c6ef5&style=flat-square)](#-先找官方按钮没有再自己动手)
[![license](https://img.shields.io/static/v1?label=%E8%AE%B8%E5%8F%AF&message=MIT&color=1b1917&style=flat-square)](LICENSE)

**[⬇️ 安装](https://raw.githubusercontent.com/hulatu/Video-Fullscreen/main/Video-Fullscreen.user.js)** ・
**[⚡ 两个键](#-两个键)** ・
**[🎛 想微调](#-想微调)** ・
**[🚧 注意](#-注意)**

</div>

![鼠标停在视频上，右上角浮出按钮条（网页全屏 / 画中画 / 速度）](screenshots/hover.png)

## 📑 目录

| 想了解 | 看这里 |
| --- | --- |
| 它解决什么问题 | [🎯 一句话](#-一句话) |
| 有哪些快捷键 | [⚡ 两个键](#-两个键) |
| 为什么有的站点更好用 | [🥇 先找官方按钮，没有再自己动手](#-先找官方按钮没有再自己动手) |
| 不想按键盘 | [🖱 不按键盘也行](#-不按键盘也行) |
| 调速度 / 固定速度 | [⏩ 调速和固定速度](#-调速和固定速度) |
| 播放快捷键 | [🎹 YouTube 风格快捷键](#-youtube-风格快捷键) |
| 会不会跟站点打架 | [🛡 不添乱](#-不添乱) |
| 怎么装 | [🚀 装法](#-装法) |
| 想自己调 | [🎛 想微调](#-想微调) |
| 坏了 / 不生效 | [🚧 注意](#-注意) |
| 怎么跑回归测试 | [🧪 自动测试](#-自动测试) |

## 🎯 一句话

「网页全屏」这个按钮，在大多数视频站上都藏在播放器右下角的控制条里：先把鼠标移进去、等控制条浮出来、再点那个小小的图标。有些站干脆没有这个按钮，只有「全屏」（会真的接管整个屏幕，切换窗口就得退出）。

这个脚本把这件事变成一个键：**`Esc`**。

- 站点有官方网页全屏按钮 → 直接帮你点它（B 站、YouTube、斗鱼、虎牙、腾讯视频、爱奇艺、Twitch、西瓜视频）
- 没写进名单的站点 → 先按 `aria-label` / `title` / class 里的「网页全屏 / 影院模式」自动找按钮
- 还是找不到 → 用 CSS 把 `<video>` 撑满视口，页面其余部分让开

再送你一个 `F2` 进画中画，和一个鼠标移上去就浮出来的按钮条。

## ⚡ 两个键

| 按键 | 做什么 | 什么时候不接管 |
| --- | --- | --- |
| `Esc` | 网页全屏 / 退出 | 光标在输入框里・页面上开着弹窗或菜单・已经在系统全屏・页面上没有像样的视频 |
| `F2` | 画中画 / 退出 | 光标在输入框里・页面上没有像样的视频 |

带 `⌘` / `Ctrl` / `Alt` / `Shift` 的组合键、输入法正在组字时，两个键都不接管。

两个键都是「先判断自己该不该管，再决定要不要拦」。判断结果是「不该管」时，脚本**什么都不做**，按键原样交给站点 —— 不会出现「我按 Esc 想关弹幕输入框，结果视频全屏了」。

## 🥇 先找官方按钮，没有再自己动手

| 站点 | 点的哪个按钮 | 备注 |
| --- | --- | --- |
| bilibili.com | `.bpx-player-ctrl-web`<br>`.squirtle-video-pagefullscreen`<br>`.bilibili-live-player-video-controller-web-fullscreen-btn-span` | 普通视频 / 番剧 / 直播 三种播放器各有一套；能识别 `body.webscreen-fix` |
| youtube.com | `.ytp-size-button` | 影院模式；能识别 `<ytd-watch-flexy theater>` |
| twitch.tv | 旧版：`button[data-a-target="player-theatre-mode-button"]`<br>现版：按钮没有 `data-a-target`，靠自动匹配 `aria-label` 里的「影院模式 / Theatre Mode」 | 影院模式；能识别 `.persistent-player--theatre` |
| ixigua.com | `.xgplayer-cssfullscreen` | XGPlayer 的 css fullscreen；能识别 `.xgplayer-is-cssfullscreen` |
| douyu.com | `div[title="网页全屏"]`<br>`.layout-Player-toolbar-webFull` | |
| huya.com | `.player-fullpage-btn` | |
| v.qq.com | `.txp_btn_fake` | |
| iqiyi.com | `.iqp-btn-webscreen` | |
| 其余所有站点 | 自动找 `aria-label` / `title` / `data-*` / class 里带「网页全屏 / 影院模式 / Web Fullscreen / Theatre Mode」的按钮 | 找不到才走 CSS 兜底 |

**为什么优先点官方按钮**：那是站点自己实现的全屏，弹幕层、控制条、弹幕输入框、播放进度都由它自己摆好，比自己拿 CSS 撑大可靠得多。CSS 兜底只是「这站没有官方按钮」时的备胎。

**进入和退出都接管**：B 站、YouTube、Twitch 能读站点自己的状态，所以提示会说准「已进入 / 已退出」；已经用站点按钮进了网页全屏，再按 `Esc` 也能退出。进入后站点把控制条藏起来（`display: none`）时，脚本仍然找得到按钮并点它。

> 2.3 现场点过的是 YouTube、B 站、Twitch（直播频道，靠 `aria-label` 自动匹配），以及芒果 TV 的「按钮被盖住 → 走 CSS 兜底」路径；斗鱼 / 虎牙 / 腾讯视频 / 爱奇艺沿用 2.2 的选择器，本次没有重新点。西瓜视频的 XGPlayer 类名来自播放器文档；本机桌面页被重定向到移动版，没能实测到按钮。

兜底现在先找**播放器容器**：和视频基本同尺寸、带控制条 / 弹幕层兄弟节点的最近祖先。找得到就把容器撑满（`position: fixed` + `100vw × 100vh`），控制条、弹幕、字幕按钮会跟着走；找不到才退回 `<video>` 本身。祖先链清掉 `transform` / `filter` / `contain` / `will-change` / `perspective`（很多站的播放器被包在这类容器里，不清掉 `fixed` 会失效），再锁住 `body` 滚动。按 `Esc` 原样退回。

视频在**开放 Shadow DOM** 里也能处理：脚本会穿透 shadow 边界找 `<video>` 和按钮，兜底样式注入到对应的 shadow root，祖先链跨 `shadowRoot.host` 继续往上清。

![兜底全屏：视频铺满视口，其余页面元素让开](screenshots/fullscreen.png)

## 🖱 不按键盘也行

鼠标停在视频上（触屏点一下也行），右上角会浮出磨砂玻璃按钮条，停手 2.5 秒自动收起。

![按钮条与速度面板细节](screenshots/bar.png)

- 按钮放在 **Shadow DOM** 里，站点再激进的 `button { ... }` 也影响不到它，反过来它也不会污染站点样式
- 鼠标移到按钮条上会重新计时，不会在你要点的瞬间消失
- 网页全屏 / 画中画开着的时候，按钮文案会变、`aria-pressed` 也会跟着变；触屏上按钮会加大点击区
- 需要完全关掉某个站：`CFG.disabledHosts`

## ⏩ 调速和固定速度

按钮条最右边是速度按钮（速度表图标 + `1×`），点开是这个面板：

- 预设倍速：`0.5×` / `0.75×` / `1×` / `1.25×` / `1.5×` / `1.75×` / `2×` / `2.5×` / `3×`，当前速度会高亮
- 下方是 **固定速度** 开关（2.7 新增）

**调速**：点一个预设倍速，当前视频立刻变到那个速度，按钮上的数字跟着改。未固定时脚本不拦站点自己的速度变化（比如站点自带倍速菜单或换集后重置为 1×）。

**固定速度**：打开面板右上角的开关后，速度按钮变成蓝色锁图标，脚本会：

- 站点把视频改回 1×（换集、换源、重新加载、站点脚本重置）→ 自动改回选定速度
- 页面上新出现的视频开始播放 → 自动套用选定速度
- 按站点记在 `localStorage`（`mvfs:speed:v1`）：同一个站点刷新 / 重新打开页面后仍然保持固定；换站点默认不继承，避免在别的站莫名其妙变 2×（想关掉记忆把 `CFG.rememberSpeed` 设为 `false`）

面板开着时按钮条不会自动收起；按 `Esc` 先关面板（不会顺手把视频全屏），或点面板外面收起。固定速度只纠正 `playbackRate`，不改视频内容和站点自带的倍速菜单。

## 🎹 YouTube 风格快捷键

2.8 把 YouTube 上常用的播放快捷键搬到了所有站点（只要页面上有像样的 `<video>`）：

| 按键 | 做什么 |
| --- | --- |
| 空格 / `K` | 播放 / 暂停 |
| `J` / `L` | 快退 / 快进 10 秒 |
| `←` / `→` | 快退 / 快进 5 秒 |
| `↑` / `↓` | 音量 +5% / -5%（静音时按 `↑` 会自动取消静音） |
| `M` | 静音 / 取消静音 |
| `0`–`9` | 跳到 0%–90% 的进度 |
| `,` / `.` | 暂停时上一帧 / 下一帧（按 30fps 估算，`CFG.frameStep` 可调） |
| `Shift` + `,` / `.`（`<` / `>`） | 速度降 / 升一档，走 `CFG.speeds` 里的预设；固定速度开着时改的是固定目标并自动保存 |
| `?` | 提示条里列出快捷键 |

按下后底部提示条会给出反馈（如「快退 10 秒」「音量 55%」「播放速度 1.5×」）。和前面两个键一样，这些快捷键会先判断该不该管：

- 输入框 / 可编辑区域里、输入法组字时、带 `Ctrl` / `⌘` / `Alt` 的组合键 → 原样放行
- 页面上开着弹窗 / 菜单 / 展开的对话框 → 原样放行
- 焦点在按钮、链接、复选框等控件上时，空格留给控件自己激活（播放器外壳如 YouTube Shorts 的 `role="button"` 容器包着视频时不算，空格仍控制播放）
- 页面上没有够大的视频 → 一个键都不拦
- 长按只算一次，自动重复会被吞掉，不会连跳十几次

**没有加进来的**：`F` 全屏、`T` 影院模式、`C` 字幕、`I` 迷你播放器、`Shift+N/P` 下一个视频这些是站点私有功能，交给站点自己处理；本脚本的网页全屏是 `Esc`，画中画是 `F2`。

> 左/右/上/下和空格在「有视频的页面」上会被脚本接管（和 YouTube 一致），如果某个站用这些键做别的事，或在有视频的文章页想用方向键滚动，把 `CFG.shortcuts` 设为 `false` 就能整套关掉。

## 🛡 不添乱

这类「接管全局按键」的脚本最容易招人烦，所以 2.1–2.8 把大部分功夫花在「什么时候不管」上：

| 情况 | 脚本的反应 |
| --- | --- |
| 页面上没有视频 / 没用到按钮条 | **一个 DOM 节点都不插**，连 Shadow DOM 和样式都不创建（2.9 懒创建） |
| 视频太小（不到视口 15%，或任一边不足 150px） | 当作没有视频，`Esc` 不拦、按钮不浮 |
| 光标在文本 `<input>` / `<textarea>` / `<select>` / `contenteditable` 里（包括 Shadow DOM 里的） | 完全不插手：不失焦、不拦按键（写评论时按 `Esc` 想取消，就该取消） |
| 页面上开着弹窗 / 菜单：模态 `<dialog>`、`aria-modal`、popover，或焦点在展开的菜单 / 对话框里 | `Esc` 交给站点去关它，不拦。视频本身就在弹窗里时（比如 X 的媒体查看器）也一样 —— 要全屏就点按钮条 |
| 只挂着隐藏的抽屉 / 弹窗：父级 `opacity:0`、被移出视口、`aria-hidden` / `inert` | 不算「开着」，`Esc` 照常全屏（2.4 修） |
| Shadow DOM 里的弹窗 / `<dialog>` / `aria-modal` | 也识别，`Esc` 交给站点（2.6 修） |
| 带修饰键（`⌘Esc`、`Ctrl+F2` …）・输入法正在组字 | 不拦 |
| 长按 `Esc` / `F2` | 只算一次，后面的自动重复也吞掉，不会反复进出全屏 |
| 已经在系统全屏（`F11` 或原生全屏） | 交给浏览器自己退，脚本不抢 |
| 兜底全屏中，视频被站内换页摘掉了 | 250ms 内自动解开滚动锁，不用再按 `Esc`；按 `Esc` 也能退（2.4 修） |
| 官方按钮被别的内容盖住（控制条没唤出来，比如芒果 TV） | 不点它，改用 CSS 兜底；不会「吞掉 `Esc` 但什么也没发生」 |
| 已经在站点的网页全屏里，控制条又被藏起来 | 仍然点得到（`display: none` 也能 `.click()`），退出网页全屏 |
| 兜底全屏中按 `F2` 进画中画 | 先退出兜底再进 PiP，页面不留黑底和滚动锁（2.4 修） |
| 视频在开放的 Shadow DOM 里 | 能找、能撑满、能退出；`closed` shadow root 不行（2.5） |
| 页面上有多个播放器 | 优先当前视频所在的播放器，不点到旁边那个（2.6） |
| 站点有严格 CSP / Trusted Types | 样式走 `adoptedStyleSheets`，脚本不碰 `innerHTML`（2.5） |
| 兜底时站点有自己的控制条 / 弹幕层 | 优先把播放器容器一起撑大，而不是只搬 `<video>`（2.5） |
| 页面上只有角落的预览小视频、却挂着原生按钮 | 不接管，`Esc` 不拦 |
| 按了 `Esc` 但判断不该管 | 不 `preventDefault`、不 `stopPropagation`，站点照常收到 |

另外两个小决定：

- `z-index` 用 `2147483000` 而不是 `2147483647` —— 留一格给站点自己的弹层，不至于被按钮条盖住
- 「视频够不够大」只有**一把尺子**（`bigEnough()`），按钮浮出、`Esc`、画中画三处共用。早期版本这里各写各的，会出现「按钮出来了但按 `Esc` 没反应」的自相矛盾

## 🚀 装法

1. 装 [Tampermonkey](https://www.tampermonkey.net/)（Chrome / Edge / Firefox 商店都有；Safari 用 [Userscripts](https://apps.apple.com/app/userscripts/id1463298887)）。
2. 点 **[Video-Fullscreen.user.js](https://raw.githubusercontent.com/hulatu/Video-Fullscreen/main/Video-Fullscreen.user.js)** —— 会弹出安装页，点「安装」。
3. 随便打开一个视频，按 `Esc`。

> 脚本头里写了 `@updateURL` / `@downloadURL`，以后我推新版本，Tampermonkey 会自己提示更新。

装不上就手动来：Tampermonkey 面板 → 添加新脚本 → 把 `.user.js` 全文粘进去替换模板 → `Cmd/Ctrl + S`。

## 🎛 想微调

脚本开头有一个 `CFG`：

```js
const CFG = {
  uiHideDelay:      2500,   // 鼠标离开视频后多久收起按钮（ms）
  toastDuration:    2200,   // 提示条停留时长（ms）
  minVideoArea:     0.15,   // 视频至少要占视口 15% 才认作「在看视频」
  minVideoSide:     150,    // 视频任一边小于这个值就不算（px）
  minReadableWidth: 640,    // 大屏兜底：宽 ≥ 640 且高 ≥ 360 也算
  minReadableHeight: 360,
  preferContainer:  true,   // 兜底时优先搬播放器容器；复杂播放器可设 false 只搬 video
  disabledHosts:    [],     // 这些域上完全不接管（支持子域）
  speeds:           [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3], // 速度面板里的预设倍速
  rememberSpeed:    true,   // 固定速度后按站点记住（localStorage）
  shortcuts:        true,   // YouTube 风格播放快捷键（空格/K、J/L、方向键、M、0-9、,/.、Shift+,/. 调速）
  frameStep:        1 / 30, // 逐帧步长（秒）
  zIndex:           2147483000
};
```

几个常见的改法：

- **按钮条太容易消失**：`uiHideDelay: 5000`
- **想要别的预设速度**（比如 `4`、`0.25`）：改 `speeds` 数组，范围会限制在 0.25–4×；`Shift+,/.` 也按这个数组一档一档跳
- **不想让固定速度跨页面记住**：`rememberSpeed: false`
- **不想要 YouTube 快捷键**：`shortcuts: false`
- **逐帧每次跳太多 / 太少**：改 `frameStep`（默认 `1/30` 秒，按 24fps 视频可设 `1/24`）
- **小窗口 / 分屏下 `Esc` 不生效**：说明视频没到视口 15%，把 `minVideoArea` 调到 `0.08`
- **4K / 大屏上 `Esc` 不生效**：2.4 已经用 `minReadableWidth` / `minReadableHeight` 兜底；还不生效就把它们降到视频实际尺寸以下（比如 `480` / `270`）
- **怕误伤页面上的小广告视频**：把 `minVideoArea` 提到 `0.3`，或把 `minReadableWidth` 提到 `960`
- **某些站的控制条位置不对**（比如芒果 TV）：把 `preferContainer` 设为 `false`，只搬 `<video>`，控制条会留在原位（至少还看得见）
- **某个网站完全不想接管**：`disabledHosts: ['example.com']`，子域也会一起关掉
- **提示条太短 / 太长**：调 `toastDuration`
- **按钮条挡住了站点自己的控件**：`zIndex` 调低一档

**想加一个站点**（等站点改版换了类名也一样）：在 `siteRules` 里加一行就行，`host` 用 `includes` 匹配，`webBtn` 可以是逗号分隔的多个选择器；知道它怎么判断「正在网页全屏」的话，再补一个 `isOn`，提示就能说准进入 / 退出：

```js
{
  host: 'example.com',
  webBtn: '.player-btn-webscreen',
  isOn: () => document.body.classList.contains('is-webscreen')
},
```

加完不用重启浏览器，Tampermonkey 里保存即生效。

## 🚧 注意

- **只管 `<video>`**：iframe 里的播放器抓不到（脚本带了 `@noframes`，不在每个 iframe 里跑），所以「嵌在别的页面里的 YouTube」这类场景不生效。
- **兜底全屏是 CSS，不是真全屏**：浏览器地址栏还在，按 `F11` 才是真全屏。好处是切换窗口不会被退出。
- **画中画可能被拒**：DRM 视频（Netflix 之类）、跨域视频、或者站点写了 `disablePictureInPicture` 的，浏览器会直接拒绝，脚本会提示「进入画中画失败：NotAllowedError」或「这个视频不支持画中画」。
- **站点改版会失效**：`siteRules` 里的选择器一变，那个站点就退化成 CSS 兜底（仍然可用，只是没官方按钮那么完美）。改选择器即可。
- **自动识别靠标签**：只认「网页全屏 / 影院模式 / Web Fullscreen / Theatre Mode」，不认单独的「全屏」—— 后者是真全屏。站点如果只画了一个没有 `aria-label`、`title`、class 线索的图标，还是会退到 CSS 兜底。
- **有些按钮只认真实鼠标点击**：比如芒果 TV 的网页全屏按钮对脚本合成点击没反应。脚本会检查按钮有没有被页面内容盖住，被盖住就改走 CSS 兜底，不会空吞 `Esc`。
- **关闭的 Shadow DOM 抓不到**：只支持 `attachShadow({ mode: 'open' })` 的播放器；`closed` 的看不到内部，和 iframe 一样只能靠站点自己的按钮。
- **固定速度只能改 `<video>` 的 `playbackRate`**：如果站点换集 / 加载新视频后脚本没有拿到事件（比如播放器在 `closed` Shadow DOM 或 iframe 里），固定速度可能晚一拍才生效；站点如果自己在 `ratechange` 里反复抢速度，脚本一秒内最多纠正 30 次后放弃这一轮，避免卡死页面。
- **快捷键只控制 `<video>` 本身**：播放 / 暂停 / 进度 / 音量 / 倍速都直接改原生 `<video>`，站点自定义播放器如果不用原生属性（少见），可能不同步；帧率拿不到时逐帧按 30fps 估算。
- **快捷键会和站点自己的快捷键重叠**：只对「有够大视频」的页面生效，输入框 / 弹层 / 修饰键都放行；如果某个站用 `j/k/l/m/方向键` 做别的，设 `CFG.shortcuts: false` 关闭。
- **不联网、不读内容**：脚本不发起任何请求，只找 `<video>`、算尺寸、点按钮、读写本地的固定速度偏好。

## 🧪 自动测试

```sh
./tests/run.sh
```

用 [ego-browser](https://github.com/hulatu/ego-browser) 的 `ego-browser nodejs` 驱动 Chromium：在 document-start 注入脚本，本地 HTTP server 提供 fixtures（`csp.html` 和 `trusted-types.html` 带响应头）。当前 **62 个断言全过**：

```
62 passed, 0 failed
```

覆盖：没有视频时两个键都不拦、兜底进入 / 退出、`aria-pressed` 跟着变、触屏唤出按钮、SPA 自动解锁、4K 视口、通用 / `active` / 被盖住 / 真全屏按钮、多播放器、模态与隐藏抽屉（含 Shadow DOM 里的 `<dialog>` / `aria-modal`）、播放器容器、Shadow DOM（兜底和原生按钮）、严格 CSP、Trusted Types、PiP 与兜底互斥、不误点自己的按钮、调速与固定速度（重置拉回、新视频套用、跨页面记忆、Esc 关面板）、YouTube 快捷键（K、J/L、方向键、0–9、音量/静音、逐帧、Shift+,/. 调速与固定速度联动、`?` 帮助、输入框/修饰键/无视频放行）。用例清单和加法见 `tests/README.md`。

> 真实站点的回归（YouTube / B 站 / Twitch / 芒果 TV）仍然手动点，自动测试只覆盖本地 fixture。

## 🧪 兼容性

在 Chrome（Helium 157）+ Tampermonkey 下开发。2.1 用一个本地演示页 + CDP 跑了 8 组行为断言，全部通过：

```
1. 没有视频的页面：Esc 不被拦、一个节点都没插        ✓
2. 有视频、无官方按钮：Esc 走 CSS 兜底，再按退出      ✓
3. 有官方按钮：Esc 点按钮，不走 CSS 兜底              ✓
4. 鼠标移到视频上：按钮条浮出、定位正确               ✓
5. 点按钮条上的「网页全屏」：进入兜底全屏             ✓
6. 输入框里按 Esc：焦点不动、不触发全屏               ✓
7. 鼠标停在按钮条上：自动收起计时被推迟               ✓
8. 页面上只有小视频：不浮按钮、Esc 也不拦             ✓
```

2.2 在模拟页面上跑了 20 个用例，同一套用例新旧两版对照（真实站点的回归仍需在浏览器里各点一遍）。新增行为：

```
 9. 没有视频的页面：F2 不被拦（2.1 会吞掉）                    ✓
10. 开着模态 <dialog> / aria-modal 弹窗：Esc 不被拦             ✓
11. 焦点在展开的菜单 / aria-expanded 按钮上：Esc 不被拦         ✓
12. 只挂着隐藏的弹窗（opacity 0）：Esc 照常全屏                 ✓
13. 兜底全屏中视频被摘掉：Esc 仍能退出、解锁滚动               ✓
14. 兜底全屏中开着模态 <dialog>：Esc 让给它；
    只有被盖住的 aria-modal：照常退出                           ✓
15. 官方按钮存在但没渲染、页面没视频：不抢 Esc                 ✓
16. 带修饰键 / 输入法组字：不拦                                ✓
17. 长按 Esc：只切换一次，重复事件被吞掉                       ✓
18. 焦点在 Shadow DOM 里的输入框：不拦；在音量滑块上：照常全屏 ✓
19. 提示条是 role=status，先清空、下一帧写字                   ✓
20. 不支持 :modal 的旧浏览器也能认出模态弹窗                   ✓
```

2.3 的验收分两部分：

- **真实站点**（CDP 注入脚本 + 真实按键）：YouTube 进入影院模式 / 再按退出 / 用站点按钮先进入再按 `Esc` 退出；B 站网页全屏同样三组；B 站进入后把控制条 `display: none` 仍能退出；Twitch 直播频道进入 / 退出影院模式（按钮没有 `data-a-target`，走 `aria-label` 自动匹配）；芒果 TV 的控制条没唤出时按钮被页面盖住，脚本改走 CSS 兜底而不是空吞 `Esc`。
- **本地模拟页**：没有视频时 `Esc` / `F2` 都不拦；兜底全屏进入 / 退出；模态弹窗开着时 `Esc` 放行；带 `aria-label="网页全屏"` 的按钮会被点到；只有 `title="全屏"` 的真全屏按钮不会被误点；按钮被浮层盖住时不点、改兜底。

> 2.3 的 YouTube 修复是真的抓到一个大 bug：YouTube 开了 Trusted Types（`require-trusted-types-for 'script'`），旧版往 Shadow DOM 赋 `innerHTML` 会直接抛 `TypeError`。异常发生在 IIFE 里，`__mvfsLoaded` 却已经置 `true`，结果整个脚本在 YouTube 上**一行都没跑起来** —— 不浮按钮、`Esc` 不接管、控制台还没有明显报错。2.3 全部改成 `createElement` / `textContent`，不再碰 `innerHTML`。

2.4 修的是五个 P0，都在本地 fixture / 真实站点上回归过：

```
21. 兜底中 SPA 换页删掉视频：250ms 内自动解锁，不用再按 Esc        ✓
22. 4K 视口（3840×2160）+ 900×506 视频：Esc 能进兜底               ✓
23. 通用按钮带 active 类：按钮被点到，不再被状态词误伤             ✓
24. 兜底中按 F2：PiP 成功时兜底已清、滚动锁已解                     ✓
25. 视口外的 aria-modal / 父级 opacity:0 的抽屉：不再拦 Esc         ✓
26. 回归：YouTube / B 站 / Twitch 直播进入退出正常                  ✓
27. 回归：本地 10 个用例（无视频、兜底、通用按钮、被盖住按钮、
    状态容器、真全屏按钮、模态弹窗）全部通过                        ✓
```

> Twitch 的控制条包在 `<section aria-hidden="true">`（skip-link 容器）里，2.4 的 `aria-hidden` 判断只放在弹层检查里，没有一刀切到按钮上 —— 否则 Twitch 会误退到 CSS 兜底。

2.5 把第二批收进自动化测试：

- **真实站点**（document-start 注入）：YouTube / B 站 / Twitch 直播进入退出正常；芒果 TV 走 CSS 兜底正常。
- **自动测试**：2.5 当时 `./tests/run.sh` → **28 passed, 0 failed**；2.6 已扩到 34 个断言。
- **新增覆盖**：播放器容器（控制条跟着到底）、开放 Shadow DOM（找视频 / 按钮、样式注入 root、跨 host 清祖先）、严格 CSP（`adoptedStyleSheets`）、Trusted Types，以及「通用匹配不会点到脚本自己的按钮」。

用到的都是 2018 年以后就稳定的东西（Shadow DOM、`composedPath()`、`aspect-ratio` 之外的基本 CSS）。样式注入优先 `adoptedStyleSheets`（Chrome 73+ / Firefox 101+ / Safari 16.4+），更老的浏览器回退 `<style>`；严格 CSP 下需要前者。

<details>
<summary><b>🔧 2.1 相对 1.x 改了什么</b></summary>

| 项 | 1.x | 2.1 |
| --- | --- | --- |
| 元数据 | `@exclude` / `@grant` / `@run-at` 各写了两遍 | 去重，补 `@license` `@noframes` `@updateURL` |
| 注入 | 每个页面都塞 UI 和样式 | 用到才塞；没视频的页面零注入 |
| UI 样式 | 整页 CSS，容易被站点样式污染 | Shadow DOM + `:host { all: initial }` |
| 输入框里的 `Esc` | `blur` 掉输入框再吞掉按键 | 完全不插手（以前写评论会莫名丢焦点） |
| 鼠标移动 | 每次 `mousemove` 都读 `offsetWidth`，强制重排 | 节流 80ms + 缓存宽度 |
| 视频判定 | 各分支各写一套 | 统一 `bigEnough()` |
| 兜底全屏 | `object-fit` 只写在 `video` 后代上，`<video>` 自己全屏时会被拉变形 | 直接写在 `.mv-fallback-fs` 上，16:9 进 16:10 不再纵向拉伸 |
| `z-index` | `2147483647` | `2147483000`，给站点弹层留一格 |
| 按钮条 | 只在视频上浮出，移到按钮上就消失 | 移到按钮上会续命 |
| 画中画文案 | 不随状态变 | 进出画中画自动改文案 |
| 控制台 | 每次注入都 `console.warn` | 静默 |

</details>

<details>
<summary><b>🔧 2.2 相对 2.1 改了什么</b></summary>

| 项 | 2.1 | 2.2 |
| --- | --- | --- |
| `F2` | `doPiP` 是 async，返回的 Promise 永远为真 —— **任何页面**的 `F2` 都被吞掉 | 同步判断要不要管，没有视频就放行 |
| 弹窗 / 菜单开着时的 `Esc` | 一律抢走，连原生 `<dialog>` 都关不掉 | 交给站点去关 |
| 官方按钮没渲染 | 退回 `btns[0]`，没在看视频也抢 `Esc` | 只认渲染出来的按钮 |
| 兜底全屏中视频被摘掉 | `Esc` 找不到视频就放行，滚动锁解不开 | 先退出，再说别的 |
| 修饰键 / 输入法 / 长按 | 不区分 | 修饰键与组字不拦；长按只算一次 |
| 输入框判断 | 看不进 Shadow DOM；`<select>` 不算；音量滑块也算「在打字」 | 钻进 Shadow DOM；补 `<select>`；按钮类 `<input>` 不算 |
| 兜底全屏 | 只清 `transform` | 再清 `filter` / `contain` / `will-change` / `perspective`；高度补 `100dvh` |
| 读屏 | 图标会被念出来；提示条听不到 | 图标 `aria-hidden`，按钮带 `aria-keyshortcuts`，提示条 `role="status"` |
| 「退出画中画」 | 按钮条宽度用旧缓存，会冲出视频右缘 | 文案变了就重新量 |

</details>

<details>
<summary><b>🔧 2.3 相对 2.2 改了什么</b></summary>

| 项 | 2.2 | 2.3 |
| --- | --- | --- |
| YouTube | 被 Trusted Types 拦在 `innerHTML`，整个脚本没跑起来 | 改用 `createElement` / `textContent`，YouTube 正常 |
| 站点名单 | 6 个站点，其余全靠 CSS | 加 Twitch、西瓜视频；站点没写进名单时，按无障碍标签自动找「网页全屏 / 影院模式」按钮 |
| 进入 / 退出 | 盲点按钮，提示一律「已切换网页全屏」 | B 站 / YouTube / Twitch / 西瓜视频读站点状态，提示说准「已进入 / 已退出」 |
| 已用站点按钮进入网页全屏 | 按钮被站点藏起来就找不到，可能叠一层 CSS 兜底 | 按钮藏起来也点得到；实在没有按钮就把 `Esc` 让给站点 |
| 原生按钮被页面内容盖住 | 照样 `.click()`，吞掉 `Esc` 却什么也没发生 | 先用 `elementFromPoint` 检查，不可点就改走 CSS 兜底 |
| 没有像样的视频、却有原生按钮 | 先点按钮、后找视频，首页预览播放器也会被接管 | 先确认有大视频，再点按钮 |
| 提示条 / 按钮 DOM | `innerHTML` | `createElement` / `replaceChildren`，兼容 Trusted Types |

</details>

<details>
<summary><b>🔧 2.4 相对 2.3 改了什么</b></summary>

| 项 | 2.3 | 2.4 |
| --- | --- | --- |
| 兜底状态 | `state.fallback` 布尔值，SPA 换页后会和 DOM 脱节 | 从 `.mv-fallback-fs` 读；兜底期间用 MutationObserver + `popstate` 检查，视频没了自动解锁 |
| 大屏判据 | 只看「≥ 视口 15%」；4K 屏上 960×540 只有 6% | 面积不够时再看绝对尺寸（640×360）和宽度占比，大屏 / 宽银幕也能接管 |
| 通用按钮的 `active` 类 | 带 `active` / `--active` / `is-active` 的按钮被当成状态容器，直接跳过 | 按钮类优先；只有 `is-` 开头且没有 btn / control 等控件词的纯状态容器才排除 |
| 隐藏弹层 | 只看元素自己的 opacity | `checkVisibility` 连祖先 opacity / visibility 一起看；视口外、`aria-hidden` / `inert` 的抽屉不算「开着」 |
| 画中画 | 兜底中进 PiP，页面留着黑底和滚动锁 | `enterpictureinpicture` 时先清兜底，再进 PiP |
| Twitch 控制条 | `aria-hidden` 一刀切会误伤 skip-link 容器里的按钮 | `aria-hidden` / `inert` 只用于弹层检查，不用于按钮 |

</details>

<details>
<summary><b>🔧 2.5 相对 2.4 改了什么</b></summary>

| 项 | 2.4 | 2.5 |
| --- | --- | --- |
| 运行时机 | `@run-at document-end`，站点监听器可能先注册 | `@run-at document-start`，一进来就挂键盘监听 |
| 初始化标志 | 开头就置 `__mvfsLoaded = true` | 初始化成功后才置位，异常不会再被这个标志掩盖 |
| Shadow DOM | 只有鼠标悬停能抓到 shadow 里的视频 | `mainVideo` / `nativeBtn` / `genericBtn` 都穿透开放 shadow root；兜底样式注入对应 root，祖先链跨 `host` 继续清 |
| 严格 CSP | `<style>` 注入会被 `style-src` 拦 | 优先 `adoptedStyleSheets`，老浏览器回退 `<style>` |
| CSS 兜底目标 | 只搬 `<video>`，站点控制条 / 弹幕留在原位 | 优先搬同尺寸、带控制层的播放器容器；找不到才退回视频 |
| 自匹配 | 深查询会找到脚本自己的「网页全屏」按钮 | `deepQueryAll` 跳过 `#mvfs-ui` / `#mvfs-toast` |
| 测试 | README 里的手工清单 | `tests/run.sh`，28 个断言可重复运行 |

</details>

<details>
<summary><b>🔧 2.6 相对 2.5 改了什么</b></summary>

| 项 | 2.5 | 2.6 |
| --- | --- | --- |
| Shadow DOM 弹层 | `anyShown` / `topLayerOpen` 只看 light DOM，shadow `<dialog>` / `aria-modal` 被忽略 | 改成 light-first + `deepQueryAll`；再检查 shadow host 的 `aria-hidden` / `opacity` / `inert` |
| 多播放器 | `genericBtn` 按文档顺序取第一个按钮，可能点到旁边播放器 | 先看当前视频的 `closest('[class*=player]')`，找不到才全局 |
| 复杂播放器 | 容器提升一刀切，芒果 TV 控制条会被推出视口 | `CFG.preferContainer`，可设 `false` 只搬 `<video>` |
| 触屏 | 只有 `mousemove` 出按钮 | `pointerdown` 也能唤出；`pointer: coarse` 加大按钮 |
| 状态 | 网页全屏按钮文案不变、没有 `aria-pressed` | 文案和 `aria-pressed` 跟着状态变；PiP 也补 `aria-pressed` |
| 错误提示 | `进入画中画失败：NotAllowedError` | 映射成「先点一下视频再按 F2」等；toast 支持换行 / 限宽，停留 2.2s |
| 关闭开关 | 只能改代码 | `CFG.disabledHosts` |
| 域名匹配 | `hostname.includes(host)` | 精确 / 后缀匹配，`notyoutube.com` 不再命中 |
| 测试 | 28 个断言 | 34 个（新增 shadow 弹层、多播放器、触屏、aria） |

</details>

<details>
<summary><b>🔧 2.7 相对 2.6 改了什么</b></summary>

| 项 | 2.6 | 2.7 |
| --- | --- | --- |
| 播放速度 | 没有 | 按钮条新增 `⏱ 1×`，面板里 9 档预设（0.5×–3×），选中立即生效 |
| 固定速度 | 没有 | 面板里「固定速度」开关：站点重置速度、换源、新视频播放都会拉回选定速度；按站点记在 `localStorage`（`CFG.rememberSpeed`） |
| 状态显示 | — | 速度按钮实时显示当前倍速，固定时变蓝 + 🔒；站点自己改速度时按钮也跟着变 |
| 面板交互 | — | 开着时不自动收起；点外面 / 按 `Esc` 先关面板（不触发全屏）；靠近视口底部自动向上弹 |
| 监听 | — | `ratechange` / `play` / `loadedmetadata` 等媒体事件捕获 + Shadow DOM 里直接挂到 `<video>`；`ratechange` 反复抢速度有防死循环保护 |
| 测试 | 34 个断言 | 46 个（新增调速、固定、跨页面记忆、取消固定、Esc 关面板） |

</details>

<details>
<summary><b>🔧 2.8 相对 2.7 改了什么</b></summary>

| 项 | 2.7 | 2.8 |
| --- | --- | --- |
| 播放快捷键 | 只有 `Esc` / `F2` | 新增 YouTube 风格快捷键：空格/K 播放暂停、J/L ±10 秒、←/→ ±5 秒、↑/↓ 音量、M 静音、0–9 跳百分比、,/. 逐帧、`?` 帮助 |
| 速度快捷键 | 只能点面板 | `Shift+,` / `Shift+.`（`<` / `>`）按 `CFG.speeds` 降 / 升一档；固定速度开着时改固定目标并保存，站点重置仍会被拉回 |
| 放行规则 | — | 输入框 / 可选区、输入法组字、Ctrl/⌘/Alt 组合键、弹层菜单、没有大视频、焦点在按钮等控件上按空格，全部不拦；长按只算一次 |
| 键位覆盖 | — | `F` / `T` / `C` / `I` / `Shift+N/P` 等站点私有键交给站点；脚本自己的按钮条不再被 `overlayOpen()` 当成站点弹层 |
| 测试 | 46 个断言 | 62 个（新增 16 个快捷键断言；测试 server 补了 Range 请求支持视频 seek） |

</details>

<details>
<summary><b>🔧 2.9 相对 2.8 改了什么</b></summary>

| 项 | 2.8 | 2.9 |
| --- | --- | --- |
| 按钮条 | 三个独立圆角按钮 + emoji / 字符图标 | 一体化磨砂胶囊，统一内联 SVG 图标（全屏 / 画中画 / 速度 / 锁），状态用蓝色高亮，触屏自动加大点击区 |
| 速度面板 | 244px 宽，底部整行锁定按钮 | 228px 宽，顶部标题栏放紧凑锁定开关，高度更小，带弹出过渡动画 |
| 提示条 | 简单圆角 | 与按钮条同一套设计语言（深色磨砂 + 细描边 + 大圆角） |
| 懒创建 | 脚本加载就建好按钮 / 面板 / 两个 Shadow Root / CSS | 第一次悬停、按快捷键或需要提示时才创建；纯浏览页面零 UI 开销 |
| 媒体监听 | 页面常驻 8 个 document 监听，每个视频挂 8 个监听 | 用到 UI 或开启固定速度后才挂 6 个 document 监听；只有固定速度才直接挂视频监听 |
| 代码 | 约 67KB | 约 62KB，精简重复注释与冗余逻辑，功能不变 |
| 脚本名 | 视频网页全屏 / 画中画 | 视频快捷键控制台 |
| 测试 | 62 个断言 | 62 个（CSP 圆角断言随新样式更新） |

</details>

<details>
<summary><b>🔧 2.9.1 相对 2.9 改了什么</b></summary>

| 项 | 2.9 | 2.9.1 |
| --- | --- | --- |
| YouTube Shorts 空格 | 播放器外壳 `#player-container[role="button"]` 包着视频，被当成普通按钮放行，空格失效 | 包着视频的交互容器不再算普通控件，空格恢复播放 / 暂停；真正的按钮仍放行 |
| 测试 | 62 个断言 | 64 个（新增 2 个空格放行断言） |

</details>

## 📄 许可

[MIT](LICENSE) —— 随便改、随便用，出问题别找我。

> 最早是照着 [视频网页全屏](https://greasyfork.org/zh-CN/scripts/4870-maximize-video) 的思路改的，2.1 基本重写了一遍。
