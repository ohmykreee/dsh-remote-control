# 手机端（Svelte）

[← AGENTS.md](../../AGENTS.md)

手机端源码在 `src/svelte`，构建到 `web/`，由 Host 的 LAN 端口提供。帧格式见 [`protocol.md`](protocol.md)，快速问答见 [`quickqa.md`](quickqa.md)。

## 入口与构建

- `src/svelte/index.html` → `main.ts` → `App.svelte`。
- Vite：`root = src/svelte`、`publicDir = static`、`build.outDir = web`、`assetsDir = assets`、`emptyOutDir = true`、`target = es2022`、无 sourcemap。
- 技术栈：Svelte 5 runes + Vite 8 + Tailwind CSS v4 + shadcn-svelte（bits-ui）+ Lucide。
- 字体由 `@fontsource-variable/*` 打进 `web/assets/`，不依赖手机系统字体；许可见 `web/fonts/LICENSE.txt`。

### 分包

- 这是仪表盘 SPA：所有 chunk 都是入口的静态 import，`pnpm build:web` 出的 `index.html` 用 `<link rel="modulepreload">` 与 `<link rel="stylesheet">` 一次性列出它们，手机首次打开就把整套代码取到本地，之后切页、开关页面、克隆页重挂都不再请求代码。不要为了“按需加载”把页面改成 `import()`。
- `vite.config.js` 的 `build.rolldownOptions.output.codeSplitting.groups` 按用途分块，`priority` 从第三方运行时 → 公用代码 → 页面依次认领：
  - 页面：`page-home` / `page-sessions` / `page-quickqa` / `page-music` / `page-performance` / `page-custom`。只被该页面渲染的子组件（`HomePage` 带 `ClockCard`、`WeatherPanel`，`SessionsPage` 带 `SessionList` …）靠递归收集跟着页面走。
  - 公用组件：`card`（`Panel` / `SectionHeader` / `EmptyState`）与 `ui-<name>`（`components/ui/` 每个原子组件一块）。不要把它们并成一个大 chunk：改一个组件时其他块还能命中缓存。
  - 应用单例：`lib` 放 `lib/*.ts`。
  - 大依赖：`markdown` 放 `marked` + `dompurify`。只有快速问答页用得到，但单独成块，页面改动不会让它重新下载。
  - 第三方：`vendor-svelte` / `vendor-ui` / `vendor-style` / `vendor-icons` / `vendor`（兜底）。
- `lib` 必须是单块：`state.svelte.ts` 与 `quickqa.svelte.ts` 互相 import，拆开会产生 chunk 之间的循环引用。新增共享模块若与这两个文件成环，也只能留在 `lib`。
- 页面 chunk 只引用公用 chunk，不互相引用；`image-zoom.ts` 故意排除在 `lib` 外，跟着快速问答页走，PhotoSwipe 的灯箱因此只出现在那一块里。
- 唯一按需加载的是 PhotoSwipe 核心包（`image-zoom.ts` 里的 `import('photoswipe')`），第一次点开图片时才取。
- 判断标准：`pnpm build:web` 不应出现 “Some chunks are larger than 500 kB”；当前最大的单块在 100 kB 量级。

## 页面与导航

- 页面：`HomePage`、`SessionsPage`、`QuickQaPage`、`MusicPage`、`PerformancePage`、`CustomPage`；导航在 `Rail.svelte`。
- 页面顺序与开关来自 `settings.pageOrder` / `pageEnabled`；关闭的页面不渲染、不轮询。
- 分页容器在 `App.svelte`：每页 `scroll-snap-stop: always`，一次手势最多前进 / 后退一页；首尾克隆页用于无限循环。
- 入口 chunk 只有外壳（`App` / `Rail` / `Toast` / 问询浮层与表单）与样式；状态、i18n 与页面组件各自成块。
- 深链 `?page=<key>` 只在初始加载时生效；`restoreUrl()` 会把 `token=` / `page=` 从地址栏清掉，避免 token 留在历史记录里。
- 横屏固定一屏高，通知 / 会话 / 温度列表在卡片内滚动；竖屏整页滚动。
- 左下角刷新 / 全屏按钮；导航位置支持 `left` / `right` / `top` / `bottom`。

## 状态模块

| 模块 | 规则 |
|---|---|
| `state.svelte.ts` | 持有 WebSocket 快照、设置、页面状态；`applySettings()` 应用语言 / 主题 / 页面主题色 / 计时器 / 唤醒锁 / 自定义地址；`applyMedia()` / `applyOverview()` 调 `snapshot-merge.ts` 补回 Host 省略的内联封面 / 图标 |
| `ws.ts` | 连接与重连；每 30 s 发应用层 `ping`、12 s 内无帧即关闭重连（[`protocol.md`](protocol.md#心跳)）；`sendLive()` 在断开时返回 false；握手的 `?token=` 来自 `session-token.ts` |
| `snapshot-merge.ts` | 增量快照的补回规则：`thumbnail` 缺失才继承、`null` 才回退到 `thumbnailUrl`、两者都在优先内联图；通知图标按 `id` 补回 |
| `session-token.ts` | Host 轮换令牌后经 `token` 帧下发；只存内存，重签 `dsh_rc` cookie 并供下一次握手使用 |
| `media.ts` | 播放状态、可 seek 判定、进度钳制 |
| `session-tree.ts` | 父子会话分组、孤儿 / 环路兜底 |
| `quickqa.svelte.ts` | 快速问答阶段、选区、流式回答、问询浮层 |
| `quickqa-audio.ts` | 默认麦克风采集、电平、16 kHz 单声道 PCM16 WAV、上传转写 |
| `quickqa-speech.svelte.ts` | 回答朗读状态、分段预取、`quickqa-speech-*` 帧处理 |
| `quickqa-speech-player.ts` | Web Audio 顺序播放 Host 流式下发的 PCM |
| `quickqa-image.ts` | 剪贴板 / 媒体选择器 / 伴侣截图、MIME 归一化、上传、预览 URL |
| `image-zoom.ts` | `photoswipe` 灯箱 |
| `pomodoro.svelte.ts` / `countdown.svelte.ts` | 各自的计时状态机；共用 `timer-engine.ts` 与 `timer-alarm.svelte.ts` |
| `wake-lock.ts` | 屏幕唤醒锁 |
| `reduced-motion.svelte.ts` | 镜像 `prefers-reduced-motion` |
| `billing.svelte.ts` / `billing.ts` | 峰谷 / 节假日；`billing.ts` 是纯规则 |
| `settings-normalize.ts` / `pages.ts` / `format.ts` / `weather.ts` | 纯函数工具 |

### 回答往返

`submitQuestionAnswer()` 发 `answer-question` 后等 12 s 的 `answer-result`；超时或 socket 断开时 reject 所有等待者，避免问询面板永远转圈。

### 计时器

- 番茄钟与倒计时互斥；Host 侧也强制，手机端仍要镜像一次。
- 计时用绝对 `endsAt` 加 250 ms tick 计算，页面切换不会丢时间。
- 所有页面克隆（首尾克隆）各持一个 `timer-engine` 引用；最后一个释放才停表，避免克隆页卸载时误停。
- 后台标签会节流计时器，`timer-engine` 在 `visibilitychange` 时立刻补一次 tick。
- 提示音：番茄钟可循环，倒计时响到用户确认结束；非 URL 路径走 `/api/pomodoro/sound`，远程音频依赖 CSP `media-src`。
- 手机端只在浏览器里计时，刷新 / 关闭页面即丢失。

### 音乐进度

- `SeekBar.svelte` 视觉同 shadcn Slider，但拖动轨道自行实现；100 ms 本地时钟推进，松手只提交一次 seek。
- `canSeek` 只是其中一个条件：`isSeekable()` 还要求 `positionReported === true`（Host 在 `media/enrich.ts` 里设置）；两者都满足才可拖动。
- 后端快照的 `position` 比上一份低超过 1 s，视为播放器内手动 seek 并重新锚定；重复 / 缓存的同值快照不会触发。
- 无可拖动时间轴时用只读轨道：无时间轴显示 100% 与 `--:--`；有进度但不可 seek 时只展示进度。
- 播放波形的静止值用 `scaleY(0.001)`，不要用 0——singular scale 会把路径裁掉。
- 每页只挂载可见的进度条时钟（`IntersectionObserver`），离屏页面不跑 10 Hz 更新。

### 唤醒锁

- `wake-lock.ts` 按 `settings.tls.advanced.wakeLock` 直接请求，不预检 `isSecureContext`；申请失败静默忽略。
- 页面隐藏时释放，回到前台重新申请；设置切换时如请求还在飞，会在结束后重试一次。
- 该开关独立于 HTTPS 开关；Host 原样下发。

## 自定网页 iframe

- 地址来自 `settings.customPageUrl`；裸主机补 `https://`，只接受 http(s)，留空回落到内置地址。
- 手机端页面为 HTTP 时可以直接嵌入 `http://` 地址；切到 HTTPS 后浏览器会按混合内容拦截 `http://` iframe（CSP 的 `frame-src http:` 不能覆盖混合内容规则），Host 不会改写用户填写的协议。
- 目标站点返回 `X-Frame-Options` 或 CSP `frame-ancestors` 限制时同样显示空白，跨域下无法检测。
- iframe 与容器都透明，页面本身无边框 / 圆角 / 阴影；设 `color-scheme: normal`，避免继承控制台深色方案后透明文档被绘制成白底。
- 自定网页默认关闭；关闭时地址输入框保留但禁用。

## 视觉与文案

- `Panel` 包装 shadcn Card 作为统一容器；按钮、Badge、Slider、Dialog、ScrollArea 优先用 `$lib/components/ui`；图标统一 Lucide。
- 只在组件原有 class 上覆盖样式；没有 hover 过渡 / 缩放。
- 换曲时 `MusicPage` 先按与 `<img>` 相同的 `referrerpolicy` 预载封面，解码后才更新 `coverSrc`：背景与封面都等这张图就绪，旧图一直留在屏上，不会闪空白。背景是整页铺满的流体色场：`lib/artwork-palette.ts` 先把封面渲染到固定 512px 方块，再用自带的面积平均缩到 48×48（不依赖浏览器的小图缩放，位图封面在 Chrome/Firefox 取色一致）；48×48 按 6×6 分块取平均，先取暗/亮两个基准，再用 RGB 最远点补满 5 个颜色，每个颜色按自身亮度做对比和亮度归一化，归一化目标跟随封面平均亮度；底色保留封面平均色的 65%。`lib/fluid-background.ts` 用 Canvas2D 把这 5 色画成预渲染的径向渐变贴图，沿 Lissajous 曲线漂移；画布长边 448px、30 FPS，靠 CSS `blur(24px)` 放大铺满，取色和绘制都不随屏幕分辨率增长。跨域读不到像素时退回原图 + CSS 模糊。背景上叠一层由底色和 5 个最终颜色决定的亮暗遮罩：暗色主题按底色的亮度压暗，浅色主题按最暗颜色用页面底色提亮；遮罩放在 keyed 图层内随封面一起淡入淡出。换曲用 `{#key}` + Svelte 内置 `fade` 交叉淡入。流体只在播放时动；暂停停在最后一帧；`prefers-reduced-motion` 下只画静态一帧；页面滑出 pager 或标签页隐藏时自动停。跨域退回的原始背景图必须清掉 `max-width`，否则 Tailwind 的图片上限会把它裁到页面宽度，右边露出画布。音乐页的次要文字改用 `--music-muted`，避免亮封面下小字失去对比度。
- 标题 `line-height: 1.25`，用 `display: -webkit-box` + `line-clamp: 2` / `-webkit-line-clamp: 2` 保留两行和省略号；行高留足降部空间。
- 封面用 `lib/flip3d.ts` 的 3D 翻面：内置过渡只动 translate / scale / opacity，没有旋转。`flip3d` 从 180° 转到 0°，背面 `backface-visibility: hidden`，旧图 0°→-180°，两半拼成一次连续翻面。`{#key}` 必须直接包住要转的元素——现在是整张 `.cover-card`，边框 / 圆角和阴影跟着一起转；中间夹 `{#if}` 会让 intro / outro 整个丢掉。所以无封面或加载失败时卡片仍挂载，用 `is-empty` 隐藏，占位由 `{#if}` + `fade` 处理。
- 开启「减少动态效果」时：导航点按直接换页，音乐进度收平，封面直接切换（不翻面、不淡入），背景直接切换且流体只画静态一帧；麦克风电平环与加载动画静止；手势滑动不受影响。
- 文案全部走 `t()`（`i18n.svelte.ts`）；日期用 `localeTag()`；`applySettings()` 调 `setLocale()`，切换语言无需刷新。
- 例外：农历日期与节气只对中文有意义，`format.ts` 在非中文时返回空；`sourceLabel` 里的品牌名不翻译。
- `<html lang>` 初始为 `en-US`，收到第一个设置快照后才切到实际语言；不要在 `index.html` 里写死中文。

### 页面主题色

- `settings.pageThemeColor` 随 `welcome` / `settings` / `overview.settings` 下发；`applySettings()` 用 `normalizePageThemeColor()` 归一化后写入 `app.pageThemeColor`，空字符串表示保持内置配色。
- `App.svelte` 的 effect 把它写进 `<html>` 的 `--page-accent`，并给 `<body>` 加 `data-page-accent`；空值同时移除变量与标记。
- `global.css` 只在这两个状态同时存在时重算 token：`--brand` / `--primary` 用 `oklch(from ... clamp(...))` 保留色相并夹紧明度（深色主题偏亮、浅色主题偏暗），`--brand-soft`、`--ring`、`--chart-1` 由 `color-mix()` 从 `--brand` 派生。整块包在 `@supports (color: oklch(from ...))` 里，不支持相对颜色语法的浏览器继续使用内置配色。
- 组件只读 token（`var(--brand)`、`bg-brand` 等），不要在新组件里直接用 `--page-accent`；未设置颜色时 token 与原来完全一致。
- 性能页四个占用圆环统一读 `--brand`；右侧最高温度条用 `color-mix(in srgb, var(--brand) 18%, transparent)`，比传感器行（13%）稍深。不要再给占用环用 `--chart-*` / `--success`，否则页面主题色不会作用到它们。

## 浏览器限制与 CSP

Host 的 CSP 决定了哪些资源能加载：

- `img-src`：http(s) 远程封面 / 头像，以及 data URL。
- `media-src`：远程提示音。
- `frame-src`：自定网页 iframe 的 http(s) 地址。
- `connect-src`：WebSocket 与节假日 API（`https://timor.tech/api/holiday/year`）。

手机端要记住：

- 麦克风、剪贴板、唤醒锁通常需要安全上下文（HTTPS 或本机回环）。不要在代码里预检 `isSecureContext` 来隐藏入口；直接尝试，失败给可操作提示。
- 混合内容与 `X-Frame-Options` 无法在跨域下探测，不要假装能检测。
- 音乐封面用 `<img referrerpolicy="no-referrer">`；后端没有封面就显示占位，不伪造。
- iframe 使用 `referrerpolicy="no-referrer"`，地址白名单在 `pages.ts` 里只放行 http(s)。

## 快速问答页

页面结构、阶段机、附件与伴侣桥接见 [`quickqa.md`](quickqa.md)。这里只强调与手机端结构相关的规则：

- 麦克风只使用默认输入设备；录音转 16 kHz 单声道 PCM16 WAV 后上传。
- 回答完成后是「朗读回答（小） / 继续追问（大） / 新会话（小）」；`readAloudReady !== true` 时不渲染朗读按钮。
- 朗读在点按手势里创建 `AudioContext`，Host 按段下发 PCM；播放缓冲低于计划里的 `dispatchBelowMs` 才请求下一段。离开页面、开始新一轮、收到朗读未就绪的设置、或 socket 断开，都会停止播放并释放音频输出。
- 图片只在浏览器内存里，转写成功后才上传；Host 返回 409 / 413 / 415 时分别按不允许 / 过大 / 格式不支持提示。
- 任何 `quickqa-state` 的 `error` 都会清空当前会话并退回初始页；不要加“重试”按钮，下一次按住麦克风就是新会话。
- 伴侣桥接只属于手机端；相关文案只进手机端字典。

## 测试

`pnpm test:unit`（`vitest run`，配置在 `vitest.config.ts`：`environment: node`，只扫 `test/svelte/**/*.test.ts`，`$lib` 指向 `src/svelte/lib`）。

- 只测无 runes、无 DOM 的纯函数；导入源码时写 `.ts` 后缀。
- 个别测试会 stub `window` / `navigator`（如 `quickqa-image.test.ts`），但不要依赖真实浏览器。
- 计时器、WebSocket、`billing.svelte.ts` 的 rune / 网络逻辑不在单元测试范围内；改这些时用 `pnpm shot` 或 mock 预览验证。
- 相关文件：`session-tree.test.ts`、`pages.test.ts`、`media.test.ts`、`billing.test.ts`、`settings-normalize.test.ts`、`quickqa-image.test.ts`。
