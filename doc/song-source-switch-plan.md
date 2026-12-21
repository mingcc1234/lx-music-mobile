# 歌曲换源方案（车机版优先）

> 适用：`lx-music-mobile` 安卓版 / 车机版。
> 相关资源：已从 [pdone/lx-music-source](https://github.com/pdone/lx-music-source) 下载音源脚本并放入 `src/resources/userApi/`（18 个源 + `index.json` 清单）。

---

## 1. 背景与目标

车机场景下歌曲播放失败通常来自三类原因：当前音源接口失效、平台版权/会员限制、隧道/地库弱网或限流。用户需要的是**少操作、能自动恢复**的换源能力：

- **自动**：当前音源取不到播放地址时，先在同平台换一个可用音源，再跨平台匹配换源，尽量不让播放中断。
- **手动**：提供一个车机大触控「换源」按钮，一次点击完成换源；停车场景可查看候选列表。
- **可记忆**：换源成功后记住该歌曲的成功来源，下次播放直接走可用源。
- **可管理**：内置音源可在设置中启用/排序/更新，失效源可禁用。

---

## 2. 已落地资源：内置音源脚本

已从上游仓库下载各源最新的 `latest.js` 并整理到：

```
lx-music-mobile/src/resources/userApi/
├── index.json          # 清单：upstream、更新时间、sources[]{ id, file, name, version, author, sizeKB }
├── changqing.js
├── doubao.js
├── feichangdao.js
├── fish.js
├── flower.js
├── grass.js
├── helloworld.js
├── huanyin.js
├── huibq.js
├── hyw.js
├── jiexiang.js
├── juhe.js
├── qdy.js
├── qingliang.js
├── suyin.js
├── xinghai.js
├── xinglan.js
└── yuningxi.js
```

| id | 名称 | 版本 | 作者 | 体积 |
| --- | --- | --- | --- | --- |
| changqing | 长青SVIP音源 | 1.3.0 | SVIP | 27KB |
| doubao | 豆包定制[聚合音源] | 11.11 接口满编版 | 豆包定制 | 62KB |
| feichangdao | 非常刀 | v5 | 群主要进去 | 18KB |
| fish | fish_music | 1.10.0 | 大鱼吃小鱼 | 599KB |
| flower | 野花 | 1 | - | 10KB |
| grass | 野草 | 1 | - | 9KB |
| helloworld | HelloWorld 聚合源 | 260925 | hello world | 21KB |
| huanyin | 幻音音源 | v3 | 竹佀 | 7KB |
| huibq | Huibq_lxmusic源 | v1.2.0 | Huibq | 3KB |
| hyw | HYWmusic_公益版 | v1.3.2 | Ryn | 24KB |
| jiexiang | 杰翔聚合音源 | 2.4.8 | - | 83KB |
| juhe | 聚合API接口 (CF) | 3 | lerd | 1KB |
| qdy | 全豆要[聚合音源] | 9.7 修复优化版 | 全豆要 等 | 30KB |
| qingliang | 轻量音源（四平台多源并行） | 2.1.0 | 本地定制 | 26KB |
| suyin | 溯音音源 | v1 | 竹佀 | 18KB |
| xinghai | 星海音乐源 | v3.2.23 | 万去了了 / 科学大魔王 | 26KB |
| xinglan | 星澜聚合音源 (StellarWave) | v4.0.2 | 星澜团队 | 74KB |
| yuningxi | lx-玉宁熙-Pro | v1.2.5 | ynx | 141KB |

说明：

- 只取各源 `latest.js`，未包含上游 `archive/` 中已归档的失效源；共 18 个，低于应用「自定义源最多 20 个」上限。
- 已将该目录加入 `.eslintrc.cjs` 的 `ignorePatterns` 与 `tsconfig.json` 的 `exclude`，不参与 lint/TS 检查，也不被 Metro 打包（未被 `require` 引用）。
- **当前仅完成资源入库，尚未接入应用导入/加载逻辑**；接入方式见 4.2 节。
- 脚本文件头均带 `@name/@version/@author` 注释，符合 `utils/data.ts` 中 `addUserApi` 的解析格式。

---

## 3. 现状盘点（现有换源链路）

| 环节 | 位置 | 现状 |
| --- | --- | --- |
| 播放 URL 解析 | `src/core/player/player.ts` `getMusicPlayUrl` | 优先读歌曲 `meta.toggleMusicInfo` 调 `getMusicUrl(allowToggleSource: false)`；失败再走原歌曲 `getMusicUrl`；`onToggleSource` 回调当前仅更新状态文案 |
| 自动换源（跨平台） | `src/core/music/online.ts` `getMusicUrl` → `src/core/music/utils.ts` `handleGetOnlineMusicUrl` | 原平台取 URL 失败且允许换源时，调用 `getOtherSource(musicInfo)` 搜索其它平台候选，再由 `getOnlineOtherSourceMusicUrl` 逐个尝试（`retryedSource` 去重），`requestMsg.tooManyRequests` 走延迟重试 |
| 候选匹配 | `src/utils/musicSdk/index.js` `findMusic` / `searchMusic` | 跨平台搜索（排除当前源与 `xm`），按歌名规范化包含、歌手、时长 ±5s、专辑等多级规则挑选最相似歌曲；搜索依赖内置 `musicSdk` 的平台搜索接口，不经过自定义源 |
| 手动换源 | `src/screens/Home/Views/Mylist/MusicList/MusicToggleModal.tsx`、`listAction.ts` `handleToggleSource` | 我的列表菜单「歌曲换源」→ 弹窗按平台展示搜索结果 → 确认后替换列表项（重复歌曲确认、保持原位置、若正在播放则切到新歌曲） |
| 换源记录 | `src/types/music.d.ts` `meta.toggleMusicInfo` | **待补**：类型与 `player.ts` 的读取已存在，但自动换源成功后未回写 `toggleMusicInfo`，下次播放仍从原歌曲/原源开始 |
| 自定义音源（user API） | `src/core/userApi.ts`、`src/core/init/userApi/index.ts`、`src/utils/nativeModules/userApi.ts`、`src/plugins` 外接 QuickJS | 支持 `musicUrl` / `lyric` / `pic` 三类动作；同一时间只加载一个源（`common.apiSource`），切换时 `destroy` 旧脚本再 `loadScript`；通过 `global.lx.apis[source]` 与 `qualityList` 注入；`src/core/music/utils.ts` 的 `assertApiSupport` 用于校验当前源是否支持该平台/音质 |
| 车机已有能力 | 阶段 1~3 改造 | 车机模式 URL 刷新重试次数 3 次、加载超时 12s、离线模式（仅缓存）、驾驶专注模式、大触控播放页 |

关键结论：

1. 现有自动换源只做了「跨平台搜索匹配」，**没有利用已下载的多个 user API 源做同平台多源切换**（同平台同歌曲 ID 无需搜索匹配，命中率更高、速度更快）。
2. 换源成功后缺少「记忆」，下次播放仍会先失败再换源。
3. 车机端缺少一键换源入口，现有手动换源依赖列表长按菜单 + 弹窗，不适合行车中操作。
4. 18 个内置源尚未导入到 `userApis`，需要设计首次导入/更新/推荐源策略。

---

## 4. 方案设计

### 4.1 三层换源模型

```
播放取 URL 失败 / 用户点击「换源」
        │
        ▼
L1 同平台多源切换（优先，成本最低）
  当前平台(url 对应的 source) + 已启用的其它 user API 源
  · 无需重新搜索匹配，沿用原歌曲 ID/平台
  · 按「源优先级」依次 setUserApi → 重取 URL
  · 成功：记录偏好源，继续播放
        │ 全部失败
        ▼
L2 跨平台换源（增强现有逻辑）
  getOtherSource(musicInfo) 搜索候选
  · 候选过滤：目标平台需有可用源（assertApiSupport）
  · 逐个尝试，成功后回写 meta.toggleMusicInfo + 缓存映射
        │ 全部失败
        ▼
L3 失败兜底
  · 提示「换源失败」；车机模式可自动下一首（可配置）
  · 记录失败源采样，用于后续源可用性排序/禁用
```

**L1：同平台多源切换（新增，核心增量）**

- 触发条件：
  - 播放失败重试当前 URL 后仍失败（`getMusicPlayUrl` catch 链路）；
  - 用户点击车机「换源」按钮；
  - （可选）后台 `preloadNextMusic` 探测下一首时发现当前源不可用，提前预警。
- 执行流程：
  1. 取当前歌曲的 `source`（kw/kg/tx/wy/mg），读取「已启用内置源列表 + 每个源声明支持的平台/音质」（来自 user API 脚本 init 时上报的 `sources`，导入时可先从 `index.json` 粗筛，运行时以 init 结果为准）。
  2. 按优先级（设置 `car.preferredSourceIds` 或默认顺序：huibq → huanyin → changqing → qingliang → …）过滤出支持该平台/音质的候选源，排除当前失败源。
  3. 依次切换：`setApiSource('user_api_<id>')`（内部会 `destroy` 旧 QuickJS 上下文并加载新脚本）→ 等待 `global.lx.apiInitPromise[0]` 初始化完成 → 重新请求 `getMusicUrl`。
  4. 任一源成功 → 记录该歌曲的偏好源（例如在 `meta` 上增加 `preferredApiId`/`toggleMusicInfo`，或存独立缓存 `source_pref__<musicId>`），并触发 UI 提示。
  5. 全部失败 → 回退原音源状态，进入 L2。
- 实现约束：
  - 切换 active source 是全局操作，需要**互斥锁 + 防抖**（同一时间只允许一个切换流程），避免并发请求互相覆盖 `global.lx.apis`。
  - 切换源后 `global.lx.qualityList` 会变化，正在播放的队列/下一首预加载需能感知；若当前音质不被新源支持，走 `getPlayQuality` 自动降级。
  - 单次 L1 最多尝试 2 个备用源、单源超时 ≤ 4s（车机模式），避免隧道/地库长时间等待。

**L2：跨平台换源（增强现有逻辑）**

- 现有 `handleGetOnlineMusicUrl` / `getOnlineOtherSourceMusicUrl` / `findMusic` 链路保留，改动点：
  1. **候选过滤**：`getOnlineOtherSourceMusicUrl` 已用 `assertApiSupport(musicInfo.source)` 过滤；补充过滤「无可用 user API 源」的平台，减少无效搜索/请求。
  2. **成功回写**：URL 获取成功时把目标 `toggleMusicInfo` 写回歌曲 `meta.toggleMusicInfo`（列表数据通过 `updateListMusics` 更新，当前播放通过 `playerState.musicInfo` 更新），下次播放直接优先走成功源；记录时间戳便于过期清理。
  3. **结果缓存**：以 `songId` 为 key 缓存「原平台 → 换源歌曲/平台」映射到 AsyncStorage（带 TTL，如 7 天），命中直接尝试，减少每次搜索耗时。
  4. **超时与次数上限**：车机模式限制最多尝试 2 个平台、总耗时 ≤ 8s；失败后清空重试计数并提示。
  5. **与离线模式联动**：`car.offlineMode` 开启或网络不可用时跳过 L1/L2 网络请求，直接使用缓存 URL/已缓存音频，避免无意义等待。
  6. `tooManyRequests` 继续沿用延迟重试（`delayRetry`），但超限后不做二次换源。

**L3：失败兜底与体验**

- 车机模式显示大字号状态提示：「正在切换音源…」→「已切换至 XX（平台）」/「换源失败」。
- 播放失败且换源失败后：沿用现有自动下一首逻辑（`playerEvent.ts` 的 `addDelayNextTimeout`），车机模式可将延时缩短为 2s。
- 记录每首歌最近失败/成功源，供设置页展示与源排序参考。

### 4.2 内置音源接入（把 18 个源用起来）

目标：车机版开箱有可用音源池，同时不破坏手机版现有逻辑。

1. **资源读取**
   - 方案 A（推荐，改动小）：在构建期把 `src/resources/userApi/` 下的 `.js` 与 `index.json` 复制到 Android `assets` 或通过 Metro 静态 `require`；运行时按 `index.json` 清单读取对应脚本字符串。
   - 方案 B（更保守）：设置页「自定义源管理」增加「内置音源」入口，用户点击「一键导入推荐源」时再读取并 `importUserApi(script)`，不静默写入存储。
2. **导入逻辑（新增 `src/core/carSources.ts`）**
   - 按 `index.json` 顺序遍历：读取脚本 → 比对已有 `userApis`（按源 `name`/`@version` 去重）→ 新版本覆盖、旧版本跳过 → `importUserApi` 写入 AsyncStorage。
   - 默认只导入**推荐源**（建议 `huibq`、`huanyin`、`changqing`、`qingliang` 四个小体积源，共约 63KB），其余源在设置页按需启用；避免默认加载 `fish.js`（599KB）等大脚本占用低配车机内存。
   - 遵守 20 个上限：18 个内置 + 预留 2 个用户自导入名额；`user_api_max_tip` 已有提示。
   - 默认选中推荐源作为 `common.apiSource`（如 `user_api_huibq`），切换走 `setApiSource`。
3. **更新与健康检查**
   - 手动更新：设置项「检查内置源更新」拉取上游 `latest.js`，校验文件头 `@name/@version` 与来源白名单后覆盖本地存储，失败保留旧版。
   - 健康状态：参考上游 `probe.py` 思路（不执行脚本，只探测脚本内声明的主机连通性）或运行期失败统计，设置页显示「可用/失效」，连续失败自动降级排序或禁用。
   - 不建议在行车过程中自动热更新脚本，避免状态突变导致播放中断。

### 4.3 车机端交互

- **一键换源按钮**：
  - 位置：车机播放页左侧控制区（与上一首/播放/下一首同排或下方）大按钮（≥72dp），播放条可选增加小入口。
  - 行为：点击后若当前可用直接按 L1→L2 执行自动换源，过程中按钮置灰 + 状态文案「正在切换源...」，成功 Toast + 歌名/平台提示，失败 Toast 并保持原状态。
- **状态提示**：复用 `toggle_source_try`、`toggle_source_failed`，新增车机文案：
  - `car_switch_source`（换源）
  - `car_switch_source_doing`（正在切换音源…）
  - `car_switch_source_success`（已切换至 {name}）
  - `car_switch_source_failed`（换源失败，请检查网络或音源）
- **驾驶专注模式**：隐藏候选弹窗，仅保留一键换源；Toast 字号加大，减少阅读成本。
- **设置项（建议新增）**：
  - `car.autoSourceSwitch`（默认开）：播放失败时自动换源；
  - `car.preferredSourceIds`（默认推荐源顺序）：同平台多源切换的优先级；
  - `car.sourceSwitchTimeout`（可选，默认 8s）：换源总超时。
- **手动候选列表**：沿用现有 `MusicToggleModal`（搜索各平台候选并确认），在车机模式下可复用但放至停车/非驾驶专注状态使用。

### 4.4 核心时序（自动换源）

```
播放/切歌
  └─ getMusicPlayUrl(musicInfo)
       ├─ 有 meta.toggleMusicInfo → 尝试该源 URL（allowToggleSource:false）
       │     └─ 失败或不存在 → 回到原歌曲
       ├─ getMusicUrl(原歌曲)
       │     ├─ 成功 → 播放
       │     └─ 失败（非 tooManyRequests）→ L1 同平台备用源
       │           ├─ 逐个 setApiSource → 初始化 → getMusicUrl → 成功 → 记录偏好源 → 播放
       │           └─ 全失败 → L2
       ├─ L2: getOtherSource(原歌曲) 搜索匹配候选（过滤无可用源的平台）
       │     ├─ getOnlineOtherSourceMusicUrl 逐个尝试
       │     └─ 成功 → 回写 meta.toggleMusicInfo + 缓存映射 → saveMusicUrl → 播放
       └─ 全失败 → 提示 + 自动下一首（车机模式缩短等待）
```

### 4.5 分阶段实施

| 阶段 | 内容 | 验收标准 |
| --- | --- | --- |
| P1 内置源接入 | `core/carSources.ts` 读取 `index.json` 与脚本、导入推荐源、设置页「内置音源」管理与状态显示 | 首次启动/手动导入后自定义源列表出现推荐源，默认可选中并可正常取 URL；重复启动不重复导入；低配车机启动耗时无明显增加 |
| P2 L1 同平台多源切换 | 切换锁、源优先级、失败自动切下一源、成功后记录偏好源 | 关闭/失效当前源后播放，能自动切到同平台另一源并续播；切换过程不产生并发错乱 |
| P3 L2 增强 | `toggleMusicInfo` 成功回写、换源映射缓存、候选过滤、车机超时/次数限制 | 换源成功后再次播放同一首歌直接命中已成功源；弱网下换源在 8s 内结束并给出明确提示 |
| P4 车机交互 | 播放页一键换源大按钮、状态 Toast、驾驶专注模式限制、设置项 | 车机播放页单击一次即可完成换源；成功/失败提示清晰；驾驶专注模式下不弹出候选列表 |
| P5 管理与更新 | 内置源更新、健康检查/失败降级、源启用/禁用 | 设置页可查看源状态并手动更新；连续失败源自动降序或提示禁用 |

### 4.6 风险与注意事项

1. **第三方源安全与合规**：18 个脚本来自第三方社区仓库，可能随时失效或变更；应用通过 QuickJS 隔离运行并保留 `user_api_note` 风险提示。建议默认只启用少数推荐源、由用户显式确认导入，不在行车中自动更新脚本。
2. **内存与性能**：`fish.js` 约 600KB，老车机（1~2GB 内存）不宜默认加载；同一时间仅加载一个 user API（现有架构），切换源有 QuickJS 销毁/重建成本，需加锁并限制单次换源尝试数量。
3. **匹配准确性**：跨平台 `findMusic` 可能出现同名/不同版本误匹配，导致播错歌；保留时长 ±5s、歌手、专辑/版本等规则，必要时车机端换源成功后以 Toast 提示目标歌名+平台，便于用户察觉。
4. **音质降级与质量列表变化**：切换源后 `global.lx.qualityList` 变化，`getPlayQuality` 负责降级；换源记录需保存目标源 id 和音质，避免下次直接请求不支持音质。
5. **全局状态一致性**：`common.apiSource` 是全局单值，切换源会影响当前正在进行的其它请求；需要互斥与取消机制（参考 `apiInitPromise`、`gettingUrlId`）。
6. **离线/限流**：离线模式与无网络时跳过换源网络请求；`tooManyRequests` 走现有延迟重试，不做暴力换源。
7. **数据迁移**：新增 `meta.toggleMusicInfo` 回写与缓存需兼容旧歌曲数据（字段可选），列表备份/同步需能忽略未知 meta 字段或平滑序列化。
8. **20 个源上限**：18 个内置源已接近上限，需在导入前清理/去重，并提示用户预留额度。

---

## 5. 待确认事项（已按默认策略实现）

1. 内置源默认启用策略：**仅推荐 4 个小体积源**（`huibq,huanyin,changqing,qingliang`），其余可在设置页手动启用。
2. 是否允许静默自动导入：**允许**，启动时自动导入已启用（默认推荐）的内置源；用户可在设置页随时取消勾选，不影响原有自定义源。
3. L1 同平台自动切换：**允许修改全局当前音源**（切换成功后保持新音源；全部候选失败时恢复原音源）。
4. 车机一键换源失败后：**不自动跳下一首**，仅提示失败；自动播放失败时的下一首兜底沿用原有 `playerEvent.ts` 逻辑。

---

## 6. 实施记录（P1 ~ P5 全部完成）

### 6.1 资源与数据

- 新增脚本分块（由 `src/resources/userApi/*.js` 生成，供 Metro 直接打包为字符串）：
  - `src/resources/userApi/scripts.recommended.json`：4 个推荐源（约 66KB，启动时加载）
  - `src/resources/userApi/scripts.extra.json`：其余 14 个源（约 1.1MB，按需懒加载）
  - `src/resources/userApi/index.json` 补充每源的 `upstreamUrl` 与 `recommended` 字段
- 新增本地存储 key（`src/config/constant.ts`）：`@car_builtin_source_map`（内置源 slug → userApi id 映射）、`@car_source_stats`（成功/失败计数）、`@car_source_pref__<musicId>`（单曲偏好源）、`@car_toggle_source__<musicId>`（跨平台换源缓存，TTL 7 天）。
- 新增设置项（`src/types/app_setting.d.ts`、`src/config/defaultSetting.ts`）：
  - `car.autoSourceSwitch`：播放失败时自动换源（默认开启）
  - `car.builtinSources`：已启用内置源 slug 列表（逗号分隔，顺序即 L1 优先级，默认 `huibq,huanyin,changqing,qingliang`）

### 6.2 P1 内置音源接入与启动自动导入

- 新增 `src/core/carSources.ts`：
  - `ensureBuiltinSourceImported(slug)`：读取脚本、按 `@name` 去重/接管用户已手动导入的同名源、版本变化时移除旧脚本并导入新脚本、维护 slug → `userApi` id 映射。
  - `ensureEnabledBuiltinSourcesImported()`：导入所有已启用内置源；`activateBuiltinSource(slug)`：切换并等待接口初始化（6s 超时，复用 `apiInitPromise`）。
  - `getBuiltinSourcesOverview()` / `setBuiltinSourceEnabled()`：供设置页展示与勾选管理。
- 新增 `src/core/init/carSources.ts` 并在 `src/core/init/index.ts` 中于 `initI18n` 之后、`initUserApi` 之前执行：导入已启用内置源；当 `common.apiSource` 为空或失效时默认选中第一个导入成功的内置源（`init/index.ts` 改为读取最新的 `settingState.setting['common.apiSource']`）。
- `src/core/userApi.ts` 的 `importUserApi` 改为返回导入后的 `UserApiInfo`。

### 6.3 P2 L1 同平台多源切换

- `trySamePlatformSourceSwitch`（`src/core/carSources.ts`）：
  - 串行队列（`switchQueue`）避免并发切换导致 `global.lx.apis` 状态错乱；
  - 候选顺序：单曲偏好源 → `car.builtinSources` 顺序；跳过当前音源，最多尝试 3 个候选源；
  - 激活候选源后校验平台支持（`global.lx.qualityList[source]`）与音质（`resolveQuality` + `musicInfo.meta._qualitys`），调用 `musicSdk[source].getMusicUrl` 重取 URL；
  - 成功：保存 URL 缓存、记录 `@car_source_pref__<musicId>` 偏好源、累计成功计数，保持新激活源；
  - 全部失败：恢复原音源（`activateRestoreApi`），返回 `null` 进入 L2。
- 接入位置：`src/core/music/utils.ts` `handleGetOnlineMusicUrl` 的失败 catch 中，先尝试 L1，再走原有 L2 跨平台搜索。

### 6.4 P3 L2 增强

- `rememberToggledMusicInfo` / `getRememberedToggledMusicInfo`（`src/core/carSources.ts`）：
  - L2 成功后在 `handleGetOnlineMusicUrl` 中回写 `original.meta.toggleMusicInfo` 并写入 7 天 TTL 的本地缓存；
  - `src/core/player/player.ts` `getMusicPlayUrl` 在 `meta.toggleMusicInfo` 缺失时读取缓存映射，下次播放优先尝试已成功来源。
- 车机模式限制：`getOtherSource` 搜索超时 12s → 8s（车机模式）；L2 候选平台最多尝试 2 个（`otherSource.slice(0, 2)`）。
- 失败统计：`recordSourceResult(slug, success)` 累计各内置源成功/失败次数，供设置页展示。

### 6.5 P4 车机一键换源

- 新增 `src/core/carSourceSwitch.ts` `switchCurrentMusicSource()`：强制 L1（忽略当前可用性，跳当前源切下一个内置源）→ 失败再执行 L2 跨平台匹配；成功后通过 `setResource` 从当前进度无缝切换播放并 Toast 提示，失败提示后保持当前播放。
- 车机播放页（`src/screens/PlayDetail/Car/index.tsx`）左侧控制区新增 64dp 高「换源」大按钮（`share` 图标 + 文案），请求中禁用并显示「正在切换音源...」；驾驶专注模式下该按钮仍可用（无弹窗、低干扰）。
- 新增设置开关 `car.autoSourceSwitch`（`settings/Car/IsAutoSourceSwitch.tsx`）。

### 6.6 P5 内置音源管理与更新

- 设置页「车机模式」新增「内置音源」管理区（`settings/Car/BuiltinSources.tsx`）：
  - 列出 18 个内置源：名称、版本、体积、启用勾选、是否当前使用、待导入状态、失败次数；
  - 勾选/取消即时生效（勾选时自动导入脚本，取消后从 L1 候选池移除）；
  - 「更新已启用音源」按钮：通过 `updateBuiltinSource(slug)` 拉取 `upstreamUrl`（GitHub raw）最新脚本，校验 `/*` 注释头与 `@name`，版本不同则替换（旧脚本存在且为当前源时自动重新加载），并 Toast 汇报更新/最新/失败结果。
- 三套语言（zh-cn / zh-tw / en-us）同步新增 15 个文案 key。

### 6.7 校验情况

- `tsc --noEmit`：车机换源相关改动文件无类型错误（仓库其余第三方模块缺失类型的既有报错未变化）。
- ESLint：本次新增/修改的车机换源文件全部通过。
- 三套语言 JSON 校验通过、key 完全一致。

### 6.8 注意事项 / 后续建议

- `scripts.extra.json`（约 1.1MB）会进入 JS bundle，但仅在启用非推荐源时懒加载执行；如对包体敏感可改为 Android assets + 原生读取。
- 内置源脚本来自第三方，启动自动导入已启用源属于静默导入策略；如需合规上更保守，可改为首次启动弹出确认框。
- 依赖真实网络调用的验证（音源初始化、取 URL、GitHub 更新、L1/L2 换源）需要在真机/模拟器上执行。

### 6.9 默认启用策略调整（全部启用 + 获取失败自动停用）

- 默认启用全部 18 个内置源：`src/config/defaultSetting.ts` 的 `car.builtinSources` 改为全部源 id；启动时 `migrateBuiltinSourceDefaults()` 检测到旧默认值 `huibq,huanyin,changqing,qingliang` 时自动迁移为全部启用（不覆盖用户手动调整后的列表）。
- 内置音源在以下场景获取歌曲失败时自动停用（从 `car.builtinSources` 移除），并把原因持久化到 `@car_source_stats` 的 `lastError`（`code`/`detail`/`at`），同时写入 `error.log`：

| 失败原因 code | 场景 | detail |
| --- | --- | --- |
| `import_failed` | 启动导入脚本失败 | 错误信息 |
| `init_failed` | 音源激活后脚本上报初始化失败 | 脚本返回的 `errorMessage` |
| `init_timeout` | 音源激活初始化超过 6 秒 | - |
| `platform_unsupported` | 音源不支持当前歌曲平台 | 歌曲平台（kw/kg/tx/wy/mg） |
| `empty_url` | 音源返回空播放地址 | - |
| `request_failed` | 获取歌曲播放地址报错 | 错误信息（截断 200 字） |

- 触发点：`runSamePlatformSwitch` 逐个尝试候选源失败时；`handleGetOnlineMusicUrl` 中当前正在使用的内置音源取 URL 失败时（`recordActiveBuiltinSourceFailure`）。
- 设置页「内置音源」列表对已停用源展示「已停用：<原因>」；手动重新勾选会清除上次停用原因并重新导入启用。
- 原音源因获取失败被停用后，L1 全部失败时不再恢复该源，改为切到下一个已启用内置源。

### 6.10 无法播放时自动换源

- 取 URL 阶段：`handleGetOnlineMusicUrl` 把「当前音源初始化失败（`apiInitPromise` 为 false）」纳入统一失败处理，不再在进入 catch 前直接抛错；初始化失败同样会记录停用原因并进入 L1（同平台多源）→ L2（跨平台匹配）换源。
- 播放阶段：新增 `switchSourceForPlayError`（`src/core/carSourceSwitch.ts`），与手动换源共用 `switchMusicSource`（L1 同平台优先，失败后 L2 跨平台匹配，成功后 `setResource` 从当前进度续播并 Toast 提示）。
  - `playerEvent.ts` 的 `handleError`：首次音频错误仍先刷新 URL；刷新后仍报错时调用自动换源，换源失败再回退刷新 URL。
  - `playerEvent.ts` 的加载超时：首次超时刷新 URL，再次超时用 `switchSourceForPlayError` 尝试自动换源，仍未成功才跳下一首（每首歌最多一次超时换源）。
  - 受 `car.autoSourceSwitch` 开关控制，离线模式/本地歌曲/已下载歌曲不触发；手动换源按钮不受该开关影响。

### 6.11 移除车机模式「内置音源」设置入口

- 基本设置已有「音源」列表（系统音源 + 已导入的自定义源）用于选择当前音源，车机设置中的「内置音源」管理区不再保留：已从 `settings/Car/index.tsx` 移除并删除 `BuiltinSources.tsx` 及相关文案/管理函数。
- 内置源仍会在启动时按 `car.builtinSources` 自动导入并作为 L1 同平台换源候选池；失败原因仍记录到 `@car_source_stats` 与 `error.log`，但不再在设置页展示。
- `car.builtinSources` 默认值、旧默认值迁移、失败自动停用逻辑保持不变。

### 6.12 音源初始化失败自动换源

- 新增 `recoverFromSourceInitFailure(apiId, errorMessage)`（`src/core/carSources.ts`）：当前音源在启动加载或「基本设置 → 音源」切换后初始化失败时，自动停用该内置音源（记录 `init_failed` 原因到 `@car_source_stats` 与 `error.log`），并在开关 `car.autoSourceSwitch` 开启时依次尝试启用的内置音源（最多 3 个），成功后更新当前音源并 Toast「已切换至 XX」。
- 与播放取 URL 失败链路互斥：取 URL 等待初始化期间（`beginMusicUrlRequest`/`endMusicUrlRequest`）或换源流程进行中（`switchDepth`）不重复触发初始化恢复；若恢复成功则不再弹出「自定义源初始化失败」对话框。
- 获取歌曲地址失败、播放音频错误、加载超时三条链路继续沿用 L1 同平台 → L2 跨平台自动换源。
