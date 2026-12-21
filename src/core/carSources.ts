/* eslint-disable @typescript-eslint/no-var-requires */
import manifestJson from '@/resources/userApi/index.json'
import recommendedScriptsJson from '@/resources/userApi/scripts.recommended.json'
import settingState from '@/store/setting/state'
import { state as userApiState } from '@/store/userApi'
import { updateSetting } from '@/core/common'
import { importUserApi, removeUserApi } from '@/core/userApi'
import { setApiSource } from '@/core/apiSource'
import { getUserApiList, saveMusicUrl } from '@/utils/data'
import { getData, saveData } from '@/plugins/storage'
import { storageDataPrefix } from '@/config/constant'
import { toOldMusicInfo } from '@/utils'
import { log as writeLog } from '@/utils/log'
import { toast } from '@/utils/tools'
import musicSdk from '@/utils/musicSdk'

export interface BuiltinSourceMeta {
  id: string
  file: string
  name: string
  version: string
  author: string
  sizeKB: number
  upstreamUrl: string
  recommended: boolean
}

interface BuiltinManifest {
  upstream: string
  updatedAt: string
  sourceCount: number
  sources: BuiltinSourceMeta[]
}

interface BuiltinSourceMapping {
  apiId: string
  version: string
}

interface BuiltinImportResult {
  apiId: string
  version: string
  updated: boolean
  replacedApiId?: string
}

export type SourceFailCode = 'init_timeout' | 'init_failed' | 'import_failed' | 'platform_unsupported' | 'empty_url' | 'request_failed'

export interface SourceFailReason {
  code: SourceFailCode
  detail?: string
  at: number
}

interface SourceStatsItem {
  ok: number
  fail: number
  lastAt: number
  lastError?: SourceFailReason
}

type SourceStats = Record<string, SourceStatsItem>

export interface SamePlatformSwitchResult {
  url: string
  quality: LX.Quality
  musicInfo: LX.Music.MusicInfoOnline
  isFromCache: boolean
  apiId: string
  sourceName: string
}

const builtinManifest = manifestJson as BuiltinManifest
const recommendedScripts = recommendedScriptsJson as Record<string, string>
const API_INIT_TIMEOUT = 6000
const MAX_TRY_SOURCES = 3
const TOGGLE_CACHE_TTL = 7 * 24 * 60 * 60 * 1000
const TRY_QUALITYS_LIST = ['flac24bit', 'flac', '320k'] as const

let extraScripts: Record<string, string> | null = null
let mappingCache: Record<string, BuiltinSourceMapping> | null = null
let statsCache: SourceStats | null = null
let switchQueue: Promise<unknown> = Promise.resolve()
let switchDepth = 0
let playRequestPending = 0

export const isBuiltinSourceSwitching = () => switchDepth > 0
export const beginMusicUrlRequest = () => {
  playRequestPending += 1
}
export const endMusicUrlRequest = () => {
  playRequestPending -= 1
}
export const isMusicUrlRequestPending = () => playRequestPending > 0

const sleep = async(ms: number): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, ms)
})

const getExtraScripts = (): Record<string, string> => {
  if (extraScripts == null) {
    // 非推荐源脚本体积较大，按需懒加载
    extraScripts = require('../resources/userApi/scripts.extra.json') as Record<string, string>
  }
  return extraScripts
}

const getBuiltinScript = (slug: string): string => {
  if (recommendedScripts[slug]) return recommendedScripts[slug]
  return getExtraScripts()[slug] ?? ''
}

const truncateSourceName = (name: string) => name.length > 24 ? name.substring(0, 24) + '...' : name

const getMappingMap = async(): Promise<Record<string, BuiltinSourceMapping>> => {
  if (mappingCache == null) {
    // eslint-disable-next-line require-atomic-updates
    mappingCache = await getData<Record<string, BuiltinSourceMapping>>(storageDataPrefix.carBuiltinSourceMap) ?? {}
  }
  return mappingCache
}

const saveMappingMap = async(map: Record<string, BuiltinSourceMapping>) => {
  mappingCache = map
  await saveData(storageDataPrefix.carBuiltinSourceMap, map)
}

const getStatsMap = async(): Promise<SourceStats> => {
  if (statsCache == null) {
    // eslint-disable-next-line require-atomic-updates
    statsCache = await getData<SourceStats>(storageDataPrefix.carSourceStats) ?? {}
  }
  return statsCache
}

export const getEnabledBuiltinIds = (): string[] => {
  const raw = settingState.setting['car.builtinSources'] ?? ''
  const ids = raw.split(',').map(id => id.trim()).filter(Boolean)
  return ids.filter(id => builtinManifest.sources.some(source => source.id === id))
}

export const setEnabledBuiltinIds = (ids: string[]) => {
  const list: string[] = []
  for (const id of ids) {
    if (!list.includes(id) && builtinManifest.sources.some(source => source.id === id)) list.push(id)
  }
  updateSetting({ 'car.builtinSources': list.join(',') })
}

export const recordSourceResult = async(slug: string, success: boolean, reason?: SourceFailReason) => {
  try {
    const stats = await getStatsMap()
    const item = stats[slug] ?? { ok: 0, fail: 0, lastAt: 0 }
    if (success) {
      item.ok += 1
      delete item.lastError
    } else {
      item.fail += 1
      if (reason) item.lastError = reason
    }
    item.lastAt = Date.now()
    stats[slug] = item
    await saveData(storageDataPrefix.carSourceStats, stats)
  } catch {}
}

const truncateDetail = (text: string): string => text.length > 200 ? text.slice(0, 200) + '...' : text

const getErrorDetail = (err: unknown): string => {
  let message = ''
  if (err instanceof Error) message = err.message
  else if (typeof err === 'string') message = err
  else if (err && typeof err === 'object' && 'message' in err) message = String((err as { message?: unknown }).message ?? '')
  return message.trim()
}

const getFailureReasonFromError = (err: unknown): SourceFailReason => {
  const detail = getErrorDetail(err)
  if (detail === 'source init failed') {
    const message = userApiState.status.message
    const initDetail = message && message !== 'initing' ? message : ''
    return {
      code: initDetail ? 'init_failed' : 'init_timeout',
      detail: initDetail ? truncateDetail(initDetail) : undefined,
      at: Date.now(),
    }
  }
  if (detail === 'empty url') return { code: 'empty_url', at: Date.now() }
  return {
    code: 'request_failed',
    detail: detail ? truncateDetail(detail) : undefined,
    at: Date.now(),
  }
}

/**
 * 停用内置音源并记录停用原因（用于获取歌曲失败/初始化失败）
 */
const stopBuiltinSource = async(slug: string, reason: SourceFailReason) => {
  const enabledIds = getEnabledBuiltinIds()
  if (enabledIds.includes(slug)) setEnabledBuiltinIds(enabledIds.filter(id => id !== slug))
  await recordSourceResult(slug, false, reason)
  const meta = builtinManifest.sources.find(source => source.id === slug)
  writeLog.info(`[carSources] 音源已停用：${meta?.name ?? slug}(${slug})，原因：${reason.code}${reason.detail ? ` - ${reason.detail}` : ''}`)
}

const getBuiltinSlugByApiId = async(apiId: string): Promise<string> => {
  if (!apiId.startsWith('user_api')) return ''
  const mapping = await getMappingMap()
  return Object.keys(mapping).find(slug => mapping[slug].apiId === apiId) ?? ''
}

/**
 * 旧版本默认只启用 4 个推荐源，升级后默认改为启用全部内置源
 */
export const migrateBuiltinSourceDefaults = () => {
  if (settingState.setting['car.builtinSources'] !== 'huibq,huanyin,changqing,qingliang') return
  setEnabledBuiltinIds(builtinManifest.sources.map(source => source.id))
}

const getPreferredSourceSlug = async(musicId: string): Promise<string> => {
  try {
    return await getData<string>(`${storageDataPrefix.carSourcePref}${musicId}`) ?? ''
  } catch {
    return ''
  }
}

const savePreferredSource = async(musicId: string, slug: string) => {
  try {
    await saveData(`${storageDataPrefix.carSourcePref}${musicId}`, slug)
  } catch {}
}

/**
 * 确保内置音源已导入自定义源列表，必要时按版本更新
 */
export const ensureBuiltinSourceImported = async(slug: string): Promise<BuiltinImportResult | null> => {
  const meta = builtinManifest.sources.find(source => source.id === slug)
  if (!meta) return null
  const script = getBuiltinScript(slug)
  if (!script) return null
  const mapping = await getMappingMap()
  const userApiList = await getUserApiList()
  const mapped = mapping[slug]
  let existing = mapped ? userApiList.find(api => api.id === mapped.apiId) : undefined
  if (!existing) {
    const expectedName = truncateSourceName(meta.name)
    existing = userApiList.find(api => api.name === expectedName)
  }
  if (existing) {
    if (existing.version === meta.version) {
      if (!mapped || mapped.apiId !== existing.id) {
        await saveMappingMap({ ...mapping, [slug]: { apiId: existing.id, version: meta.version } })
      }
      return { apiId: existing.id, version: meta.version, updated: false }
    }
    await removeUserApi([existing.id])
  }
  const info = await importUserApi(script)
  await saveMappingMap({ ...(await getMappingMap()), [slug]: { apiId: info.id, version: meta.version } })
  if (existing && settingState.setting['common.apiSource'] === existing.id) {
    // 旧脚本被移除且正在使用，先将当前音源指向新脚本 id，由调用方/启动流程负责加载
    updateSetting({ 'common.apiSource': info.id })
  }
  return {
    apiId: info.id,
    version: meta.version,
    updated: true,
    replacedApiId: existing?.id,
  }
}

/**
 * 导入所有已启用的内置音源；返回第一个导入成功源的 apiId
 */
export const ensureEnabledBuiltinSourcesImported = async(): Promise<{ firstApiId: string | null }> => {
  const enabledIds = getEnabledBuiltinIds()
  let firstApiId: string | null = null
  for (const slug of enabledIds) {
    try {
      const imported = await ensureBuiltinSourceImported(slug)
      if (imported && firstApiId == null) firstApiId = imported.apiId
    } catch (err) {
      console.log(err)
      const detail = getErrorDetail(err)
      await stopBuiltinSource(slug, {
        code: 'import_failed',
        detail: detail ? truncateDetail(detail) : undefined,
        at: Date.now(),
      })
    }
  }
  return { firstApiId }
}

const waitApiReady = async(): Promise<void> => {
  if (global.lx.apiInitPromise[1]) return
  await Promise.race([global.lx.apiInitPromise[0], sleep(API_INIT_TIMEOUT)])
}

/**
 * 激活并加载一个内置音源（如已激活且状态正常则直接复用）
 */
export const activateBuiltinSource = async(slug: string): Promise<{ apiId: string, ok: boolean, reason?: SourceFailReason }> => {
  const imported = await ensureBuiltinSourceImported(slug)
  if (!imported) return { apiId: '', ok: false, reason: { code: 'import_failed', at: Date.now() } }
  const currentApiId = settingState.setting['common.apiSource']
  if (currentApiId === imported.apiId && userApiState.status.status && Object.keys(global.lx.qualityList).length > 0) {
    return { apiId: imported.apiId, ok: true }
  }
  await waitApiReady()
  setApiSource(imported.apiId)
  const ok = await Promise.race([
    global.lx.apiInitPromise[0],
    sleep(API_INIT_TIMEOUT).then(() => false),
  ])
  if (ok) return { apiId: imported.apiId, ok: true }
  const message = userApiState.status.message
  const detail = message && message !== 'initing' ? message : ''
  return {
    apiId: imported.apiId,
    ok: false,
    reason: {
      code: detail ? 'init_failed' : 'init_timeout',
      detail: detail ? truncateDetail(detail) : undefined,
      at: Date.now(),
    },
  }
}

const resolveQuality = (musicInfo: LX.Music.MusicInfoOnline, quality?: LX.Quality): LX.Quality => {
  const playQuality = quality ?? settingState.setting['player.playQuality']
  if (TRY_QUALITYS_LIST.includes(playQuality as typeof TRY_QUALITYS_LIST[number])) {
    const list = global.lx.qualityList[musicInfo.source]
    const targetQuality = TRY_QUALITYS_LIST
      .slice(TRY_QUALITYS_LIST.indexOf(playQuality as typeof TRY_QUALITYS_LIST[number]))
      .find(q => musicInfo.meta._qualitys[q] && list?.includes(q))
    if (targetQuality) return targetQuality
  }
  return '128k'
}

const runSamePlatformSwitch = async({ musicInfo, quality, isRefresh }: {
  musicInfo: LX.Music.MusicInfoOnline
  quality?: LX.Quality
  isRefresh: boolean
}): Promise<SamePlatformSwitchResult | null> => {
  switchDepth++
  try {
    return await runSamePlatformSwitchInner({ musicInfo, quality, isRefresh })
  } finally {
    // eslint-disable-next-line require-atomic-updates
    switchDepth--
  }
}

const runSamePlatformSwitchInner = async({ musicInfo, quality, isRefresh }: {
  musicInfo: LX.Music.MusicInfoOnline
  quality?: LX.Quality
  isRefresh: boolean
}): Promise<SamePlatformSwitchResult | null> => {
  const enabledIds = getEnabledBuiltinIds()
  if (!enabledIds.length) return null
  const originalApiId = settingState.setting['common.apiSource']
  const preferredSlug = await getPreferredSourceSlug(musicInfo.id)
  const candidateSlugs = preferredSlug && enabledIds.includes(preferredSlug)
    ? [preferredSlug, ...enabledIds.filter(id => id !== preferredSlug)]
    : enabledIds
  let tried = 0
  for (const slug of candidateSlugs) {
    if (tried >= MAX_TRY_SOURCES) break
    const imported = await ensureBuiltinSourceImported(slug)
    if (!imported) continue
    if (imported.apiId === settingState.setting['common.apiSource']) continue
    tried++
    const activation = await activateBuiltinSource(slug)
    if (!activation.ok) {
      await stopBuiltinSource(slug, activation.reason ?? { code: 'init_failed', at: Date.now() })
      continue
    }
    if (!global.lx.qualityList[musicInfo.source]) {
      await stopBuiltinSource(slug, { code: 'platform_unsupported', detail: musicInfo.source, at: Date.now() })
      continue
    }
    const targetQuality = resolveQuality(musicInfo, quality)
    if (!musicInfo.meta._qualitys[targetQuality]) continue
    try {
      const result = await musicSdk[musicInfo.source].getMusicUrl(toOldMusicInfo(musicInfo), targetQuality).promise as { url?: string, type?: LX.Quality }
      if (!result?.url) throw new Error('empty url')
      const finalQuality = result.type ?? targetQuality
      // 保存成功 URL，便于下次直接命中缓存
      void saveMusicUrl(musicInfo, finalQuality, result.url)
      void savePreferredSource(musicInfo.id, slug)
      void recordSourceResult(slug, true)
      const sourceName = builtinManifest.sources.find(source => source.id === slug)?.name ?? slug
      return {
        url: result.url,
        quality: finalQuality,
        musicInfo,
        isFromCache: false,
        apiId: imported.apiId,
        sourceName,
      }
    } catch (err) {
      await stopBuiltinSource(slug, getFailureReasonFromError(err))
    }
  }
  if (originalApiId && originalApiId.startsWith('user_api') && originalApiId !== settingState.setting['common.apiSource']) {
    const originalSlug = await getBuiltinSlugByApiId(originalApiId)
    if (!originalSlug || getEnabledBuiltinIds().includes(originalSlug)) {
      // 尝试失败后恢复原音源，并等待其就绪，避免影响后续跨平台换源
      await activateRestoreApi(originalApiId)
    } else {
      // 原音源已因获取失败被停用，切到下一个已启用内置音源
      const nextSlug = getEnabledBuiltinIds()[0]
      if (nextSlug) await activateBuiltinSource(nextSlug)
    }
  }
  return null
}

const createInitFailReason = (errorMessage?: string): SourceFailReason => {
  const detail = errorMessage?.trim() ?? ''
  return {
    code: 'init_failed',
    detail: detail ? truncateDetail(detail) : undefined,
    at: Date.now(),
  }
}

/**
 * 当前音源初始化失败时，自动停用该音源并切换到下一个启用的内置音源
 */
export const recoverFromSourceInitFailure = async(apiId: string, errorMessage?: string): Promise<boolean> => {
  if (switchDepth > 0 || playRequestPending > 0) return false
  if (!settingState.setting['car.autoSourceSwitch']) return false
  switchDepth++
  try {
    const run = switchQueue.then(async() => {
      if (settingState.setting['common.apiSource'] !== apiId) return false
      const failedSlug = await getBuiltinSlugByApiId(apiId)
      const reason = createInitFailReason(errorMessage)
      if (failedSlug) {
        if (getEnabledBuiltinIds().includes(failedSlug)) await stopBuiltinSource(failedSlug, reason)
        else await recordSourceResult(failedSlug, false, reason)
      } else {
        writeLog.info(`[carSources] 音源初始化失败，尝试自动切换：${apiId}${errorMessage ? ` - ${errorMessage}` : ''}`)
      }
      const candidates = getEnabledBuiltinIds()
      let tried = 0
      for (const slug of candidates) {
        if (tried >= MAX_TRY_SOURCES) break
        tried++
        const activation = await activateBuiltinSource(slug)
        if (activation.ok) {
          const name = builtinManifest.sources.find(source => source.id === slug)?.name ?? slug
          writeLog.info(`[carSources] 音源初始化失败已自动切换至：${name}(${slug})`)
          toast(global.i18n.t('car_switch_source_success', { name }), 'short')
          return true
        }
        await stopBuiltinSource(slug, activation.reason ?? { code: 'init_failed', at: Date.now() })
      }
      return false
    })
    switchQueue = run.catch(() => false)
    return await run
  } finally {
    // eslint-disable-next-line require-atomic-updates
    switchDepth--
  }
}

/**
 * 当前正在使用的内置音源获取歌曲失败时，记录原因并停用该音源
 */
export const recordActiveBuiltinSourceFailure = async(apiId: string, err: unknown) => {
  try {
    const slug = await getBuiltinSlugByApiId(apiId)
    if (!slug) return
    if (!getEnabledBuiltinIds().includes(slug)) return
    await stopBuiltinSource(slug, getFailureReasonFromError(err))
  } catch {}
}

const activateRestoreApi = async(apiId: string) => {
  try {
    await waitApiReady()
    if (settingState.setting['common.apiSource'] === apiId) return
    setApiSource(apiId)
    await Promise.race([global.lx.apiInitPromise[0], sleep(API_INIT_TIMEOUT).then(() => false)])
  } catch {}
}

/**
 * L1 同平台多源切换：在当前平台下按优先级尝试其它已启用的内置音源
 */
export const trySamePlatformSourceSwitch = async({ musicInfo, quality, isRefresh = true, force = false }: {
  musicInfo: LX.Music.MusicInfoOnline
  quality?: LX.Quality
  isRefresh?: boolean
  force?: boolean
}): Promise<SamePlatformSwitchResult | null> => {
  if (!force && !settingState.setting['car.autoSourceSwitch']) return null
  const run = switchQueue.then(async() => runSamePlatformSwitch({ musicInfo, quality, isRefresh }))
  switchQueue = run.catch(() => null)
  return run
}

/**
 * 记录跨平台换源成功的映射（meta.toggleMusicInfo + 本地缓存）
 */
export const rememberToggledMusicInfo = async(original: LX.Music.MusicInfo | LX.Download.ListItem, target: LX.Music.MusicInfoOnline) => {
  if ('progress' in original) return
  if (original.source == 'local') return
  if (original.id == target.id && original.source == target.source) return
  original.meta.toggleMusicInfo = target
  try {
    await saveData(`${storageDataPrefix.carSourceToggle}${original.id}`, {
      info: target,
      savedAt: Date.now(),
    })
  } catch {}
}

/**
 * 读取跨平台换源成功的缓存映射（带过期时间）
 */
export const getRememberedToggledMusicInfo = async(musicId: string): Promise<LX.Music.MusicInfoOnline | null> => {
  try {
    const data = await getData<{ info?: LX.Music.MusicInfoOnline, savedAt?: number }>(`${storageDataPrefix.carSourceToggle}${musicId}`)
    if (data?.info == null) return null
    if (data.savedAt != null && Date.now() - data.savedAt > TOGGLE_CACHE_TTL) return null
    return data.info
  } catch {
    return null
  }
}


