# LX Music 安卓车机版方案

> 基于 `lx-music-mobile`（v1.9.4，React Native 0.73.11）现有代码盘点后的实现方案与功能建议。

---

## 1. 先厘清「车机版」的三种形态

「安卓版增加车机版」在落地前要先确定目标载体，三者的技术路径、成本和可用性差别很大：

| 形态 | 说明 | 技术路径 | 可行性 / 成本 | 建议 |
| --- | --- | --- | --- | --- |
| A. 原生安卓车机 APK | 后装安卓大屏、国产车机（Android 6~14），直接把 APK 装到车机上运行 | 横屏/大屏 UI 适配 + 车机模式 + 原生桥接 | 高 / 中 | **首选，P0** |
| B. Android Auto / AAOS 投射 | 手机连车机，通过 Android Auto 把「媒体应用」投到车机屏幕；或车厂预装 AAOS | 原生 `MediaBrowserServiceCompat` + 模板 | 中 / 高（国内 Android Auto 基本不可用，需 Google Play 审核） | 第二阶段，P2 |
| C. 手机互联投屏 | CarWith / CarLife / HiCar 等把手机画面投到车机 | 本质是手机端横屏 + 触控适配 | 高 / 低 | 随 A 的横屏改造顺带满足 |

**推荐主线：A（原生车机 APK）+ 横屏适配顺带覆盖 C，架构上预留 MediaBrowserService 以支持 B。**

原因：

- 国内车机绝大多数是 Android 系统（可侧载 APK），Android Auto 受 GMS 限制不可用；车机互联（CarLife/CarWith）只是投屏手机界面，应用本身不需要额外集成。
- 现有工程已经有横屏布局（`src/screens/Home/Horizontal`、`src/screens/PlayDetail/Horizontal`），改造成本最低。
- lx-music 本身属于侧载分发场景，不适合依赖应用商店审核的 Android Auto 路线作为主线。

---

## 2. 现状盘点（代码层面）

| 维度 | 现状 | 与车机的差距 |
| --- | --- | --- |
| 框架 | React Native 0.73.11 + Hermes，`react-native-navigation` v7 | 需要关注低配车机（2G 内存、老 SoC）的启动与内存占用 |
| 播放内核 | 自维护的 `react-native-track-player` fork（`src/plugins/player/`），支持缓存、音频卸载、通知栏 | 已有 MediaSession 基础能力，但没有 `MediaBrowserService` 供车机/语音调用 |
| 原生层 | Java 模块（`cache`/`crypto`/`lyric`/`userApi`/`utils`），Android 原生歌词视图 | 可扩展车机专用原生模块 |
| 横屏 UI | `Home/Horizontal`（侧栏+主区）、`PlayDetail/Horizontal` 已存在 | 需要大触控、超宽屏（8:3/1920×720）、驾驶简化模式 |
| 系统集成 | `isHandleAudioFocus`、`isShowBluetoothLyric`、断点续播 `isSavePlayTime`、桌面歌词 | 需要蓝牙自动续播/断开暂停、音量淡入淡出、按键映射 |
| 同步 | `src/core/sync.ts`（同步服务）+ 设置项 `sync.enable` | 可扩展手机↔车机歌单/播放进度同步 |
| SDK | `minSdk 21`、`targetSdk 29`、`compileSdk 36` | `minSdk 21` 已覆盖老车机（Android 5+）；`targetSdk 29` 是上架/新系统适配的隐患 |
| 分发 | GitHub Release 侧载 | 车机应用商店上架困难，需明确侧载/车厂白名单策略 |

---

## 3. 总体技术方案

### 3.1 交付形态：一套代码 + 一个车机模式

不单独开新工程，在 `lx-music-mobile` 内增加「车机模式」，并可选打一个 `car` 构建变体：

1. **运行时自动识别**：读取 `Configuration.uiMode`（`UI_MODE_TYPE_CAR`）、屏幕宽度/横屏常驻，命中后默认进入车机模式；也可在设置里手动「强制车机模式」。
2. **构建变体（可选）**：`productFlavors { car }`，产出独立 APK（不同 `applicationId` 或 `applicationIdSuffix`，独立图标/名称「LX Music 车机版」），方便用户区分安装，不影响手机版。
3. **设置项**（新增到 `src/config/defaultSetting.ts` 并补充类型）：
   - `car.enable`：车机模式（`auto` / `on` / `off`）
   - `car.layout`：布局风格（`auto` / `wide` / `ultrawide`）
   - `car.keepScreenOn`、`car.autoStart`、`car.autoResumeOnBluetooth`
   - `car.simplifiedHome`、`car.lyricMode`（`full` / `single-line` / `off`）
   - `car.largeTouch`（大触控/大字号缩放系数）
   - `car.pauseOnBluetoothDisconnect`

### 3.2 UI 改造（复用现有横屏代码）

- **入口与导航**：在 `src/navigation/screenNames.ts` / `registerScreens.tsx` 按模式注册不同首页，或在 `Home` 内按 `carMode` 渲染 `Home/Horizontal` 增强版，避免大改导航结构。
- **驾驶首页（简化）**：左侧常驻导航（我的喜欢 / 最近播放 / 歌单 / 搜索 / 电台），底部常驻播放条（封面、歌名、上一首/播放/下一首、进度），主区展示卡片式歌单与列表。
- **触控规范**：可点击区域 ≥ 72dp（车机场景建议比手机 48dp 更大），列表行高 ≥ 80dp，字号通过 `SizeView.tsx` / 主题刻度统一放大。
- **对比度与主题**：车机模式默认深色高对比主题，支持亮度跟随/手动调节。
- **播放详情页**：复用 `PlayDetail/Horizontal`，做成「大封面 + 当前句歌词 + 极简控制」；行车中可切「仅显示当前 1~2 句歌词」，避免长歌词分散注意力。
- **多分辨率适配**：`1280×720`、`1024×600` 常见车机屏，以及 `1920×720` 超宽屏（左右分栏）；竖屏中控复用竖屏布局但加放大策略。
- **焦点导航（D-pad/旋钮）**：通过原生 KeyEvent 或 `TVFocusGuide` 式焦点管理，支持车机旋钮、遥控器操作列表与播放控制。

### 3.3 原生桥接模块：`CarModule`（Java/Kotlin）

放在 `android/app/src/main/java/cn/toside/music/mobile/car/`，参考现有 `UtilsModule` 的模块化方式注册：

- 车机环境检测（`UiModeManager` / `Configuration` / 屏幕参数）
- 屏幕方向与常亮控制（车机横屏锁定、播放时保持亮屏）
- 蓝牙 A2DP 连接/断开广播监听 → 通知 JS 层自动续播/暂停
- 媒体按键（方向盘、车机面板、旋钮）事件统一入口，扩展自定义键（如「收藏」「切换音源」）
- 开机自启（`BOOT_COMPLETED` 接收器，默认关闭，需用户授权）
- 系统音量联动/淡入淡出（配合播放器在起播/切歌时做 100~300ms 渐变，避免车机功放爆音）
- 可选：`WifiManager` 网络状态监听（弱网/隧道恢复策略）

### 3.4 播放服务增强

播放链路由 `src/plugins/player/service.ts` 与 `src/core/player/` 驱动，车机场景重点补强：

- **音频焦点**：电话、导航播报、车机语音打断时自动 duck/暂停并恢复（现有 `isHandleAudioFocus` 已有基础，需要细化短暂 duck 与长期丢失两种场景，避免恢复后音量异常）。
- **蓝牙断连/重连**：断开暂停、重连自动续播（可配置）；蓝牙歌词 `isShowBluetoothLyric` 在车机蓝牙屏上继续可用。
- **断点续播**：默认开启 `isSavePlayTime`，启动恢复上次歌曲+进度（车机频繁断电/休眠，此功能价值高）。
- **弱网容错**：当前音源请求失败自动重试 + 切换备用源；预加载下一首；断流恢复后继续播放。
- **离线/缓存**：结合现有缓存能力增加「仅用缓存/离线模式」开关，WiFi 下自动缓存偏好歌单；车机地库/隧道无信号时仍能播放。
- **缓存位置**：注意 Android 10+ 分区存储与车机外置存储权限，缓存目录默认走应用私有目录。

### 3.5 MediaBrowserService（面向 Android Auto / 语音助手，第二阶段）

当前播放由 JS Service 驱动（`TrackPlayer.registerPlaybackService`），车机侧把应用当作「媒体源」调用时需要一个原生 `MediaBrowserServiceCompat`：

```
车机系统 / Android Auto / 语音助手
        │ 绑定 & MediaController 回调（播放、暂停、切歌、队列、搜索）
        ▼
CarMediaService (原生, MediaBrowserServiceCompat + MediaSessionCompat)
        │ 通过原生事件把命令转发给 JS 层（Headless JS / NativeEventEmitter）
        ▼
existing JS playback service（TrackPlayer + 现有歌单/队列/歌词逻辑）
        │ 状态回写（曲目信息、播放状态、进度、队列、歌单树）
        ▼
CarMediaService 更新 MediaSession 元数据 & 根节点（MediaBrowserCompat 树：我喜欢 / 最近播放 / 歌单 / 搜索）
```

- 优点：不重写播放内核，复用现有全部播放/音源/歌词逻辑；同时让系统媒体控件与方向盘的上一首/下一首/播放暂停更可靠。
- 注意：`targetSdk` 目前是 29，若要上 Android Auto 或满足新系统要求需提升 `targetSdk` 并做回归。

### 3.6 打包与分发

- 新增 `car` flavor：独立 `app_name`、图标（`mipmap`/`strings.xml`）、夜间启动页；`screenOrientation` 由运行时按模式控制。
- `minSdk 21` 保持，覆盖 Android 5+ 老车机；`arm64-v8a` 为主，保留 `armeabi-v7a` 兼容老车机。
- 分发：GitHub Release 侧载为主；如需进入车厂应用商店，需要解决签名/白名单/内容合规（见风险）。
- 不建议依赖 Google Play / Android Auto 作为主要分发渠道。

---

## 4. 可增加的新功能（按优先级）

### P0 — 车机可用性底线（不做就不算车机版）

1. **车机模式自动识别 + 手动开关**：横屏/车载环境自动切换大屏 UI。
2. **驾驶简化首页**：大按钮、大字号、少层级，一屏完成「继续播放 / 我的喜欢 / 最近 / 歌单 / 搜索」。
3. **蓝牙上车自动续播 / 熄火断开自动暂停**：与车载蓝牙绑定，体验最自然的「车机感」。
4. **断点续播默认开启**：车机断电重启后恢复上次歌曲与进度。
5. **方向盘/车机物理按键完整支持**：播放/暂停、上一首/下一首、长按快进快退、系统音量键。
6. **起播/切歌音量淡入淡出**：防止车机功放爆音。
7. **弱网自动重试与备用源切换**：隧道、地库场景不中断。

### P1 — 显著提升车机体验

8. **场景电台 / 漫游模式**：按「通勤 / 高速 / 夜间 / 怀旧」等场景，从喜欢/歌单/历史生成连续不重复队列，一键开播，驾驶中不用挑歌。
9. **车机歌词精简显示**：大字幕单行歌词、可选桌面悬浮歌词（现有 `desktopLyric` 能力复用），行车默认单行。
10. **导航播报避让**：导航语音/电话接入时自动压低或暂停，结束后平滑恢复。
11. **手机 ↔ 车机同步**：复用 `sync` 能力同步歌单与播放进度；或提供局域网「手机遥控车机」（手机扫码连接车机端，用手机选歌）。
12. **离线模式与 WiFi 自动缓存**：地库/高速无信号可用；一键缓存常用歌单。
13. **本地音乐 / U 盘歌曲**：车机常见外置存储场景，支持本地目录扫描、本地歌单，与在线结果混合搜索。
14. **多屏适配**：1920×720 超宽屏分栏、分屏/小窗模式、竖屏中控。
15. **旋钮/遥控器焦点导航**：完整的 D-pad 焦点链，遥控器也能操作。
16. **车机风格通知与桌面小组件**：大尺寸播放控件；开机自启（可选开关）与后台保活策略。
17. **音质/码率自适应**：按蜂窝/WiFi 自动切换音质，节省车机流量。

### P2 — 进阶与差异化

18. **语音播报与语音点歌**：TTS 播报歌名/切歌提示；通过 `MediaBrowserService` 的搜索能力接入系统语音助手。
19. **车载音效**：基于 Android `AudioEffect`（均衡器/低音增强/虚拟环绕）的简易车载调音面板。
20. **驾驶安全限制**：检测车速或行车状态时自动进入极简锁定界面（仅保留播放/切歌/音量），降低分心风险。
21. **时段/场景智能推荐**：根据时间、天气、通勤规律生成「每日通勤歌单」。
22. **Android Auto 媒体应用支持**：基于 `MediaBrowserService` 的浏览/播放/搜索模板（面向海外环境）。
23. **多用户/访客模式**：车机多人共用时快速切换账号或访客本地模式。
24. **行程/听歌报告**：统计经常播放的歌曲、通勤歌单回顾。

---

## 5. 老版本车机兼容方案

老车机普遍停留在 Android 5~7 且硬件孱弱，兼容性要作为**硬性约束**写进各阶段验收，而不是最后补丁。

### 5.1 版本基线与硬件画像

| 项 | 现状 / 目标 | 说明 |
| --- | --- | --- |
| 最低系统 | **Android 5.0（API 21）**，与当前 `minSdkVersion = 21` 一致 | React Native 0.73 及现有依赖链的下限；重点保障 API 21~25（Android 5.0~7.1），API 26~28 顺带覆盖 |
| Android 4.4（API 19） | 默认**不支持** | RN 0.73 已不在支持范围，强行覆盖需降级 RN 大版本或重写原生壳，现有 `react-native-navigation`、RNTP fork、QuickJS 等依赖链都要跟着回退，成本极高。除非存量车机大量是 4.4，否则建议放弃；若必须支持需单独评估 |
| ABI | 老车机基本只有 **armeabi-v7a**（32 位） | 工程已开启 ABI 拆分并保留 `armeabi-v7a`；车机专用包优先出 `armeabi-v7a`，`arm64-v8a` 给较新车型，`x86/x86_64` 车机包可剔除 |
| 内存 / CPU | 常见 1~2GB RAM、双核/四核 A7/A9/A53 | 需要低内存与低性能降级策略（见 5.4） |
| 屏幕 | 常见 800×480、1024×600，密度 mdpi/hdpi，少数电阻屏 | 布局按可用宽高自适应，触控目标 ≥72dp（电阻屏需更大），并支持无触控时的旋钮操作 |
| 存储 | 8~16GB，且车机长期写缓存 | 默认缓存上限调小（如 256~512MB），缓存目录走应用私有目录 |
| 网络 | 4G/5G 车联网或手机热点，地库/隧道弱网 | 依赖弱网重试与离线缓存（第 4 节 P0/P1） |
| 系统定制 | 国产车机 ROM 普遍精简无 GMS、后台管控严格 | 不依赖 Google 服务；自启与保活需要引导用户加白名单 |

### 5.2 构建与依赖层

- **保持 `minSdk 21`，不随 `targetSdk` 升级而抬升**；`targetSdk` 后续如为 Android Auto 升到 34+，需回归 Android 5~7 行为差异，必要时车机 flavor 单独控制。
- **依赖 minSdk 审计**：新增依赖（尤其 AndroidX Media、蓝牙、音频相关库）前核对 `minSdk`，并在合并后检查 `AndroidManifest` 合并结果中的 `uses-sdk`；用 `./gradlew :app:assembleCarRelease` 实际出包验证，而不是只看声明。
- **ABI 策略**：`car` flavor 只保留 `armeabi-v7a` / `arm64-v8a`，减少包体；确认所有 `.so`（RN、Hermes、QuickJS、RNTP/ExoPlayer 解码相关）都有 v7a 产物。
- **包体控制**：老车机存储小、安装慢，车机包可去掉无用资源与 x86 产物；保留 `universal` 仅作兜底。
- **保持新架构关闭**（当前 `newArchEnabled=false`）、Hermes 开启，不引入需要 API 23+ 或 NDK 高版本的库。

### 5.3 原生层 API 兼容审计

现有代码已有部分版本守卫（`LyricModule` 的悬浮窗 `M+`、`UtilsModule` 的 `24+`/`TIRAMISU`、`NotificationPermissionUtil` 的 `O+`、`BatteryOptimizationUtil` 的 `M+`），车机改造时需重点核查以下点：

| 能力 | 老系统（API 21~25）要点 |
| --- | --- |
| 音频焦点 | `AudioFocusRequest` 仅 API 26+，API 21~25 必须走 legacy `requestAudioFocus(onAudioFocusChangeListener, streamType, durationHint)`；导航播报/电话打断的 duck 与恢复要按旧回调做兜底 |
| 前台服务与通知 | Android 5~7 无通知渠道（无需 channel），`Notification.MediaStyle` API 21+ 可用；确认 RNTP fork 的通知构建在 API 21~25 上不再调用 `O+` 专属 API |
| 悬浮窗（桌面歌词） | Android 5 是安装时授权；Android 6+ 已是 `Settings.canDrawOverlays`；车机上悬浮窗可能被 ROM 限制，需失败时优雅降级，不阻塞播放 |
| 开机自启 | `BOOT_COMPLETED` 在 API 21+ 行为一致，但需应用启动过一次；国产车机 ROM 常拦截，需要引导白名单 |
| 存储与文件选择 | `requestLegacyExternalStorage` 对 targetSdk 29 在 Android 10 生效，Android 5~9 无影响；SAF 选择器 API 19+ 可用；请确认 `react-native-file-system`、本地音乐扫描、缓存路径在 API 21~25 上不依赖 `java.nio.file` 等 API 26+ 接口 |
| 蓝牙与媒体按键 | 蓝牙 A2DP 监听用旧广播 API；`MediaSession` / `MediaButtonReceiver` API 21+ 可用；Android 12+ 才需要 `BLUETOOTH_CONNECT`，老系统走旧权限即可，新增权限要区分版本声明 |
| 网络与 TLS | **Android 5~6 的老 CA 信任链与 TLS 兼容是重点**：部分老系统缺少新根证书（如 Let's Encrypt 等现代 CA 链）或不支持新 TLS 配置，HTTPS 请求可能直接失败。建议评估在车机包内使用自带 CA/Conscrypt/OkHttp 的 TLS 提供方，并对第三方音源接口做老系统连通性测试 |
| 音频解码 | 保持「音频卸载」默认关闭（1.9.2/1.9.3 已因兼容问题默认禁用），老 SoC 上避免 offload；对 mp3/aac/flac 做实际解码验证，必要时对不支持格式给出提示并切源 |
| PendingIntent / 广播注册 | 高版本才需要 `PendingIntent.FLAG_IMMUTABLE`、`RECEIVER_EXPORTED` 等，可按 `Build.VERSION` 分支，避免老系统崩溃 |

### 5.4 性能与内存降级

- **启动预算**：低配车机冷启动明显慢于手机，车机模式减少首屏渲染量与同步初始化；首页卡片分页/懒加载，避免一次渲染大列表。
- **图片**：封面/歌单图按屏幕尺寸降采样，列表缩略图使用小图；关闭或减少动态背景、模糊、渐变动画。
- **列表**：复用现有虚拟化能力，限制单页数量；歌单很大时滚动加载。
- **功能降级**：检测到低内存（`ActivityManager.getMemoryClass()` / `lowMemory`）时，默认关闭桌面歌词、动态主题、预加载并发数降到 1，缓存上限降到 256MB。
- **播放器**：不启用音频卸载、预加载下一首只预取必要元数据/首段缓存；弱网下限制并发请求。

### 5.5 老系统界面与权限差异

- 虚拟导航栏/状态栏在车机上形态不一，车机模式默认全屏沉浸，返回操作保留应用内返回按钮（设置项 `common.showBackBtn` 可复用）。
- Android 5~6 为安装时授权模型，无需运行时权限弹窗；Android 6+ 才需要动态申请存储/悬浮窗。车机 ROM 可能无权限弹窗界面，申请失败要给出明确提示。
- 车机常见无百度/Google 输入法，搜索页避免依赖联想输入，提供拼音/首字母搜索与热门搜索兜底。

### 5.6 测试矩阵（老版本必测）

| 类型 | 覆盖 | 重点验证 |
| --- | --- | --- |
| 模拟器 | API 21、22、23、24、25 + 1024×600 / 800×480 | 安装启动、主链路播放、切歌、歌词、通知栏、后台播放 |
| 真机（老车机） | Android 5.1 / 6.0 / 7.1 后装安卓大屏，仅 v7a | 蓝牙上下车续播/暂停、方向盘按键、方向盘/旋钮焦点、熄火休眠唤醒、自启、悬浮歌词 |
| 兼容项 | HTTPS 音源、缓存/离线、本地/U 盘、低内存杀后台恢复 | 不崩溃、不黑屏、不卡死、播放中断可恢复 |

---

## 6. 分阶段实施路线

| 阶段 | 内容 | 验收标准 |
| --- | --- | --- |
| 阶段 1：车机模式骨架 | 设置项、自动/手动识别、车机版首页与播放页布局、大触控/深色规范、多分辨率适配 | 模拟器（含 API 21 + 1024×600）+ 后装安卓车机横屏下可完成「找歌-播放-切歌-看歌词」主链路 |
| 阶段 2：系统深度集成 | `CarModule`（蓝牙、按键、屏幕常亮、自启）、音量淡入淡出、断点续播、弱网重试；老系统 API 守卫与 TLS 兼容 | 车机蓝牙上/下车自动续播/暂停；方向盘按键全链路可用；断电重启恢复播放；Android 5.1/6.0 真机验证通过 |
| 阶段 3：离线与同步 | 离线模式、WiFi 自动缓存、本地/U 盘音乐、同步歌单/进度、手机遥控 | 无网络环境下可播放已缓存歌曲；手机端歌单/进度可在车机侧看到 |
| 阶段 4：高级能力 | 场景电台、精简歌词、导航避让、旋钮焦点、桌面小组件 | 驾驶中一键开播场景电台；导航播报时音乐自动避让 |
| 阶段 5：生态扩展（可选） | `MediaBrowserService`、Android Auto / 语音助手、车载音效、驾驶限制 | 系统媒体控件/语音可控制播放；海外环境可被 Android Auto 识别 |

---

## 7. 风险与注意事项

1. **分发与合规**：lx-music 依赖第三方音源接口，车厂应用商店基本无法上架，需按侧载（GitHub Release）分发；Android Auto 需 Google Play 审核且国内不可用，不应作为主路线。
2. **`targetSdk 29`**：当前工程目标版本偏低，在 Android 13+ 车机上可能遇到通知、存储、蓝牙权限行为差异；车机适配阶段需要做一次 `targetSdk` 升级与权限补丁（`BLUETOOTH_CONNECT` 等），同时不能影响 Android 5~7 的行为。
3. **老车机系统与硬件兼容**：Android 5~7 的音频焦点、通知、悬浮窗、TLS 根证书、解码能力存在差异，且 1~2GB 内存、老 SoC 渲染偏慢；需按第 5 节做 API 守卫、降级策略与真机回归。Android 4.4 不在 RN 0.73 支持范围，需明确放弃或单独立项。
4. **屏幕碎片化**：车机分辨率/DPI 差异大（800×480、1024×600 到 2560×1440），必须基于尺寸而非固定像素做布局，并在多分辨率模拟器上回归。
5. **车机电源与后台**：车机常电但系统可能深度管控后台；需要提供「开机自启」「忽略电池优化」引导，并在测试中覆盖熄火休眠后唤醒。
6. **蓝牙/音频焦点**：不同车机蓝牙协议栈差异大，A2DP 连接判定需要兼容多品牌，音频焦点恢复要做兜底。
7. **录音/权限与隐私**：不做语音识别则避免引入录音权限；若后续加语音点歌需单独声明权限与说明。
8. **代码维护**：尽量不要在 `Home`/`PlayDetail` 里堆满 `if (isCar)`，把车机 UI 变体抽成独立组件/屏幕，共用 `core/` 层逻辑，避免影响手机版回归。

---

## 8. 待确认事项

1. 目标载体优先级：先做原生安卓车机 APK，还是必须支持 Android Auto / 投屏互联？
2. 需要覆盖的最低车机 Android 版本：**Android 5.0（API 21）为默认底线**是否可以接受？如果存量中有大量 Android 4.4（API 19）车机，需要单独评估降级 RN 或原生重写的成本。
3. 是否需要独立应用图标与包名（与手机版可同时安装），还是同一个 APK 内自动切换？
4. 是否需要手机端遥控车机（局域网）这类配套功能，还是先专注车机端自播放？
5. 是否有目标车机机型/系统版本清单（用于兼容性测试范围）？

---

## 9. 阶段 1 实施记录（代码改造）

最低版本已确认按 **Android 5.0（API 21）** 执行。阶段 1 已完成如下改造：

### 9.1 设置项与设置页

- 新增设置（`src/config/defaultSetting.ts`、`src/types/app_setting.d.ts`）：
  - `car.mode`: `auto`（自动识别）/ `on`（强制开启）/ `off`（关闭），默认 `auto`
  - `car.lyricMode`: `full` / `single-line` / `off`，默认 `full`
  - `car.keepScreenOn`: 播放详情页保持屏幕常亮，默认开启
  - `car.darkTheme`: 车机模式下强制深色主题，默认开启
- 设置页新增「车机模式」分区（`src/screens/Home/Views/Setting/settings/Car/`），已注册到设置导航（横屏 `NavList` 与竖屏 `Main`）。
- 三套文案（`zh-cn` / `zh-tw` / `en-us`）已同步新增对应 key。

### 9.2 车机环境识别

- 原生新增 `CarModule`（`android/.../car/CarModule.java`、`CarPackage.java`，已注册到 `MainApplication`），返回 `uiModeType`、`isCarUiMode`、`isAutomotive`、`hasTelephony`、屏幕像素尺寸、DPI 与系统版本。
- JS 层 `src/utils/nativeModules/car.ts` 封装原生调用，模块缺失时安全返回 `null`。
- `src/core/car.ts` 负责环境判断与模式状态：
  - 优先：系统车机 UI 模式 / Android Automotive；
  - 兜底：横屏 + 无通话功能 + 宽度 ≥ 1024px、高度 ≤ 800px、宽高比 ≥ 1.5（兼容不声明车机模式的老车机/国产车机，避免误判大平板）。
- `src/store/car/hook.ts` 提供 `useCarMode()`，设置变更实时生效。
- `src/app.ts` 启动时初始化车机检测；`src/theme/themes/index.ts` 在车机模式且开启 `car.darkTheme` 时使用深色主题。

### 9.3 车机版界面

- **首页**（`src/screens/Home/Car/`）：左侧大图标 + 文字导航栏、顶部大标题、内容区复用现有搜索/歌单/排行榜/我的列表/设置视图、底部大尺寸播放条（封面、歌名、可拖动进度条、大触控上一首/播放暂停/下一首）。
- **播放详情页**（`src/screens/PlayDetail/Car/`）：左侧大封面 + 歌曲信息 + 进度条 + 大触控控制按钮，右侧大字歌词；歌词支持多行、单行（当前句 + 下一句）、关闭三种模式；根据 `car.keepScreenOn` 控制保持亮屏。
- 横屏且车机模式时启用上述车机布局；竖屏车机（或强制开启车机模式的竖屏设备）回退到原有竖屏布局，避免布局挤压。
- 大触控尺寸随窗口高度自适应，适配 800×480、1024×600、1280×720、1920×720 等车机屏幕。

### 9.4 本地验证建议

当前仓库未安装 `node_modules`，未执行 TS 类型检查与 ESLint，合入前建议执行：

```bash
npm install
npm run lint
npm run dev   # 或 npm run pack:android:debug
```

真机/模拟器验证项：

1. 普通手机（竖屏/横屏）默认不进入车机模式，界面与改造前一致。
2. 设置 → 车机模式 → 强制开启：横屏首页与播放页切换为车机布局，主题变为深色；关闭后恢复。
3. 模拟器（API 21、1024×600 / 800×480）车机布局不溢出、按钮可点、进度条可拖动、歌词滚动/单行模式正常。
4. 车机模式播放详情页按 `car.keepScreenOn` 保持/释放屏幕常亮。

---

## 10. 阶段 2 实施记录（系统深度集成）

### 10.1 新增设置项

| 设置项 | 默认值 | 说明 |
| --- | --- | --- |
| `car.resumePlayTime` | `true` | 车机模式下默认记住播放进度（断点续播），关闭后回退 `player.isSavePlayTime` |
| `car.volumeFade` | `true` | 车机模式下起播/切歌时音量淡入（约 260ms，防车机功放爆音） |
| `car.autoResumeOnBluetooth` | `true` | 车机模式下连接蓝牙（A2DP）时自动续播 |
| `car.pauseOnBluetoothDisconnect` | `true` | 车机模式下断开蓝牙时自动暂停 |
| `car.autoStart` | `false` | 车机模式下开机自动启动（需系统允许自启） |

以上设置已接入设置页「车机模式」分区，并同步三套语言文案。

### 10.2 原生层扩展（`CarModule` / `CarBootReceiver`）

- `CarModule` 新增 `getCarInfo` 字段 `a2dpConnected`，新增 `setAutoStart(boolean)`，以及原生事件 `carA2dpStateChanged`（`{ connected, state }`）。
- A2DP 连接状态通过 `BluetoothA2dp.ACTION_CONNECTION_STATE_CHANGED` 广播监听，按 `Build.VERSION.SDK_INT` 兼容 Android 13+ 的 `registerReceiver(..., RECEIVER_EXPORTED)` 与老系统旧接口；蓝牙权限缺失或注册失败时静默降级。
- 新增 `CarBootReceiver`：开机（`BOOT_COMPLETED` / `QUICKBOOT_POWERON`）读取 SharedPreferences 中的 `autoStart` 开关，开启时拉起应用；捕获异常避免后台启动被系统限制时崩溃。
- `AndroidManifest.xml` 增加 `BLUETOOTH`（maxSdkVersion 30）、`BLUETOOTH_CONNECT`、`RECEIVE_BOOT_COMPLETED` 权限与开机广播接收器。

### 10.3 JS 层行为

- `src/core/init/car.ts`：初始化时同步开机自启开关；监听设置变更同步原生；监听 A2DP 连接/断开事件，车机模式下按开关自动续播/暂停。
- `src/plugins/player/volumeFade.ts`：新增 `playWithFade` / `pauseWithFade` / `cancelVolumeFade`，接入 `setPlay` / `setPause` / `setStop` 与切歌起播流程（`playList.ts`）；手动调节音量时自动取消防淡入，避免覆盖用户音量。
- `src/core/car.ts` 新增 `isSavePlayTimeEnabled()`：车机模式开启 `car.resumePlayTime` 时默认记住进度；已替换 `core/player/player.ts` 的恢复进度判断与 `core/init/player/playProgress.ts` 的进度保存判断。
- 老系统兼容：新增原生代码均做了 API 级别守卫（API 33 广播注册标记、SharedPreferences、蓝牙接口异常兜底）；TLS 兼容（自带 Conscrypt）暂未引入依赖，建议在 Android 5.1/6.0 真机验证 HTTPS 音源后再决定是否补充。

### 10.4 阶段 2 验证项

1. 车机模式播放中打开/关闭蓝牙：断开自动暂停，重连自动续播；关闭对应开关后不再触发。
2. 车机模式下退出应用再启动（或重启车机）：播放进度从上次位置恢复；关闭 `car.resumePlayTime` 后从 0 开始。
3. `car.volumeFade` 开启时起播/切歌音量由低渐入，关闭或非车机模式时行为与原来一致。
4. 开启 `car.autoStart` 后重启设备（Android 5~9 车机）可自动拉起应用；未开启时不拉起。
5. 普通手机/非车机模式下，蓝牙事件不会触发自动播放或暂停。

---

## 11. 阶段 3 ~ 5 实施记录

### 11.1 已实现功能

| 阶段 | 功能 | 实现要点 |
| --- | --- | --- |
| 阶段 3 | 弱网策略 | 车机模式下加载超时从 25s 缩短为 12s，URL 刷新重试次数从 2 次增加到 3 次（`src/core/init/player/playerEvent.ts`） |
| 阶段 3 | 离线模式 | 新增 `car.offlineMode`（默认关）：车机模式下仅使用「已缓存 URL + TrackPlayer 已缓存音频」播放，未缓存歌曲抛出提示 `car_offline_no_cache`（`src/core/music/online.ts`） |
| 阶段 3 | 手机遥控车机（局域网） | 新增 `car.remoteControl`（默认关）：`CarModule` 用 `ServerSocket` 在 8765 端口启动局域网 HTTP 服务，手机浏览器打开页面可遥控上一首/播放暂停/下一首/音量±；设置页显示本机局域网地址（兼容 WiFi/热点/以太网/车联网） |
| 阶段 3 | 歌单/进度同步 | 复用现有 `sync` 同步服务，未新增代码 |
| 阶段 4 | 场景电台（漫游电台） | 车机首页标题栏新增「漫游电台」按钮：随机从「我的喜欢」→「默认列表」选歌，并自动切换随机播放模式（`src/core/carRadio.ts`） |
| 阶段 4 | 精简歌词 / 多屏适配 | 阶段 1 已实现多行/单行/关闭歌词与大触控自适应；本阶段补充驾驶专注模式的强制单行歌词 |
| 阶段 5 | TTS 语音播报歌名 | 新增 `car.voiceAnnounce`（默认关）：`CarModule.speak` 调用系统 `TextToSpeech`，切歌时播报「歌名 - 歌手」（`src/core/init/car.ts`） |
| 阶段 5 | 驾驶专注模式 | 新增 `car.drivingMode`（默认关）：车机播放页隐藏封面、歌词强制精简为单行，减少行车分心（`src/screens/PlayDetail/Car/`） |

新增设置项：`car.remoteControl`、`car.voiceAnnounce`、`car.offlineMode`、`car.drivingMode`，均已接入设置页「车机模式」分区并同步三套文案。

### 11.2 暂缓项及原因

| 功能 | 暂缓原因 / 后续方向 |
| --- | --- |
| 本地音乐 / U 盘扫描 | 需要 MediaStore/SAF 扫描、本地音乐列表页与 `local` 音源完整链路，改动面较大，建议作为独立迭代；当前已有「下载列表」与本地导入能力可先行使用 |
| 导航播报避让（深度 duck） | 现有 `player.isHandleAudioFocus` 已处理音频焦点丢失暂停；精细 duck（导航播报时压低音量）需修改 RNTP fork 原生层 ExoPlayer 音频焦点逻辑 |
| 旋钮 / 遥控器焦点导航 | 需要原生 `KeyEvent`（D-pad/旋钮）转发与完整焦点链，建议结合目标车机实测后按需实现 |
| 桌面小组件 | 需要新增 AppWidgetProvider 与 RemoteViews 布局，属于独立原生 UI 模块 |
| 手机↔车机同步 / 独立同步通道 | 现有 `sync` 同步服务已可同步歌单与设置，车机与手机登录同一同步码即可；跨端播放进度实时同步成本较高，暂不实现 |
| MediaBrowserService / Android Auto / 语音点歌 | Android Auto 依赖 GMS 且国内基本不可用，需提升 targetSdk 并通过 Google Play 审核；语音点歌需要录音权限与额外授权说明，暂缓 |
| 车载音效（均衡器等） | `AudioEffect` 需要播放器 AudioSessionId，当前 RNTP fork 未向 JS 暴露，需要原生层扩展后再做 |

### 11.3 验证说明

- 在 `node_modules` 不完整（此前 `npm ci` 被中断，缺少 `react-native-track-player` 等包类型）的情况下已执行 `tsc --noEmit` 与 ESLint：新增/修改的车机相关文件除「缺少第三方模块类型」导致的既有报错外无类型与规范错误；三套语言 JSON 已校验可解析且 key 一致。
- 仍建议补全依赖后执行 `npm run lint` 与完整安卓构建，并按各节验证项在 API 21 模拟器及 Android 5.1/6.0 车机真机上回归。

### 11.4 自动打开热点

- 新增设置 `car.autoHotspot`（默认关）：开启手机遥控且打开该设置时，应用启动或设置变更时自动打开本机 WiFi 热点，手机连接该热点即可访问遥控地址；关闭手机遥控或该设置时，仅关闭由本应用开启的热点，不影响用户手动开启的热点。
- `CarModule.setHotspotEnabled` 优先反射调用 `WifiManager#setWifiApEnabled`（兼容 Android 5~8 车机），失败时尝试 `ConnectivityManager#startTethering`；均失败返回 `manual`，由 JS 层提示用户在系统设置中手动打开热点（Android 9+ 非系统应用反射可能受限）。
- `AndroidManifest.xml` 增加 `CHANGE_WIFI_STATE`、`ACCESS_NETWORK_STATE`、`CHANGE_NETWORK_STATE` 权限；`getLocalIpAddress` 优先返回私有网段地址并跳过蜂窝网卡，避免热点/局域网地址显示错误。
- 设置页「手机遥控」下方新增「开启手机遥控时自动打开热点」开关与说明文案，并同步三套语言文案。
