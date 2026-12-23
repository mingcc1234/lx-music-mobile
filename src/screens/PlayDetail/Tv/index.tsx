import { memo, useEffect, useState } from 'react'
import { AppState, StyleSheet, View } from 'react-native'
import BackgroundTimer from 'react-native-background-timer'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import Progress, { ProgressPlain } from '@/components/player/Progress'
import OperationStatus from '@/components/player/OperationStatus'
import QrCode from '@/components/common/QrCode'
import Lyric from '../Car/Lyric'
import TvButton from '@/components/tv/TvButton'
import { TvFocusScope } from '@/components/tv/TvFocusScope'
import { useIsPlay, usePlayerMusicInfo, useProgress } from '@/store/player/hook'
import { useBufferProgress } from '@/plugins/player'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { useStatusbarHeight } from '@/store/common/hook'
import { useWindowSize } from '@/utils/hooks'
import { playNext, playPrev, togglePlay } from '@/core/player/player'
import { pop } from '@/navigation'
import { updateSetting } from '@/core/common'
import { switchCurrentMusicSource } from '@/core/carSourceSwitch'
import { isAccompanimentName, switchInstrumentalVersion } from '@/core/instrumentalSwitch'
import { refreshKtvServerUrl, useKtvServerUrl } from '@/core/ktv'
import { screenkeepAwake, screenUnkeepAwake } from '@/utils/nativeModules/utils'
import { toast } from '@/utils/tools'

/**
 * 电视大屏播放详情页：支持遥控器方向键焦点操作，可一键进入K歌模式
 */
export default memo(({ componentId }: { componentId: string }) => {
  const musicInfo = usePlayerMusicInfo()
  const isPlay = useIsPlay()
  const { progress, nowPlayTimeStr, maxPlayTimeStr, maxPlayTime } = useProgress()
  const buffered = useBufferProgress()
  const theme = useTheme()
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const { width: winWidth, height: winHeight } = useWindowSize()
  const allowProgressBarSeek = useSettingValue('common.allowProgressBarSeek')
  const showTime = useSettingValue('tv.ktvShowTime')
  const qrOrder = useSettingValue('tv.qrOrder')
  const remoteControl = useSettingValue('car.remoteControl')
  const serverUrl = useKtvServerUrl()
  const showPhoneQr = qrOrder || remoteControl
  const qrUrl = serverUrl ? (remoteControl ? `${serverUrl}/remote` : serverUrl) : ''
  const qrTitleKey = remoteControl ? 'ktv_remote_title' : 'ktv_scan_title'
  const qrTipKey = remoteControl ? 'ktv_remote_tip' : 'ktv_playing_scan_tip'
  const [switchingSource, setSwitchingSource] = useState(false)
  const [switchingInstrumental, setSwitchingInstrumental] = useState(false)
  const [clockText, setClockText] = useState(() => {
    const now = new Date()
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  })
  const instrumentalActive = isAccompanimentName(musicInfo.name)

  useEffect(() => {
    let timer: number | null = null
    const tick = () => {
      const now = new Date()
      setClockText(`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`)
      const delay = (60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 100
      timer = BackgroundTimer.setTimeout(tick, Math.max(delay, 1000))
    }
    tick()
    return () => {
      if (timer != null) BackgroundTimer.clearTimeout(timer)
    }
  }, [])

  useEffect(() => {
    screenkeepAwake()
    const subscription = AppState.addEventListener('change', (state) => {
      if (state == 'active') screenkeepAwake()
      else screenUnkeepAwake()
    })
    return () => {
      subscription.remove()
      screenUnkeepAwake()
    }
  }, [])

  useEffect(() => {
    if (showPhoneQr) void refreshKtvServerUrl()
  }, [showPhoneQr])

  const handleBack = () => {
    void pop(componentId)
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

  const handleEnterKtv = () => {
    updateSetting({ 'tv.ktvMode': true })
    toast(t('ktv_mode_on_tip'), 'short')
  }

  const uiScale = Math.max(0.8, Math.min(2.2, Math.min(winWidth / 960, winHeight / 540)))
  const padding = Math.round(16 * uiScale)
  const gap = Math.round(12 * uiScale)
  const headerHeight = Math.round(56 * uiScale)
  const leftWidth = Math.round(winWidth * 0.38)
  const coverSize = Math.max(Math.min(leftWidth * 0.62, winHeight * 0.42), 84)
  const titleSize = 21 * uiScale
  const singerSize = 14 * uiScale
  const timeSize = 13 * uiScale
  const controlHeight = Math.round(64 * uiScale)
  const actionHeight = Math.round(48 * uiScale)

  return (
    <TvFocusScope defaultId="tvPlay">
      <View style={[styles.container, { paddingTop: statusBarHeight }]}>
        <View style={[styles.header, { paddingHorizontal: padding, height: headerHeight }]}>
          <TvButton
            id="tvBack"
            icon="chevron-left"
            label={t('back')}
            iconSize={Math.round(20 * uiScale)}
            textSize={Math.round(14 * uiScale)}
            onPress={handleBack}
            style={{ height: Math.round(42 * uiScale) }}
            innerStyle={{ paddingHorizontal: 10, paddingVertical: 4 }}
          />
          <View style={styles.brand}>
            <Icon name="logo" rawSize={Math.round(22 * uiScale)} color={theme['c-primary']} />
            <Text size={16 * uiScale} color={theme['c-font-label']} style={{ marginLeft: 8 }}>LX Music · TV</Text>
          </View>
          {
            showTime
              ? <Text size={22 * uiScale} color={theme['c-font']} style={styles.clock}>{clockText}</Text>
              : null
          }
        </View>
        <View style={styles.body}>
          <View style={[styles.left, { width: leftWidth, paddingHorizontal: padding, paddingBottom: padding }]}>
            <View style={[styles.coverCard, {
              width: coverSize,
              height: coverSize,
              borderRadius: Math.round(14 * uiScale),
              backgroundColor: theme['c-primary-alpha-900'],
              borderColor: theme['c-border-background'],
            }]}>
              {
                musicInfo.id
                  ? <Image url={musicInfo.pic} style={{ width: coverSize, height: coverSize, borderRadius: Math.round(13 * uiScale) }} />
                  : <Icon name="music_time" rawSize={Math.round(coverSize * 0.4)} color={theme['c-primary']} />
              }
            </View>
            <View style={styles.info}>
              <Text size={titleSize} color={theme['c-font']} numberOfLines={1} style={styles.centerText}>{musicInfo.name || '-'}</Text>
              <Text size={singerSize} color={theme['c-font-label']} numberOfLines={1} style={[styles.centerText, { marginTop: Math.round(4 * uiScale) }]}>{musicInfo.singer}</Text>
            </View>
            <View style={{ width: '100%', height: Math.round(18 * uiScale), marginTop: Math.round(4 * uiScale), alignItems: 'center', justifyContent: 'center' }}>
              <OperationStatus size={12 * uiScale} />
            </View>
            <View style={styles.progressRow}>
              {
                showTime
                  ? <Text size={timeSize} color={theme['c-500']} style={styles.timeText}>{nowPlayTimeStr}</Text>
                  : null
              }
              <View style={styles.progress}>
                {
                  allowProgressBarSeek
                    ? <Progress progress={progress} duration={maxPlayTime} buffered={buffered} />
                    : <ProgressPlain progress={progress} duration={maxPlayTime} buffered={buffered} />
                }
              </View>
              {
                showTime
                  ? <Text size={timeSize} color={theme['c-500']} style={styles.timeText}>{maxPlayTimeStr}</Text>
                  : null
              }
            </View>
            <View style={[styles.controls, { gap, marginTop: Math.round(12 * uiScale) }]}>
              <TvButton
                id="tvPrev"
                icon="prevMusic"
                iconSize={Math.round(22 * uiScale)}
                onPress={() => { void playPrev() }}
                style={{ flex: 1, height: controlHeight }}
                innerStyle={{ paddingHorizontal: 6 }}
              />
              <TvButton
                id="tvPlay"
                icon={isPlay ? 'pause' : 'play'}
                label={isPlay ? t('pause') : t('play')}
                iconSize={Math.round(26 * uiScale)}
                textSize={Math.round(16 * uiScale)}
                active
                onPress={togglePlay}
                style={{ flex: 1.4, height: controlHeight }}
              />
              <TvButton
                id="tvNext"
                icon="nextMusic"
                iconSize={Math.round(22 * uiScale)}
                onPress={() => { void playNext() }}
                style={{ flex: 1, height: controlHeight }}
                innerStyle={{ paddingHorizontal: 6 }}
              />
            </View>
            <View style={[styles.actions, { gap: Math.round(8 * uiScale), marginTop: Math.round(10 * uiScale) }]}>
              <TvButton
                id="tvKtv"
                icon="music_time"
                label={t('ktv_enter')}
                iconSize={Math.round(18 * uiScale)}
                textSize={Math.round(13 * uiScale)}
                onPress={handleEnterKtv}
                style={{ flex: 1, height: actionHeight }}
                innerStyle={{ paddingHorizontal: 8 }}
              />
              <TvButton
                id="tvSource"
                icon="share"
                label={t('car_switch_source')}
                iconSize={Math.round(18 * uiScale)}
                textSize={Math.round(13 * uiScale)}
                disabled={switchingSource}
                onPress={handleSwitchSource}
                style={{ flex: 1, height: actionHeight }}
                innerStyle={{ paddingHorizontal: 8 }}
              />
              <TvButton
                id="tvInstrumental"
                icon="music_time"
                label={t(instrumentalActive ? 'car_switch_instrumental_original' : 'car_switch_instrumental')}
                iconSize={Math.round(18 * uiScale)}
                textSize={Math.round(13 * uiScale)}
                disabled={switchingInstrumental}
                active={instrumentalActive}
                onPress={handleSwitchInstrumental}
                style={{ flex: 1, height: actionHeight }}
                innerStyle={{ paddingHorizontal: 8 }}
              />
            </View>
          </View>
          <View style={[styles.divider, { backgroundColor: theme['c-border-background'] }]} />
          <View style={styles.right}>
            {
              showPhoneQr && qrUrl
                ? (
                    <View style={[styles.rightTop, { paddingTop: padding, paddingRight: padding }]}>
                      <View style={[styles.qrCard, {
                        padding: Math.round(8 * uiScale),
                        gap: Math.round(8 * uiScale),
                        backgroundColor: theme['c-primary-alpha-900'],
                        borderColor: theme['c-border-background'],
                      }]}>
                        <QrCode value={qrUrl} size={Math.round(84 * uiScale)} quietZone={2} />
                        <View style={styles.qrTextWrap}>
                          <Text size={Math.round(13 * uiScale)} color={theme['c-primary']} style={styles.qrTitle}>{t(qrTitleKey)}</Text>
                          <Text size={Math.round(11 * uiScale)} color={theme['c-font-label']} numberOfLines={1} style={styles.qrHint}>{t(qrTipKey)}</Text>
                          <Text size={Math.round(10 * uiScale)} color={theme['c-font-label']} numberOfLines={1} style={styles.qrHint}>
                            {qrUrl.replace(/^https?:\/\//, '')}
                          </Text>
                        </View>
                      </View>
                    </View>
                  )
                : null
            }
            <Lyric mode="full" fontScale={1.1 * uiScale} />
          </View>
        </View>
      </View>
    </TvFocusScope>
  )
})

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexShrink: 0,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  clock: {
    letterSpacing: 1.5,
    fontWeight: '300',
    fontVariant: ['tabular-nums'],
  },
  body: {
    flex: 1,
    flexDirection: 'row',
    minHeight: 0,
  },
  left: {
    alignItems: 'center',
    flexShrink: 0,
  },
  coverCard: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    overflow: 'hidden',
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
  },
  info: {
    width: '100%',
    alignItems: 'center',
    marginTop: Math.round(10),
  },
  centerText: {
    textAlign: 'center',
  },
  progressRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
  },
  progress: {
    flex: 1,
    justifyContent: 'center',
    marginHorizontal: 8,
  },
  timeText: {
    minWidth: 36,
    textAlign: 'center',
  },
  controls: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
  },
  actions: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
  },
  divider: {
    width: 1,
    alignSelf: 'stretch',
    opacity: 0.6,
  },
  right: {
    flex: 1,
    minWidth: 0,
  },
  rightTop: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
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
    maxWidth: 190,
  },
  qrTitle: {
    fontWeight: '600',
  },
  qrHint: {
    marginTop: 3,
  },
})
