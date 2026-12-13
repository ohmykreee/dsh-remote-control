# 接口与协议

[← AGENTS.md](../../AGENTS.md)

本文件覆盖两条链路的所有线格式：侧边栏的环回 API、手机端 LAN 上传、WebSocket 帧与推送语义。Host 内部结构见 [`host.md`](host.md)，快速问答的业务流程见 [`quickqa.md`](quickqa.md)。

**类型源**：浏览器端消息联合类型在 `src/svelte/lib/types.ts`；Host 的发送 / 分发在 `src/dsh/lib/server/hub.ts`；WebSocket 传输在 `src/dsh/lib/server/ws.ts`。改消息时优先让 TypeScript 报错，本文件只记录类型表达不了的语义。

## 侧边栏环回 API

这些路由注册在 DSH `webServer` 上，全部是 `kind: 'exact'`，路径前缀 `/dsh-remote-control`：

| 方法 | 路径 | 处理 |
|---|---|---|
| GET | `/api/info` | 服务状态、地址、二维码路径、能力 |
| GET/HEAD | `/qr.svg` | 配对二维码（SVG） |
| GET | `/api/settings` | 设置 + 网卡 + 应用映射 + 诊断 + 能力 |
| POST | `/api/settings` | 批量应用设置 |
| GET/POST | `/api/quickqa` | 快速问答实时目录（`?refresh=1` 绕过缓存） |
| POST | `/api/apps` | 应用改名 / 恢复默认 |
| POST | `/api/location` | 探针 `location request`，成功后清定位缓存 |
| GET/POST | `/api/geocode` | 城市检索；POST 携带当前编辑中的 provider / 和风凭据 |
| POST | `/api/weather/qweather/jwt` | 用未保存的和风凭据生成 JWT |
| POST | `/api/weather/qweather/keypair` | 生成 Ed25519 密钥对 |
| POST | `/api/weather/qweather/sync` | 读取控制台最近 24 小时统计与尽力获取的本月用量 |
| POST | `/api/weather/refresh` | 重新读取系统位置、绕过地名缓存并刷新天气 |
| POST | `/api/theme` | 同步 DSH 明暗主题 |
| POST | `/api/locale` | 同步 DSH 当前语言 |
| POST | `/api/token/rotate` | 轮换令牌并断开所有设备 |
| POST | `/api/disconnect` | 按客户端 id 断开设备；开启访问验证时同时轮换令牌并把新令牌推给其余设备 |

规则：

- 写接口校验 `sameOrigin(req)`，不通过返回 403。**`sameOrigin` 在请求没有 `Origin` 头时返回 true**，这是给非浏览器调用方的兼容口；浏览器请求始终带 `Origin`，不要把它当成完整的 CSRF 边界。
- 请求体是 JSON，上限 64 KiB（`src/dsh/lib/server/http.ts` 的 `BODY_LIMIT`）。这个限制只属于侧边栏环回路由，不是 LAN 上传的限制。
- 路由处理失败返回 JSON `{ ok: false, error }`；不要新增返回 HTML 的 API。
- `/api/disconnect` 在 `tokenEnabled` 下是一次「断开 + 轮换」：目标不在列表里时不轮换，只回 `{ ok, clients }`；关闭访问验证时也只关连接。轮换成功时响应是完整的 settings 载荷（新配对 URL / 二维码），侧边栏据此刷新。

## LAN HTTP

手机端监听在插件自己的端口（默认 `38765`，`DSH_REMOTE_CONTROL_PORT` 可覆盖），绑定 `0.0.0.0`。

### 静态资源与鉴权

- 需要授权的路径：`/`、`/index.html`、`/manifest.webmanifest`、`/icon.svg`、`/assets/*`、`/fonts/*`、`/api/pomodoro/sound`、两个快速问答上传接口、`/ws`。
- 授权方式：`?token=` 或 `dsh_rc` cookie。带 query token 的静态响应会下发 cookie：`HttpOnly; SameSite=Lax; Max-Age=2592000`，HTTPS 时加 `Secure`。
- 例外：`/api/health` 与 `/favicon.ico` 不要求 token，但仍受网卡 / IP 白名单限制。`/api/health` 返回版本与时间，可用于连通性检查。
- 网卡白名单先于 token 检查；回环地址始终放行。实现只解析 IPv4，IPv6 客户端会被拒绝。
- 静态路径有白名单，不做任意文件读取。

### 上传接口

| 方法 | 路径 | 内容 | 限制 |
|---|---|---|---|
| POST | `/api/quickqa/transcribe` | WAV 录音，`audio/wav` 或 `application/octet-stream` | 硬上限 8 MiB；同时受官方语音 Remote 的 `maxAudioBytes` 约束；要求 `sameOrigin` |
| POST | `/api/quickqa/attachment` | 一张 PNG / JPEG / WebP / GIF | 20 MiB；校验媒体类型与文件头；要求 `sameOrigin` |

两者都只接受 POST，都要求 token / cookie 与网卡白名单。LAN 侧没有其他 JSON body 接口。

## WebSocket

路径 `/ws`，握手时：

- 校验网卡 / IP 白名单；
- 如果请求带 `Origin`，必须与 `Host` 同源；没有 `Origin` 时放行（非浏览器客户端）；
- `tokenEnabled` 时要求 query token 或 cookie。浏览器正常重连只靠 cookie；收到过轮换令牌的页面会把它带在 query 上，直到 cookie 重新下发。

传输层是手写的 RFC 6455 子集（`src/dsh/lib/server/ws.ts`），新增消息时必须满足：

- 只处理文本帧，不支持分片；
- 单条消息上限 256 KiB；
- 客户端帧必须带 mask；
- 25 s 发传输层 ping，70 s 没有 pong 视为 stale。这些是 WebSocket 协议帧，浏览器自动回 pong，页面 JS 看不到；
- 没有 permessage-deflate，不要依赖压缩。

### 心跳

手机端每 30 s 发一条 `{ type: 'ping' }`，12 s 内没收到任何帧就关闭 socket、走正常重连；页面回到前台时（`visibilitychange`）立即补发一次 `refresh` + `ping` 做探测。30 s 低于常见反向代理 60 s 的空闲超时，既能保住安静时段的连接，又不会给链路增加可见负担；Host 只回一条 `pong`。传输层自己的 ping / stale 判定不变，两层互不替代。

### 帧外形

- `welcome` 用 `{ type: 'welcome', settings }`；其余快照用 `{ type, data }`；`error` 用 `{ type: 'error', error }`。不要“统一”这些字段，客户端已按此解析。
- 服务端推送的是**完整快照**：`hub.push()` 对序列化结果做等值去重（`force` 时跳过），客户端整体替换对应状态，只做下面这一处合并。
- 大块的**内联 base64** 只发一次：`server/lean.ts` 在值未变时把封面的 `thumbnail`（连同 `thumbnailType`）和通知条目的 `avatar` 从后续快照里删掉。被删字段的含义是「和你已经收到的一样」，显式 `null` 仍然是「明确没有」。普通 `thumbnailUrl` 很小，每次照发，不依赖继承。
- 手机端 `snapshot-merge.ts` 按字段补回：`thumbnail` 缺失才继承上一份，`thumbnail` 为 `null` 时回退到 `thumbnailUrl`，两者都在时优先内联图；通知图标按条目 id 补回。
- 只会把**广播**记为「已发送」；`refresh` / 连接时发给单个客户端的 payload 不推进记忆。
- 页面关闭期间不推送。重新打开时 `applySettings` 检测到 false→true，强制推送一次完整快照（媒体 / 通知 / 天气 / 会话 / 余额 / 性能），不等下一个轮询周期；媒体与通知先清空增量记忆再发，所以这次一定带封面 / 图标。
- 连接时如果某个快照是降级的（媒体没有内容、通知不可用），对应记忆和去重都会被清掉，下一次推送重新发全量。
- 握手期间不发增量：`sendInitial` 先发 `welcome`，media / notifications 要等构建完成，这期间新客户端跳过增量帧（`createHandshakeGate`）。若窗口内发生过广播，握手结束后清空记忆与去重，下一次广播恢复全量——否则旧快照可能把封面回退到上一首，或被去重吞掉。
- `clients` 每次都会强制推送；`welcome` / `overview` 在连接时单独发送。

### 服务端 → 手机端

| type | 内容 |
|---|---|
| `welcome` | 公开设置快照（含 HTTPS 状态与 `tls.advanced.wakeLock`，不含证书 / 私钥路径） |
| `overview` | 会话、天气、通知、余额、性能、设置聚合 |
| `clients` | 已连接设备列表；`ip` 是经可信反向代理解析后的显示地址，`userAgent` 原样来自握手 |
| `sessions` / `notifications` / `account` / `weather` / `media` / `performance` | 完整快照 |
| `settings` | 设置变化；含 `quickqa` 的语音输入 / 语音朗读就绪状态，两个官方插件就绪状态变化时都会重推 |
| `token` | 轮换后的访问令牌；按断开操作后的客户端列表逐个发送，`{ type: 'token', token }` |
| `action-result` | 媒体 / 音量动作结果 |
| `answer-result` | 远程回答结果 |
| `quickqa-state` | 阶段 `thinking` / `streaming` / `done` / `error`；可带 `sessionId`、`workspaceId`、`question`、`error`、`empty`、`stopped` |
| `quickqa-delta` | 可见回答的流式文本片段；思考与工具调用不发；新 attempt 之间以空行分隔 |
| `quickqa-pending` | 快速问答中的用户问询 / 权限询问；`clear: true` 表示结束 |
| `quickqa-speech-plan` | 朗读计划：`segments` 段数、`sampleRate`、`dispatchBelowMs`、`voice`、`seq` |
| `quickqa-speech-audio` | 一段朗读音频的一帧：`pcm` 是 base64 的 16-bit 单声道 PCM，约 200 ms |
| `quickqa-speech-segment` | 一段合成结束：`index` 是该段序号 |
| `quickqa-speech-error` | 朗读失败或不可用；`error` 是给用户看的文案 |
| `error` | 初始化失败、非法 JSON 或处理器异常 |
| `pong` | 心跳回应 |

`quickqa-*` 的业务语义见 [`quickqa.md`](quickqa.md)，这里只保证帧名与阶段。

### 手机端 → 服务端

| type | 内容 |
|---|---|
| `action` | `playpause` / `next` / `previous` / `seek` / `like` / `volume` / `mute`，可带 `value` |
| `answer-question` | `sessionId`、`requestId`、结构化答案 |
| `quickqa-ask` | `text`；新会话带 `workspaceId`，追问带 `sessionId`；可选 `imageId`（同一问题最多一张） |
| `quickqa-stop` | 中断当前快速问答轮次，保留会话供追问 / 新会话 |
| `quickqa-reset` | 放弃当前快速问答会话 |
| `quickqa-speak` | 开始朗读当前轮次的最终回答 |
| `quickqa-speak-segment` | 请求朗读计划中的一段：`index` |
| `quickqa-speak-stop` | 停止当前朗读，不影响会话 |
| `refresh` | 重发初始快照 |
| `settings` | 请求设置快照 |
| `ping` | 心跳 |

### 推送循环

有客户端时启动；最后一个客户端断开即停止。关闭的页面跳过对应推送。

| 数据 | 周期 | 页面开关 |
|---|---|---|
| sessions | 1.5 s | `pageEnabled.sessions` |
| notifications | 2.5 s | `pageEnabled.home` |
| media | 2.2 s | `pageEnabled.music` |
| account | 30 s | `pageEnabled.sessions` |
| weather | 5 min | `pageEnabled.home` |
| performance | 2.5 s | `pageEnabled.performance` |
| 语音输入就绪状态 | 4 s 检查，变化时重推 `settings` | — |

语音朗读就绪状态由官方 `readAloud.follow()` 订阅驱动，变化时立即重推 `settings`，不参与 4 s 轮询。

连接时 `sendInitial()` 的顺序是 `welcome` → `overview` → 已启用页面的 `media` / `performance` → `clients`。`sendInitial` 内部失败会发 `error`。

### 语义约定

- `action`：服务端先校验动作名，再调用 `adapters.media.control()`；成功 / 失败都先回 `action-result`，成功后立刻广播新的 `media` 快照。不要改成只广播快照。
- `answer-question`：`pushQuestions` 关闭时服务端拒绝；只处理正常用户问题，不处理工具审批。
- `quickqa-delta`：只发可见文本。每次新的 assistant attempt（例如工具调用之后）另起一段（`\n\n`），所以工具调用前的说明会保留在最终回答上方。
- `quickqa-state.question`：回显本次识别文本，手机聊天卡用它显示用户问题与多轮上下文。
- `quickqa-speech-*`：一次 `quickqa-speak` 只有一份 plan；手机按 `dispatchBelowMs` 逐段发 `quickqa-speak-segment`，Host 只合成被请求的段。`quickqa-speak-stop` 或新一轮提问会 abort 当前音频流，迟到帧按 run 的当前朗读状态丢弃。
- `error`：不保证连接关闭；客户端应显示错误并等待下一次快照，不要假设服务端会重连。
- `settings` 与 `welcome`：前者是后续变更，后者只在连接时发一次；两者都不含 token、证书 / 私钥路径。
- `settings` / `welcome` / `overview.settings` 里的 `pageThemeColor` 是页面主题色：`#rrggbb` 或空字符串；空字符串表示手机端保持内置配色。保存设置后由 `pushSettings(true)` 下发。
- `token`：只在「断开某台设备且访问验证开启」时发一次，是唯一携带令牌的帧。Host 在决定断开时就记下目标之外的客户端 id（即断开后剩余的列表），轮换后逐条发送（不是广播，每个连接恰好一次），已消失的 id 直接跳过；id 每次握手重新生成，所以被断开的设备即使立刻重连也拿不到这个帧。客户端收到后保存在内存，下一次握手带 `?token=`，并用一次 `HEAD /?token=` 让 Host 重新下发 `dsh_rc` cookie，避免刷新后令牌过期；不弹任何提示。
- 断开的设备拿不到新令牌，它的旧 cookie 在轮换后立即失效，重连握手返回 401。同一时刻不在线的设备也收不到 `token`，需要重新扫码——这是单一共享令牌的固有限制。

## 改动清单

改协议时同时改：

1. `src/dsh/lib/server/hub.ts`（发送 / 分发）
2. `src/dsh/lib/server/ws.ts`（只在需要改传输 / 鉴权 / 心跳时）
3. `src/svelte/lib/types.ts`（消息联合类型）
4. `src/svelte/lib/ws.ts`、`state.svelte.ts`（连接与状态）；令牌相关还有 `session-token.ts`
5. 需要时 `src/svelte/lib/quickqa.svelte.ts`
6. 本文件与相关测试（`test/dsh/smoke.mjs`、`disconnect-rotate.mjs`、`questions.mjs`、`quickqa.mjs`）

`server/remote.ts` 只在改 LAN 鉴权或上传接口时需要动；侧边栏路由在 `server/routes.ts`。
