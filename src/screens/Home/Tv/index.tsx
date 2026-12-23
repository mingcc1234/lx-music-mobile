import { memo, useEffect, useState } from 'react'
import { AppState, BackHandler, StyleSheet, View } from 'react-native'
import BackgroundTimer from 'react-native-background-timer'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import QrCode from '@/components/common/QrCode'
import { ProgressPlain } from '@/components/player/Progress'
import OperationStatus from '@/components/player/OperationStatus'
import TvButton from '@/components/tv/TvButton'
import { TvFocusScope } from '@/components/tv/TvFocusScope'
import { useIsPlay, usePlayerMusicInfo, useProgress, useTempPlayList } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import { useI18n } from '@/lang'
import { useWindowSize } from '@/utils/hooks'
import { playNext, playPrev, togglePlay } from '@/core/player/player'
import { updateSetting } from '@/core/common'
import { refreshKtvServerUrl, useKtvServerUrl } from '@/core/ktv'
import { navigations } from '@/navigation'
import commonState from '@/store/common/state'
import { screenkeepAwake, screenUnkeepAwake } from '@/utils/nativeModules/utils'

type TvModeType = LX.AppSetting['car.mode']

const TV_MODE_ORDER: TvModeType[] = ['auto', 'on', 'off']
const TV_MODE_LABEL_KEYS = {
  auto: 'setting_car_mode_auto',
  on: 'setting_car_mode_on',
  off: 'setting_car_mode_off',
} as const

/**
 * 电视大屏首页：大字体展示播放信息与遥控器焦点操作，右侧展示扫码点歌二维码与待播队列
 */
export default memo(({ componentId }: { componentId?: string }) => {
  const musicInfo = usePlayerMusicInfo()
  const isPlay = useIsPlay()
  const { progress, nowPlayTimeStr, maxPlayTimeStr, maxPlayTime } = useProgress()
  const tempPlayList = useTempPlayList()
  const theme = useTheme()
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const { width: winWidth, height: winHeight } = useWindowSize()
  const ktvMode = useSettingValue('tv.ktvMode')
  const qrOrder = useSettingValue('tv.qrOrder')
  const remoteControl = useSettingValue('car.remoteControl')
  const showPhoneQr = qrOrder || remoteControl
  const ktvOneSong = useSettingValue('tv.ktvOneSong')
  const ktvShowTime = useSettingValue('tv.ktvShowTime')
  const tvMode = useSettingValue('car.mode')
  const serverUrl = useKtvServerUrl()
  const qrUrl = serverUrl ? (qrOrder ? serverUrl : (remoteControl ? `${serverUrl}/remote` : '')) : ''
  const qrTitleKey = qrOrder ? 'ktv_scan_title' : 'ktv_remote_title'
  const qrTipKey = qrOrder ? 'ktv_scan_tip' : 'ktv_remote_tip'
  const [showSettings, setShowSettings] = useState(false)
  const [clockText, setClockText] = useState(() => {
    const now = new Date()
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  })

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

  useEffect(() => {
    if (!showSettings) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setShowSettings(false)
      return true
    })
    return () => {
      subscription.remove()
    }
  }, [showSettings])

  const openPlayer = () => {
    const id = componentId ?? commonState.componentIds.home
    if (!id) return
    navigations.pushPlayDetailScreen(id)
  }

  const handleEnterKtv = () => {
    if (!ktvMode) updateSetting({ 'tv.ktvMode': true })
    openPlayer()
  }

  const cycleTvMode = () => {
    const index = TV_MODE_ORDER.indexOf(tvMode)
    const next = TV_MODE_ORDER[(index + 1) % TV_MODE_ORDER.length]
    updateSetting({ 'car.mode': next })
  }

  const uiScale = Math.max(0.8, Math.min(2.2, Math.min(winWidth / 960, winHeight / 540)))
  const padding = Math.round(16 * uiScale)
  const gap = Math.round(14 * uiScale)
  const headerHeight = Math.round(56 * uiScale)
  const coverSize = Math.max(Math.min(winHeight * 0.3, 200 * uiScale), 72)
  const titleSize = 22 * uiScale
  const singerSize = 14 * uiScale
  const sectionTitleSize = 15 * uiScale
  const listTextSize = 13 * uiScale
  const smallTextSize = 12 * uiScale
  const controlHeight = Math.round(62 * uiScale)
  const actionHeight = Math.round(50 * uiScale)
  const qrSize = Math.round(164 * uiScale)

  const hasMusic = !!musicInfo.id
  const queueItems = tempPlayList.map(item => {
    const info = item.musicInfo
    if ('progress' in info) {
      return {
        name: info.metadata.musicInfo.name,
        singer: info.metadata.musicInfo.singer ?? '',
      }
    }
    return {
      name: info.name,
      singer: info.singer ?? '',
    }
  })

  return (
    <TvFocusScope defaultId="tvHomePlay">
      <View style={[styles.container, { paddingTop: statusBarHeight }]}>
        <View style={[styles.header, { paddingHorizontal: padding, height: headerHeight }]}>
          <View style={styles.brand}>
            <Icon name="logo" rawSize={Math.round(24 * uiScale)} color={theme['c-primary']} />
            <Text size={18 * uiScale} color={theme['c-font']} style={{ marginLeft: 8, fontWeight: '600' }}>LX Music · {t('tv_home_title')}</Text>
          </View>
          <View style={styles.headerRight}>
            <Text size={22 * uiScale} color={theme['c-font']} style={styles.clock}>{clockText}</Text>
            <TvButton
              id="tvHomeSettings"
              icon="setting"
              label={t('tv_home_settings')}
              iconSize={Math.round(18 * uiScale)}
              textSize={Math.round(14 * uiScale)}
              onPress={() => { setShowSettings(true) }}
              style={{ height: Math.round(42 * uiScale) }}
              innerStyle={{ paddingHorizontal: 12, paddingVertical: 4 }}
            />
          </View>
        </View>

        <View style={[styles.body, { paddingHorizontal: padding, gap }]}>
          <View style={[styles.mainCard, {
            padding: Math.round(18 * uiScale),
            gap: Math.round(12 * uiScale),
            backgroundColor: theme['c-primary-alpha-900'],
            borderColor: theme['c-border-background'],
          }]}>
            <View style={[styles.nowRow, { gap: Math.round(16 * uiScale) }]}>
              <View style={[styles.coverCard, {
                width: coverSize,
                height: coverSize,
                borderRadius: Math.round(14 * uiScale),
                backgroundColor: theme['c-primary-alpha-800'],
                borderColor: theme['c-border-background'],
              }]}>
                {
                  hasMusic
                    ? <Image url={musicInfo.pic} style={{ width: coverSize, height: coverSize, borderRadius: Math.round(13 * uiScale) }} />
                    : <Icon name="music_time" rawSize={Math.round(coverSize * 0.4)} color={theme['c-primary']} />
                }
              </View>
              <View style={styles.nowInfo}>
                <Text size={smallTextSize} color={theme['c-primary']} style={styles.blockLabel}>{t('tv_home_now_playing')}</Text>
                <Text size={titleSize} color={theme['c-font']} numberOfLines={2} style={{ marginTop: 4 }}>
                  {hasMusic ? musicInfo.name : t('tv_home_no_song')}
                </Text>
                <Text size={singerSize} color={theme['c-font-label']} numberOfLines={1} style={{ marginTop: 6 }}>
                  {hasMusic ? musicInfo.singer : ''}
                </Text>
                <View style={{ height: Math.round(18 * uiScale), marginTop: Math.round(4 * uiScale), justifyContent: 'center' }}>
                  <OperationStatus size={smallTextSize} />
                </View>
                {
                  hasMusic
                    ? (
                        <>
                          <View style={[styles.progressRow, { marginTop: Math.round(12 * uiScale) }]}>
                            {
                              ktvShowTime
                                ? <Text size={smallTextSize} color={theme['c-500']}>{nowPlayTimeStr}</Text>
                                : null
                            }
                            <View style={styles.progress}>
                              <ProgressPlain progress={progress} duration={maxPlayTime} buffered={0} />
                            </View>
                            {
                              ktvShowTime
                                ? <Text size={smallTextSize} color={theme['c-500']}>{maxPlayTimeStr}</Text>
                                : null
                            }
                          </View>
                        </>
                      )
                    : null
                }
              </View>
            </View>

            <View style={[styles.controls, { gap: Math.round(10 * uiScale) }]}>
              <TvButton
                id="tvHomePrev"
                icon="prevMusic"
                label={t('ktv_prev')}
                iconSize={Math.round(22 * uiScale)}
                textSize={Math.round(14 * uiScale)}
                onPress={() => { void playPrev() }}
                style={{ flex: 1, height: controlHeight }}
              />
              <TvButton
                id="tvHomePlay"
                icon={isPlay ? 'pause' : 'play'}
                label={isPlay ? t('pause') : t('play')}
                iconSize={Math.round(26 * uiScale)}
                textSize={Math.round(16 * uiScale)}
                active
                onPress={togglePlay}
                style={{ flex: 1.4, height: controlHeight }}
              />
              <TvButton
                id="tvHomeNext"
                icon="nextMusic"
                label={t('ktv_next')}
                iconSize={Math.round(22 * uiScale)}
                textSize={Math.round(14 * uiScale)}
                onPress={() => { void playNext() }}
                style={{ flex: 1, height: controlHeight }}
              />
            </View>

            <View style={[styles.actions, { gap: Math.round(10 * uiScale) }]}>
              <TvButton
                id="tvHomeOpenPlayer"
                icon="music_time"
                label={t('tv_home_open_player')}
                iconSize={Math.round(18 * uiScale)}
                textSize={Math.round(14 * uiScale)}
                onPress={openPlayer}
                style={{ flex: 1, height: actionHeight }}
              />
              <TvButton
                id="tvHomeOpenKtv"
                icon="comment"
                label={t('tv_home_open_ktv')}
                iconSize={Math.round(18 * uiScale)}
                textSize={Math.round(14 * uiScale)}
                active={ktvMode}
                onPress={handleEnterKtv}
                style={{ flex: 1, height: actionHeight }}
              />
            </View>
          </View>

          <View style={[styles.side, { width: Math.round(winWidth * 0.3), gap: Math.round(10 * uiScale) }]}>
            <View style={[styles.sideCard, {
              padding: Math.round(12 * uiScale),
              backgroundColor: theme['c-primary-alpha-900'],
              borderColor: theme['c-border-background'],
            }]}>
              <Text size={sectionTitleSize} color={theme['c-primary']} style={styles.cardTitle}>{t(qrTitleKey)}</Text>
              {
                showPhoneQr
                  ? qrUrl
                    ? (
                        <>
                          <View style={styles.qrWrap}>
                            <QrCode value={qrUrl} size={qrSize} quietZone={2} />
                          </View>
                          <Text size={smallTextSize} color={theme['c-font-label']} numberOfLines={1} style={styles.qrAddress}>{qrUrl}</Text>
                          <Text size={Math.round(11 * uiScale)} color={theme['c-font-label']} style={styles.qrTip}>{t(qrTipKey)}</Text>
                        </>
                      )
                    : <Text size={smallTextSize} color={theme['c-font-label']} style={styles.qrTip}>{t('ktv_scan_connecting')}</Text>
                  : <Text size={smallTextSize} color={theme['c-font-label']} style={styles.qrTip}>{t('ktv_scan_disabled')}</Text>
              }
            </View>
            <View style={[styles.sideCard, {
              flex: 1,
              padding: Math.round(12 * uiScale),
              backgroundColor: theme['c-primary-alpha-900'],
              borderColor: theme['c-border-background'],
            }]}>
              <Text size={sectionTitleSize} color={theme['c-primary']} style={styles.cardTitle}>
                {t('tv_home_queue_count', { num: queueItems.length })}
              </Text>
              {
                queueItems.length
                  ? (
                      <View style={{ gap: Math.round(5 * uiScale) }}>
                        {
                          queueItems.slice(0, 4).map((item, index) => (
                            <View key={index} style={styles.queueItem}>
                              <Text size={listTextSize} color={theme['c-primary']} style={styles.queueIndex}>{index + 1}</Text>
                              <View style={styles.queueTextWrap}>
                                <Text size={listTextSize} color={theme['c-font']} numberOfLines={1}>{item.name}</Text>
                                {item.singer ? <Text size={Math.round(11 * uiScale)} color={theme['c-font-label']} numberOfLines={1}>{item.singer}</Text> : null}
                              </View>
                            </View>
                          ))
                        }
                        {
                          queueItems.length > 4
                            ? <Text size={Math.round(11 * uiScale)} color={theme['c-font-label']}>{t('ktv_queue_more', { num: queueItems.length - 4 })}</Text>
                            : null
                        }
                      </View>
                    )
                  : <Text size={smallTextSize} color={theme['c-font-label']} style={styles.qrTip}>{t('ktv_queue_empty')}</Text>
              }
            </View>
          </View>
        </View>

        <View style={[styles.footer, { paddingHorizontal: padding, paddingBottom: Math.round(12 * uiScale) }]}>
          <Text size={smallTextSize} color={theme['c-font-label']} numberOfLines={1}>{t('tv_home_remote_hint')}</Text>
        </View>

        {
          showSettings
            ? (
                <View style={styles.modalMask}>
                  <TvFocusScope defaultId="tvSetClose">
                    <View style={[styles.modalPanel, {
                      padding: Math.round(18 * uiScale),
                      gap: Math.round(10 * uiScale),
                      backgroundColor: theme['c-content-background'],
                      borderColor: theme['c-border-background'],
                    }]}>
                      <View style={styles.modalHeader}>
                        <Text size={18 * uiScale} color={theme['c-font']} style={{ fontWeight: '600' }}>{t('tv_settings_title')}</Text>
                        <TvButton
                          id="tvSetClose"
                          icon="close"
                          label={t('tv_settings_close')}
                          iconSize={Math.round(18 * uiScale)}
                          textSize={Math.round(14 * uiScale)}
                          onPress={() => { setShowSettings(false) }}
                          style={{ height: Math.round(42 * uiScale) }}
                          innerStyle={{ paddingHorizontal: 12, paddingVertical: 4 }}
                        />
                      </View>
                      <TvButton
                        id="tvSetMode"
                        icon="slider"
                        label={`${t('tv_settings_mode')}：${t(TV_MODE_LABEL_KEYS[tvMode])}`}
                        iconSize={Math.round(19 * uiScale)}
                        textSize={Math.round(15 * uiScale)}
                        onPress={cycleTvMode}
                        style={{ height: actionHeight }}
                      />
                      <TvButton
                        id="tvSetKtv"
                        icon="comment"
                        label={`${t('tv_settings_ktv')}：${ktvMode ? t('tv_settings_on') : t('tv_settings_off')}`}
                        iconSize={Math.round(19 * uiScale)}
                        textSize={Math.round(15 * uiScale)}
                        active={ktvMode}
                        onPress={() => { updateSetting({ 'tv.ktvMode': !ktvMode }) }}
                        style={{ height: actionHeight }}
                      />
                      <TvButton
                        id="tvSetQr"
                        icon="share"
                        label={`${t('tv_settings_qr')}：${qrOrder ? t('tv_settings_on') : t('tv_settings_off')}`}
                        iconSize={Math.round(19 * uiScale)}
                        textSize={Math.round(15 * uiScale)}
                        active={qrOrder}
                        onPress={() => { updateSetting({ 'tv.qrOrder': !qrOrder }) }}
                        style={{ height: actionHeight }}
                      />
                      <TvButton
                        id="tvSetOneSong"
                        icon="list-order"
                        label={`${t('ktv_one_song')}：${ktvOneSong ? t('tv_settings_on') : t('tv_settings_off')}`}
                        iconSize={Math.round(19 * uiScale)}
                        textSize={Math.round(15 * uiScale)}
                        active={ktvOneSong}
                        onPress={() => { updateSetting({ 'tv.ktvOneSong': !ktvOneSong }) }}
                        style={{ height: actionHeight }}
                      />
                      <TvButton
                        id="tvSetShowTime"
                        icon="music_time"
                        label={`${t('setting_tv_ktv_show_time')}：${ktvShowTime ? t('tv_settings_on') : t('tv_settings_off')}`}
                        iconSize={Math.round(19 * uiScale)}
                        textSize={Math.round(15 * uiScale)}
                        active={ktvShowTime}
                        onPress={() => { updateSetting({ 'tv.ktvShowTime': !ktvShowTime }) }}
                        style={{ height: actionHeight }}
                      />
                    </View>
                  </TvFocusScope>
                </View>
              )
            : null
        }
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
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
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
  mainCard: {
    flex: 1,
    borderRadius: 18,
    borderWidth: 1,
    justifyContent: 'center',
    minWidth: 0,
  },
  nowRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  coverCard: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    overflow: 'hidden',
    flexShrink: 0,
  },
  nowInfo: {
    flex: 1,
    minWidth: 0,
  },
  blockLabel: {
    fontWeight: '600',
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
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
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  side: {
    flexShrink: 0,
  },
  sideCard: {
    borderRadius: 16,
    borderWidth: 1,
  },
  cardTitle: {
    fontWeight: '600',
    marginBottom: 8,
  },
  qrWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 2,
  },
  qrAddress: {
    textAlign: 'center',
    marginTop: 6,
  },
  qrTip: {
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
  },
  queueItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  queueIndex: {
    width: 18,
    textAlign: 'center',
    marginRight: 6,
  },
  queueTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  footer: {
    flexShrink: 0,
    alignItems: 'center',
    paddingTop: 6,
  },
  modalMask: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
    elevation: 20,
  },
  modalPanel: {
    width: '60%',
    maxWidth: 560,
    borderRadius: 18,
    borderWidth: 1,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
})
