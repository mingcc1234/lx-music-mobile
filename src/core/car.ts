import { consumePendingBootLaunch, getCarInfo, type CarInfo } from '@/utils/nativeModules/car'
import settingState from '@/store/setting/state'

let carInfo: CarInfo | null = null
let carEnvironmentDetected = false
let carBootLaunch = false

/**
 * 判断是否为车机环境。
 * 优先使用系统的车机模式 / Android Automotive 标记；
 * 部分老车机、国产车机不会声明车机模式，使用「横屏 + 无通话功能 + 常见车机分辨率与宽高比」作为兜底判断，
 * 同时限制高度上限，尽量避免把横屏平板误判为车机（误判时可在设置中关闭自动识别）。
 */
export const isCarEnvironmentInfo = (info: CarInfo | null): boolean => {
  if (!info) return false
  if (info.isCarUiMode || info.isAutomotive) return true
  if (!info.isLandscape || info.hasTelephony) return false
  if (info.widthPx < 1024 || info.heightPx > 800) return false
  return info.widthPx / info.heightPx >= 1.5
}

export const initCar = async() => {
  const [info, bootLaunch] = await Promise.all([getCarInfo(), consumePendingBootLaunch()])
  carInfo = info
  carBootLaunch = bootLaunch
  carEnvironmentDetected = isCarEnvironmentInfo(carInfo)
  return carEnvironmentDetected
}

export const getCarInfoCache = () => carInfo

export const isCarEnvironment = () => carEnvironmentDetected

/**
 * 本次启动是否由车机开机自启广播拉起
 */
export const isCarBootLaunch = () => carBootLaunch

/**
 * 当前是否启用（或自动进入）车机模式
 */
export const isCarModeActive = (): boolean => {
  const mode = settingState.setting['car.mode']
  return mode === 'on' || (mode === 'auto' && carEnvironmentDetected)
}

/**
 * 是否记住播放进度：普通模式读取 `player.isSavePlayTime`，车机模式默认开启（可通过 `car.resumePlayTime` 关闭）
 */
export const isSavePlayTimeEnabled = (): boolean => {
  return settingState.setting['player.isSavePlayTime'] ||
    (isCarModeActive() && settingState.setting['car.resumePlayTime'])
}
