import { useEffect, useState } from 'react'
import { getTvInfo, type TvInfo } from '@/utils/nativeModules/tv'
import { isBigScreenModeActive, setTvEnvironmentDetected } from '@/core/car'
import settingState from '@/store/setting/state'

let tvInfo: TvInfo | null = null
let tvEnvironmentDetected = false

/**
 * 判断是否为电视大屏环境。
 * 优先使用 Android TV 的 UI 模式与系统特性标记；
 * 部分电视盒子既不声明 leanback 也无电视 UI 模式，使用「无触摸屏 + 横屏 + 大分辨率」作为兜底判断。
 */
export const isTvEnvironmentInfo = (info: TvInfo | null): boolean => {
  if (!info) return false
  if (info.isTvUiMode || info.hasTelevision || info.hasLeanback) return true
  if (info.isCarUiMode) return false
  if (info.hasTouch) return false
  return info.isLandscape && info.widthPx >= 1280 && info.heightPx >= 600
}

export const initTv = async() => {
  tvInfo = await getTvInfo()
  tvEnvironmentDetected = isTvEnvironmentInfo(tvInfo)
  setTvEnvironmentDetected(tvEnvironmentDetected)
  return tvEnvironmentDetected
}

export const getTvInfoCache = () => tvInfo

export const isTvEnvironment = () => tvEnvironmentDetected

/**
 * 当前是否启用（或自动进入）大屏模式中的电视大屏界面
 */
export const isTvModeActive = (): boolean => {
  return isBigScreenModeActive() && tvEnvironmentDetected
}

/**
 * 是否开启 K歌模式
 */
export const isKtvModeActive = (): boolean => {
  return !!settingState.setting['tv.ktvMode']
}

export const useTvMode = () => {
  const [tvMode, setTvMode] = useState(isTvModeActive)

  useEffect(() => {
    const handleUpdate = (keys: Array<keyof LX.AppSetting>) => {
      if (!keys.includes('car.mode')) return
      setTvMode(isTvModeActive())
    }
    global.state_event.on('configUpdated', handleUpdate)
    return () => {
      global.state_event.off('configUpdated', handleUpdate)
    }
  }, [])

  return tvMode
}
