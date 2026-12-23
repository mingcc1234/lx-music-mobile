import { compareVer } from '@/utils'
import { isCarEnvironment } from '@/core/car'

export const migrateOldSetting = (setting: any): Partial<LX.AppSetting> => {
  setting = { ...setting }

  // 迁移 v1 之前的配置
  if (compareVer(setting.version as string, '2.0') < 0) {
    setting['player.startupAutoPlay'] = setting.startupAutoPlay
    setting['player.togglePlayMethod'] = setting.player?.togglePlayMethod
    setting['player.isSavePlayTime'] = setting.player?.isSavePlayTime
    setting['player.cacheSize'] = setting.player?.cacheSize
    setting['player.timeoutExit'] = setting.player?.timeoutExit
    setting['player.timeoutExitPlayed'] = setting.player?.timeoutExitPlayed
    setting['player.isHandleAudioFocus'] = setting.player?.isHandleAudioFocus
    setting['player.isShowLyricTranslation'] = setting.player?.isShowLyricTranslation
    setting['player.isShowLyricRoma'] = setting.player?.isShowLyricRoma
    setting['player.isShowNotificationImage'] = setting.player?.isShowNotificationImage
    setting['player.isS2t'] = setting.player?.isS2t
    setting['playDetail.portrait.style.lrcFontSize'] = setting.player?.portrait?.style?.lrcFontSize
    setting['playDetail.landscape.style.lrcFontSize'] = setting.player?.landscape?.style?.lrcFontSize
    setting['desktopLyric.enable'] = setting.desktopLyric?.enable
    setting['desktopLyric.isLock'] = setting.desktopLyric?.isLock
    setting['desktopLyric.width'] = setting.desktopLyric?.width
    setting['desktopLyric.maxLineNum'] = setting.desktopLyric?.maxLineNum
    setting['desktopLyric.isSingleLine'] = setting.desktopLyric?.isSingleLine
    setting['desktopLyric.showToggleAnima'] = setting.desktopLyric?.showToggleAnima
    setting['desktopLyric.position.x'] = setting.desktopLyric?.position?.x
    setting['desktopLyric.position.y'] = setting.desktopLyric?.position?.y
    setting['desktopLyric.textPosition.x'] = setting.desktopLyric?.textPosition?.x
    setting['desktopLyric.textPosition.y'] = setting.desktopLyric?.textPosition?.y
    setting['desktopLyric.style.fontSize'] = setting.desktopLyric?.style?.fontSize
    setting['desktopLyric.style.opacity'] = setting.desktopLyric?.style?.opacity
    setting['list.isClickPlayList'] = setting.list?.isClickPlayList
    setting['list.isShowSource'] = setting.list?.isShowSource
    setting['list.isSaveScrollLocation'] = setting.list?.isSaveScrollLocation
    setting['list.addMusicLocationType'] = setting.list?.addMusicLocationType
    setting['common.themeId'] = setting.themeId
    setting['common.isAutoTheme'] = setting.isAutoTheme
    setting['common.langId'] = setting.langId
    setting['common.apiSource'] = setting.apiSource
    setting['common.sourceNameType'] = setting.sourceNameType
    setting['common.shareType'] = setting.shareType
    setting['common.isAgreePact'] = setting.isAgreePact
    setting['sync.enable'] = setting.sync?.enable
    setting['theme.id'] = setting.themeId
  }


  return setting
}

export const migrateSetting = (setting: any): Partial<LX.AppSetting> => {
  setting = { ...setting }

  if (setting.version == '2.0') setting.version = '2.1'
  if (setting.version == '2.1') {
    if (setting['player.isEnableAudioOffload']) setting['player.isEnableAudioOffload'] = false
  }
  if (setting.version == '2.2') {
    setting.version = '2.3'
    // 车机环境升级后默认开启开机自启（重启后自动打开应用、播放页并播放）
    if ((isCarEnvironment() || setting['car.mode'] == 'on') && setting['car.autoStart'] === false) {
      setting['car.autoStart'] = true
    }
  }
  if (setting.version == '2.3') {
    setting.version = '2.4'
    // 原车机设置中可全局使用的项迁移到播放设置
    if (typeof setting['car.volumeFade'] == 'boolean') setting['player.volumeFade'] = setting['car.volumeFade']
    if (typeof setting['car.voiceAnnounce'] == 'boolean') setting['player.voiceAnnounce'] = setting['car.voiceAnnounce']
    if (typeof setting['car.offlineMode'] == 'boolean') setting['player.offlineMode'] = setting['car.offlineMode']
    if (typeof setting['car.autoSourceSwitch'] == 'boolean') setting['player.autoSourceSwitch'] = setting['car.autoSourceSwitch']
    // 车机模式原来默认记住播放进度，合并到全局「记住播放进度」
    if ((isCarEnvironment() || setting['car.mode'] == 'on') && setting['car.resumePlayTime'] !== false) {
      setting['player.isSavePlayTime'] = true
    }
  }
  if (setting.version == '2.4') {
    setting.version = '2.5'
  }
  if (setting.version == '2.5') {
    setting.version = '2.6'
  }
  if (setting.version == '2.6') {
    setting.version = '2.7'
  }
  if (setting.version == '2.7') {
    setting.version = '2.8'
  }
  if (setting.version == '2.8') {
    setting.version = '2.9'
    // 合并电视大屏模式与车机模式为统一的「大屏模式」
    const carMode = setting['car.mode'] as string | undefined
    const tvMode = (setting as Record<string, unknown>)['tv.mode'] as string | undefined
    if (carMode == 'on' || tvMode == 'on') setting['car.mode'] = 'on'
    else if (carMode == 'off' && (tvMode == 'off' || tvMode == null)) setting['car.mode'] = 'off'
    else if (carMode == null && tvMode == 'off') setting['car.mode'] = 'off'
    else setting['car.mode'] = 'auto'
    delete (setting as Record<string, unknown>)['tv.mode']
  }
  if (setting.version == '2.9') {
    setting.version = '2.10'
  }
  return setting
}
