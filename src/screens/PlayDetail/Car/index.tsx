import { memo, useEffect, useState } from 'react'
import { ActivityIndicator, AppState, StyleSheet, TouchableOpacity, View } from 'react-native'
import BackgroundTimer from 'react-native-background-timer'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { Icon, IconMaterialCommunityIcons } from '@/components/common/Icon'
import Progress, { ProgressPlain } from '@/components/player/Progress'
import OperationStatus from '@/components/player/OperationStatus'
import QrCode from '@/components/common/QrCode'
import Lyric from './Lyric'
import { useIsPlay, useIsPlayLoading, usePlayerMusicInfo, useProgress } from '@/store/player/hook'
import { useBufferProgress } from '@/plugins/player'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useWindowSize } from '@/utils/hooks'
import { playNext, playPrev, togglePlay } from '@/core/player/player'
import { screenkeepAwake, screenUnkeepAwake } from '@/utils/nativeModules/utils'
import { pop } from '@/navigation'
import { setComponentId, updateSetting } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import { useStatusbarHeight } from '@/store/common/hook'
import { formatMusicName, toast } from '@/utils/tools'
import PlayModeSelectBtn from '@/components/player/PlayModeSelectBtn'
import { switchCurrentMusicSource } from '@/core/carSourceSwitch'
import { isAccompanimentName, switchInstrumentalVersion } from '@/core/instrumentalSwitch'
import { refreshKtvServerUrl, useKtvServerUrl } from '@/core/ktv'
import { useI18n } from '@/lang'
import { usePhoneMusicPlayback } from '@/store/phoneMusic/hook'
import { sendPhoneMusicCommand } from '@/core/phoneMusic'
import { openBluetoothMusicApp, openPhoneMusicAccessSettings } from '@/utils/nativeModules/car'

const ControlBtn = ({ icon, size, onPress, primary = false, loading = false }: {
  icon: string
  size: number
  onPress: () => void
  primary?: boolean
  loading?: boolean
}) => {
  const theme = useTheme()
  return (
    <TouchableOpacity
      activeOpacity={0.5}
      onPress={onPress}
      style={[styles.controlBtn, {
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: primary ? theme['c-primary-alpha-800'] : theme['c-primary-alpha-900'],
        elevation: primary ? 4 : 0,
        shadowColor: '#000',
        shadowOpacity: primary ? 0.22 : 0,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
      }]}
    >
      {
        loading
          ? <ActivityIndicator size="small" color={theme['c-button-font']} />
          : <Icon name={icon} rawSize={Math.round(size * (primary ? 0.46 : 0.4))} color={theme['c-button-font']} />
      }
    </TouchableOpacity>
  )
}

/**
 * 车机模式播放详情页：左侧大封面 + 歌曲信息 + 大触控播放控制，右侧大字歌词
 */
export default memo(({ componentId }: { componentId: string }) => {
  const musicInfo = usePlayerMusicInfo()
  const isPlay = useIsPlay()
  const isPlayLoading = useIsPlayLoading()
  const { progress, nowPlayTimeStr, maxPlayTimeStr, maxPlayTime } = useProgress()
  const buffered = useBufferProgress()
  const theme = useTheme()
  const keepScreenOn = useSettingValue('car.keepScreenOn')
  const drivingMode = useSettingValue('car.drivingMode')
  const showTime = useSettingValue('tv.ktvShowTime')
  const qrOrder = useSettingValue('tv.qrOrder')
  const remoteControl = useSettingValue('car.remoteControl')
  const bluetoothMusicApp = useSettingValue('car.bluetoothMusicApp')
  const bluetoothMusicActivity = useSettingValue('car.bluetoothMusicActivity')
  const serverUrl = useKtvServerUrl()
  const showPhoneQr = qrOrder || remoteControl
  // 非K歌模式的播放详情页二维码统一为手机遥控，扫码点歌仅在K歌模式显示
  const qrUrl = serverUrl ? `${serverUrl}/remote` : ''
  const qrTitleKey = 'ktv_remote_title'
  const qrTipKey = 'ktv_remote_tip'
  const allowProgressBarSeek = useSettingValue('common.allowProgressBarSeek')
  const downloadFileName = useSettingValue('download.fileName')
  const { width: winWidth, height: winHeight } = useWindowSize()
  const statusBarHeight = useStatusbarHeight()
  const t = useI18n()
  const [switchingSource, setSwitchingSource] = useState(false)
  const [switchingInstrumental, setSwitchingInstrumental] = useState(false)
  const [clockText, setClockText] = useState(() => {
    const now = new Date()
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  })
  const phoneMusic = usePhoneMusicPlayback()
  // 本机音乐播放时保持本机界面与控制，手机蓝牙音乐仅在本机暂停时接管显示
  const isPhoneMode = phoneMusic.active && !isPlay
  const instrumentalActive = isAccompanimentName(musicInfo.name)

  useEffect(() => {
    setComponentId(COMPONENT_IDS.playDetail, componentId)
  }, [componentId])

  useEffect(() => {
    if (showPhoneQr) void refreshKtvServerUrl()
  }, [showPhoneQr])

  useEffect(() => {
    let timer: number | null = null
    const tick = () => {
      const now = new Date()
      setClockText(`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`)
      // 对齐到下一分钟更新，避免每秒重渲染
      const delay = (60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 100
      timer = BackgroundTimer.setTimeout(tick, Math.max(delay, 1000))
    }
    tick()
    return () => {
      if (timer != null) BackgroundTimer.clearTimeout(timer)
    }
  }, [])

  useEffect(() => {
    if (!keepScreenOn) {
      screenUnkeepAwake()
      return
    }
    screenkeepAwake()
    const subscription = AppState.addEventListener('change', (state) => {
      if (state == 'active') screenkeepAwake()
      else screenUnkeepAwake()
    })
    return () => {
      subscription.remove()
      screenUnkeepAwake()
    }
  }, [keepScreenOn])

  const handleBack = () => {
    void pop(componentId)
  }

  const handleOpenBluetoothMusicApp = () => {
    void openBluetoothMusicApp(bluetoothMusicApp, bluetoothMusicActivity).then((pkg) => {
      if (!pkg) toast(t('car_phone_music_debug_not_found'), 'long')
    })
  }

  const handleSwitchSource = () => {
    if (switchingSource) return
    setSwitchingSource(true)
    void switchCurrentMusicSource().finally(() => {
      setSwitchingSource(false)
    })
  }

  const handleSwitchInstrumental = () => {
    if (switchingInstrumental) return
    setSwitchingInstrumental(true)
    void switchInstrumentalVersion().finally(() => {
      setSwitchingInstrumental(false)
    })
  }

  const handleTogglePlay = () => {
    if (isPhoneMode) {
      void sendPhoneMusicCommand('toggle')
      return
    }
    togglePlay()
  }

  const handlePlayPrev = () => {
    if (isPhoneMode) {
      void sendPhoneMusicCommand('prev')
      return
    }
    void playPrev()
  }

  const handlePlayNext = () => {
    if (isPhoneMode) {
      void sendPhoneMusicCommand('next')
      return
    }
    void playNext()
  }

  const availHeight = Math.max(winHeight - statusBarHeight, 0)
  const compact = availHeight < 430
  const leftPaddingH = compact ? 10 : 16
  const leftPaddingBottom = compact ? 6 : 12
  const leftWidth = Math.max(Math.min(winWidth * 0.4, winHeight * 0.72), Math.min(220, winWidth * 0.46))
  const controlSize = Math.max(Math.min(availHeight * 0.13, compact ? 56 : 92), 42)
  const headerBtnSize = compact ? 40 : 56
  const headerPadV = compact ? 2 : 4
  const titleSize = compact ? 16 : 20
  const singerSize = compact ? 12 : 15
  const timeSize = compact ? 11 : 13
  const progressHeight = compact ? 24 : 30
  const switchBtnHeight = compact ? 32 : 40
  const coverPadding = compact ? 2 : 8
  const infoMarginTop = compact ? 4 : 8
  const progressMarginTop = compact ? 4 : 8
  const controlsMarginTop = compact ? 4 : 10
  const controlsGap = compact ? 8 : 14
  const switchMarginTop = compact ? 6 : 12
  const infoHeight = Math.ceil(titleSize * 1.5) + Math.ceil(singerSize * 1.5) + (compact ? 2 : 4)
  const progressRowHeight = Math.max(progressHeight, Math.ceil(timeSize * 1.5))
  const statusHeight = compact ? 16 : 20
  const statusMarginTop = compact ? 2 : 4
  const reservedHeight =
    (headerBtnSize + headerPadV * 2) +
    coverPadding * 2 +
    infoHeight + infoMarginTop +
    statusHeight + statusMarginTop +
    progressRowHeight + progressMarginTop +
    controlSize + controlsMarginTop +
    switchBtnHeight + switchMarginTop +
    leftPaddingBottom + 4
  const coverSize = Math.max(Math.min(leftWidth * 0.72, availHeight * 0.48, availHeight - reservedHeight), 56)

  const title = isPhoneMode
    ? (phoneMusic.title || t('car_phone_music_unknown_title'))
    : (musicInfo.id
        ? musicInfo.singer
          ? formatMusicName(downloadFileName, musicInfo.name, musicInfo.singer)
          : musicInfo.name
        : '')
  const singer = isPhoneMode ? (phoneMusic.artist || t('car_phone_music')) : musicInfo.singer
  const isPlaying = isPhoneMode ? phoneMusic.playing : isPlay
  const nowStr = isPhoneMode ? phoneMusic.nowPlayTimeStr : nowPlayTimeStr
  const maxStr = isPhoneMode ? phoneMusic.maxPlayTimeStr : maxPlayTimeStr

  return (
    <View style={{ ...styles.container, paddingTop: statusBarHeight }}>
      <View style={{ ...styles.left, width: leftWidth, paddingHorizontal: leftPaddingH, paddingBottom: leftPaddingBottom }}>
        <View style={{ ...styles.header, paddingVertical: headerPadV }}>
          <TouchableOpacity
            style={{
              ...styles.backBtn,
              width: headerBtnSize,
              height: headerBtnSize,
              borderRadius: headerBtnSize / 2,
              backgroundColor: theme['c-primary-alpha-900'],
              borderColor: theme['c-border-background'],
            }}
            activeOpacity={0.6}
            onPress={handleBack}
          >
            <Icon name="chevron-left" rawSize={compact ? 24 : 28} color={theme['c-font']} />
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.6}
            onPress={handleOpenBluetoothMusicApp}
            style={[styles.btAppBtn, {
              height: switchBtnHeight,
              paddingHorizontal: compact ? 10 : 14,
              borderColor: theme['c-primary-alpha-800'],
              backgroundColor: theme['c-primary-alpha-900'],
            }]}
          >
            <IconMaterialCommunityIcons name="bluetooth-audio" size={compact ? 16 : 18} color={theme['c-primary-font']} />
            <Text size={compact ? 13 : 15} color={theme['c-primary-font']} style={styles.switchBtnText}>
              {t('car_open_bluetooth_music_app')}
            </Text>
          </TouchableOpacity>
        </View>
        {
          drivingMode
            ? null
            : (
              <View style={{ ...styles.picWrap, paddingVertical: coverPadding }}>
                <View style={[styles.coverCard, {
                  width: coverSize,
                  height: coverSize,
                  borderRadius: compact ? 12 : 16,
                  backgroundColor: theme['c-primary-alpha-900'],
                  borderColor: theme['c-border-background'],
                }]}>
                  {
                    isPhoneMode
                      ? <Icon name="music_time" rawSize={Math.round(coverSize * 0.36)} color={theme['c-primary']} />
                      : <Image url={musicInfo.pic} style={{ width: coverSize, height: coverSize, borderRadius: compact ? 11 : 15 }} />
                  }
                </View>
              </View>
              )
        }
        <View style={{ ...styles.info, marginTop: infoMarginTop }}>
          <Text numberOfLines={1} size={titleSize} color={theme['c-font']} style={styles.title}>{title || '-'}</Text>
          <Text numberOfLines={1} size={singerSize} color={theme['c-font-label']} style={{ marginTop: compact ? 2 : 4 }}>{singer}</Text>
        </View>
        {
          isPhoneMode
            ? null
            : (
                <View style={{ width: '100%', height: statusHeight, marginTop: statusMarginTop, alignItems: 'center', justifyContent: 'center' }}>
                  <OperationStatus size={compact ? 11 : 13} />
                </View>
              )
        }
        <View style={{ ...styles.progressRow, marginTop: progressMarginTop }}>
          {
            showTime
              ? <Text size={timeSize} color={theme['c-500']} style={styles.timeText}>{nowStr}</Text>
              : null
          }
          <View style={{ ...styles.progress, height: progressHeight }}>
            {
              isPhoneMode
                ? <ProgressPlain progress={phoneMusic.progress} duration={phoneMusic.duration} buffered={0} />
                : allowProgressBarSeek
                  ? <Progress progress={progress} duration={maxPlayTime} buffered={buffered} />
                  : <ProgressPlain progress={progress} duration={maxPlayTime} buffered={buffered} />
            }
          </View>
          {
            showTime
              ? <Text size={timeSize} color={theme['c-500']} style={styles.timeText}>{maxStr}</Text>
              : null
          }
        </View>
        <View style={{ ...styles.controls, gap: controlsGap, marginTop: controlsMarginTop }}>
          {
            isPhoneMode
              ? (
                  <View style={{ width: controlSize * 0.72, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name="music_time" rawSize={Math.round(controlSize * 0.36)} color={theme['c-primary']} />
                  </View>
                )
              : <PlayModeSelectBtn size={controlSize * 0.72} iconSize={Math.round(controlSize * 0.36)} />
          }
          <ControlBtn icon="prevMusic" size={controlSize * 0.86} onPress={handlePlayPrev} />
          <ControlBtn icon={isPlaying ? 'pause' : 'play'} size={controlSize} primary loading={isPlayLoading} onPress={handleTogglePlay} />
          <ControlBtn icon="nextMusic" size={controlSize * 0.86} onPress={handlePlayNext} />
        </View>
        {
          isPhoneMode
            ? null
            : (
                <View style={[styles.actionRow, { marginTop: switchMarginTop, gap: compact ? 8 : 12 }]}>
                  <TouchableOpacity
                    activeOpacity={0.6}
                    disabled={switchingSource}
                    onPress={handleSwitchSource}
                    style={[styles.switchBtn, {
                      flex: 1,
                      height: switchBtnHeight,
                      paddingHorizontal: compact ? 8 : 12,
                      borderColor: theme['c-primary-alpha-800'],
                      backgroundColor: theme['c-primary-alpha-900'],
                      opacity: switchingSource ? 0.5 : 1,
                    }]}
                  >
                    <Icon name="share" rawSize={compact ? 16 : 18} color={theme['c-primary-font']} />
                    <Text size={compact ? 13 : 15} color={theme['c-primary-font']} style={styles.switchBtnText}>{t('car_switch_source')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.6}
                    disabled={switchingInstrumental}
                    onPress={handleSwitchInstrumental}
                    style={[styles.switchBtn, {
                      flex: 1,
                      height: switchBtnHeight,
                      paddingHorizontal: compact ? 8 : 12,
                      borderColor: instrumentalActive ? theme['c-primary-alpha-400'] : theme['c-primary-alpha-800'],
                      backgroundColor: instrumentalActive ? theme['c-primary-alpha-800'] : theme['c-primary-alpha-900'],
                      opacity: switchingInstrumental ? 0.5 : 1,
                    }]}
                  >
                    <IconMaterialCommunityIcons name={instrumentalActive ? 'account-voice' : 'music-note'} size={compact ? 16 : 18} color={theme['c-primary-font']} />
                    <Text size={compact ? 13 : 15} color={theme['c-primary-font']} style={styles.switchBtnText}>
                      {t(instrumentalActive ? 'car_switch_instrumental_original' : 'car_switch_instrumental')}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.6}
                    onPress={() => {
                      updateSetting({ 'tv.ktvMode': true })
                      toast(t('ktv_mode_on_tip'), 'short')
                    }}
                    style={[styles.switchBtn, {
                      flex: 1,
                      height: switchBtnHeight,
                      paddingHorizontal: compact ? 8 : 12,
                      borderColor: theme['c-primary-alpha-800'],
                      backgroundColor: theme['c-primary-alpha-900'],
                    }]}
                  >
                    <IconMaterialCommunityIcons name="microphone" size={compact ? 16 : 18} color={theme['c-primary-font']} />
                    <Text size={compact ? 13 : 15} color={theme['c-primary-font']} style={styles.switchBtnText}>{t('ktv_enter')}</Text>
                  </TouchableOpacity>
                </View>
              )
        }
      </View>
      <View style={{ ...styles.divider, backgroundColor: theme['c-border-background'], marginVertical: compact ? 14 : 26 }} />
      <View style={{ ...styles.right, paddingLeft: compact ? 12 : 20, paddingRight: compact ? 16 : 24 }}>
        {
          showPhoneQr || showTime
            ? (
                <View style={[styles.rightTop, { marginBottom: compact ? 6 : 10 }]}>
                  {
                    showPhoneQr && qrUrl
                      ? (
                          <View style={[styles.qrCard, {
                            padding: compact ? 6 : 8,
                            gap: compact ? 6 : 8,
                            backgroundColor: theme['c-primary-alpha-900'],
                            borderColor: theme['c-border-background'],
                          }]}>
                            <QrCode value={qrUrl} size={compact ? 64 : 86} quietZone={2} />
                            <View style={styles.qrTextWrap}>
                              <Text size={compact ? 11 : 13} color={theme['c-primary']} style={styles.qrTitle}>{t(qrTitleKey)}</Text>
                              <Text size={compact ? 10 : 11} color={theme['c-font-label']} numberOfLines={2} style={styles.qrHint}>
                                {t(qrTipKey)}
                              </Text>
                              <Text size={compact ? 10 : 11} color={theme['c-font-label']} numberOfLines={2} style={styles.qrHint}>
                                {qrUrl.replace(/^https?:\/\//, '')}
                              </Text>
                            </View>
                          </View>
                        )
                      : null
                  }
                  {
                    showTime
                      ? (
                          <View style={styles.clockRow}>
                            <Text size={compact ? 26 : 34} color={theme['c-font']} style={styles.clockText}>{clockText}</Text>
                          </View>
                        )
                      : null
                  }
                </View>
              )
            : null
        }
        <View style={styles.lyricWrap}>
          {
            isPhoneMode
              ? (
                  <>
                    {
                      phoneMusic.listenerEnabled
                        ? null
                        : (
                            <TouchableOpacity
                              activeOpacity={0.6}
                              onPress={() => { void openPhoneMusicAccessSettings() }}
                              style={styles.accessTip}
                            >
                              <Text size={14} color={theme['c-primary']} style={styles.accessTipText}>
                                {t('car_phone_music_access_needed')}
                              </Text>
                            </TouchableOpacity>
                          )
                    }
                    <Lyric
                      lines={phoneMusic.lyricLines}
                      activeLine={phoneMusic.activeLine}
                      emptyText={phoneMusic.lyricLoading ? t('car_phone_music_lyric_loading') : t('play_detail_no_lyric')}
                    />
                  </>
                )
              : <Lyric />
          }
        </View>
      </View>
    </View>
  )
})

const styles = StyleSheet.create({
  container: {
    flex: 1,
    flexDirection: 'row',
  },
  left: {
    flexGrow: 0,
    flexShrink: 0,
    alignItems: 'center',
  },
  header: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  btAppBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
    borderWidth: 1,
  },
  backBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  picWrap: {
    flexShrink: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
  coverCard: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
  },
  info: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  title: {
    textAlign: 'center',
  },
  progressRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
  },
  timeText: {
    minWidth: 36,
    textAlign: 'center',
  },
  progress: {
    flex: 1,
    justifyContent: 'center',
    marginHorizontal: 8,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  controlBtn: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  switchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
    borderWidth: 1,
  },
  switchBtnText: {
    marginLeft: 6,
  },
  divider: {
    width: 1,
    alignSelf: 'stretch',
    opacity: 0.6,
  },
  right: {
    flex: 1,
    paddingLeft: 16,
    paddingRight: 20,
  },
  rightTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    flexShrink: 0,
  },
  qrCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    flexShrink: 1,
    minWidth: 0,
  },
  qrTextWrap: {
    flex: 1,
    minWidth: 0,
    maxWidth: 230,
  },
  qrTitle: {
    fontWeight: '600',
  },
  qrHint: {
    marginTop: 3,
  },
  clockRow: {
    alignItems: 'flex-end',
    paddingTop: 4,
    paddingBottom: 4,
  },
  clockText: {
    letterSpacing: 1.5,
    fontWeight: '300',
    fontVariant: ['tabular-nums'],
  },
  lyricWrap: {
    flex: 1,
  },
  accessTip: {
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  accessTipText: {
    textAlign: 'center',
  },
})
