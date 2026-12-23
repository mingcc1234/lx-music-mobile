import settingState from '@/store/setting/state'
import { isBigScreenModeActive } from '@/core/car'
import { initKtv, syncKtvServer } from '@/core/ktv'

const shouldStartKtvServer = (): boolean => {
  if (settingState.setting['car.remoteControl']) return true
  if (!settingState.setting['tv.qrOrder']) return false
  return isBigScreenModeActive() || !!settingState.setting['tv.ktvMode']
}

/**
 * 电视/K歌相关初始化：点歌请求桥接、扫码点歌服务启停
 */
export default () => {
  initKtv()
  void syncKtvServer(shouldStartKtvServer())

  global.state_event.on('configUpdated', (keys) => {
    if (
      !keys.includes('car.mode') &&
      !keys.includes('car.remoteControl') &&
      !keys.includes('tv.ktvMode') &&
      !keys.includes('tv.qrOrder')
    ) return
    void syncKtvServer(shouldStartKtvServer())
  })
}
