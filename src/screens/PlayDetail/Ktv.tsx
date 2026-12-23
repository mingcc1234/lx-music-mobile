import { memo, useEffect, useState } from 'react'
import { AppState, BackHandler, StyleSheet, View } from 'react-native'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import QrCode from '@/components/common/QrCode'
import { ProgressPlain } from '@/components/player/Progress'
import Lyric from './Car/Lyric'
import TvButton from '@/components/tv/TvButton'
import { TvFocusScope } from '@/components/tv/TvFocusScope'
import { useIsPlay, usePlayerMusicInfo, useProgress, useTempPlayList } from '@/store/player/hook'
import { useBufferProgress } from '@/plugins/player'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { useStatusbarHeight } from '@/store/common/hook'
import { useWindowSize } from '@/utils/hooks'
import { playNext, playPrev, togglePlay } from '@/core/player/player'
import { switchCurrentMusicSource } from '@/core/carSourceSwitch'
import { isAccompanimentName, switchInstrumentalVersion } from '@/core/instrumentalSwitch'
import { updateSetting } from '@/core/common'
import { refreshKtvServerUrl, useKtvServerUrl } from '@/core/ktv'
import { shuffleTempPlayList } from '@/core/player/tempPlayList'
import { screenkeepAwake, screenUnkeepAwake } from '@/utils/nativeModules/utils'
import { toast } from '@/utils/tools'

export default memo(() => {
  const musicInfo = usePlayerMusicInfo()
  const isPlay = useIsPlay()
  const { progress, nowPlayTimeStr, maxPlayTimeStr, maxPlayTime } = useProgress()
  const buffered = useBufferProgress()
  const tempPlayList = useTempPlayList()
  const theme = useTheme()
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const { width: winWidth, height: winHeight } = useWindowSize()
  const qrOrder = useSettingValue('tv.qrOrder')
  const oneSong = useSettingValue('tv.ktvOneSong')
  const showTime = useSettingValue('tv.ktvShowTime')
  const serverUrl = useKtvServerUrl()
  const [switchingSource, setSwitchingSource] = useState(false)
  const [switchingInstrumental, setSwitchingInstrumental] = useState(false)
  const instrumentalActive = isAccompanimentName(musicInfo.name)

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
    if (qrOrder) void refreshKtvServerUrl()
  }, [qrOrder])

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      updateSetting({ 'tv.ktvMode': false })
      return true
    })
    return () => {
      subscription.remove()
    }
  }, [])

  const handleExitKtv = () => {
    updateSetting({ 'tv.ktvMode': false })
    toast(t('ktv_mode_off_tip'), 'short')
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

  const handleShuffleQueue = () => {
    if (tempPlayList.length < 2) {
      toast(t('ktv_shuffle_too_few'), 'short')
      return
    }
    shuffleTempPlayList()
    toast(t('ktv_shuffle_done'), 'short')
  }

  const handleToggleOneSong = () => {
    updateSetting({ 'tv.ktvOneSong': !oneSong })
  }

  const isPortrait = winHeight > winWidth * 1.1
  const uiScale = isPortrait
    ? Math.max(0.85, Math.min(1.4, winWidth / 420))
    : Math.max(0.8, Math.min(2.2, Math.min(winWidth / 960, winHeight / 540)))
  const padding = Math.round(16 * uiScale)
  const gap = Math.round(12 * uiScale)
  const headerHeight = Math.round(56 * uiScale)
  const coverSize = isPortrait
    ? Math.max(winWidth * 0.22, 72)
    : Math.max(Math.min(winWidth * 0.19, winHeight * 0.34), 84)
  const qrSize = isPortrait ? Math.round(116 * uiScale) : Math.round(168 * uiScale)
  const titleSize = 21 * uiScale
  const singerSize = 14 * uiScale
  const timeSize = 13 * uiScale
  const sectionTitleSize = 15 * uiScale
  const listTextSize = 13 * uiScale
  const hintSize = 12 * uiScale
  const controlHeight = Math.round(58 * uiScale)
  const controlMinWidth = Math.round((isPortrait ? 96 : 112) * uiScale)
  const playControlHeight = Math.round(66 * uiScale)

  const title = musicInfo.id ? musicInfo.name : t('ktv_no_song')
  const singer = musicInfo.singer || ''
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
  const maxQueueCount = isPortrait ? 2 : 5
  const moreCount = Math.max(queueItems.length - maxQueueCount, 0)

  const controls = (
    <View style={[styles.controls, { paddingHorizontal: padding, paddingBottom: padding, gap }]}>
      <TvButton
        id="ktvPrev"
        icon="prevMusic"
        label={t('ktv_prev')}
        iconSize={Math.round(22 * uiScale)}
        textSize={Math.round(15 * uiScale)}
        onPress={() => { void playPrev() }}
        style={{ flex: 1, minWidth: controlMinWidth, height: controlHeight }}
      />
      <TvButton
        id="ktvPlay"
        icon={isPlay ? 'pause' : 'play'}
        label={isPlay ? t('pause') : t('play')}
        iconSize={Math.round(26 * uiScale)}
        textSize={Math.round(17 * uiScale)}
        onPress={togglePlay}
        active
        style={{ flex: 1, minWidth: controlMinWidth, height: playControlHeight }}
      />
      <TvButton
        id="ktvNext"
        icon="nextMusic"
        label={t('ktv_next')}
        iconSize={Math.round(22 * uiScale)}
        textSize={Math.round(15 * uiScale)}
        onPress={() => { void playNext() }}
        style={{ flex: 1, minWidth: controlMinWidth, height: controlHeight }}
      />
      <TvButton
        id="ktvShuffle"
        icon="list-random"
        label={t('ktv_shuffle')}
        iconSize={Math.round(20 * uiScale)}
        textSize={Math.round(13 * uiScale)}
        disabled={tempPlayList.length < 2}
        onPress={handleShuffleQueue}
        style={{ flex: 1, minWidth: controlMinWidth, height: controlHeight }}
      />
      <TvButton
        id="ktvOneSong"
        icon="list-order"
        label={t('ktv_one_song')}
        iconSize={Math.round(20 * uiScale)}
        textSize={Math.round(13 * uiScale)}
        active={oneSong}
        onPress={handleToggleOneSong}
        style={{ flex: 1, minWidth: controlMinWidth, height: controlHeight }}
      />
      <TvButton
        id="ktvSource"
        icon="share"
        label={t('car_switch_source')}
        iconSize={Math.round(20 * uiScale)}
        textSize={Math.round(13 * uiScale)}
        disabled={switchingSource}
        onPress={handleSwitchSource}
        style={{ flex: 1, minWidth: controlMinWidth, height: controlHeight }}
      />
      <TvButton
        id="ktvInstrumental"
        icon="music_time"
        label={t(instrumentalActive ? 'car_switch_instrumental_original' : 'car_switch_instrumental')}
        iconSize={Math.round(20 * uiScale)}
        textSize={Math.round(13 * uiScale)}
        disabled={switchingInstrumental}
        active={instrumentalActive}
        onPress={handleSwitchInstrumental}
        style={{ flex: 1, minWidth: controlMinWidth, height: controlHeight }}
      />
    </View>
  )

  return (
    <TvFocusScope defaultId="ktvPlay">
      <View style={[styles.container, { paddingTop: statusBarHeight }]}>
        <View style={[styles.header, { paddingHorizontal: padding, height: headerHeight }]}>
          <View style={styles.headerLeft}>
            <View style={[styles.badge, { backgroundColor: theme['c-primary-alpha-800'] }]}>
              <Icon name="music_time" rawSize={Math.round(18 * uiScale)} color={theme['c-primary']} />
              <Text size={16 * uiScale} color={theme['c-primary']} style={{ marginLeft: 6 }}>KTV</Text>
            </View>
          </View>
          <Text size={hintSize} color={theme['c-font-label']} numberOfLines={1} style={styles.hint}>{t('ktv_remote_hint')}</Text>
          <TvButton
            id="ktvExit"
            icon="chevron-left"
            label={t('ktv_exit')}
            iconSize={Math.round(20 * uiScale)}
            textSize={Math.round(14 * uiScale)}
            onPress={handleExitKtv}
            style={{ height: Math.round(42 * uiScale), paddingHorizontal: 4 }}
            innerStyle={{ paddingHorizontal: 10, paddingVertical: 4 }}
          />
        </View>

        {
          isPortrait
            ? (
                <View style={styles.portraitBody}>
                  <View style={[styles.portraitInfo, { paddingHorizontal: padding, gap }]}>
                    <View style={[styles.coverCard, { width: coverSize * 1.05, height: coverSize * 1.05, borderRadius: 12, backgroundColor: theme['c-primary-alpha-900'], borderColor: theme['c-border-background'] }]}>
                      {
                        hasMusic
                          ? <Image url={musicInfo.pic} style={{ width: coverSize * 1.05, height: coverSize * 1.05, borderRadius: 11 }} />
                          : <Icon name="music_time" rawSize={Math.round(coverSize * 0.4)} color={theme['c-primary']} />
                      }
                    </View>
                    <View style={styles.portraitInfoText}>
                      <Text size={titleSize} color={theme['c-font']} numberOfLines={1}>{title || '-'}</Text>
                      <Text size={singerSize} color={theme['c-font-label']} numberOfLines={1} style={{ marginTop: 4 }}>{singer}</Text>
                      <View style={{ marginTop: Math.round(10 * uiScale) }}>
                        <ProgressPlain progress={progress} duration={maxPlayTime} buffered={buffered} />
                      </View>
                      {
                        showTime
                          ? (
                              <View style={styles.timeRow}>
                                <Text size={timeSize} color={theme['c-500']}>{nowPlayTimeStr}</Text>
                                <Text size={timeSize} color={theme['c-500']}>{maxPlayTimeStr}</Text>
                              </View>
                            )
                          : null
                      }
                    </View>
                  </View>
                  <View style={styles.portraitLyric}>
                    <Lyric mode="single-line" fontScale={1.15 * uiScale} />
                  </View>
                  <View style={[styles.portraitBottom, { paddingHorizontal: padding, gap }]}>
                    {
                      renderQrCard()
                    }
                    <View style={[styles.card, { flex: 1, padding: Math.round(10 * uiScale), backgroundColor: theme['c-primary-alpha-900'], borderColor: theme['c-border-background'] }]}>
                      {renderQueue()}
                    </View>
                  </View>
                </View>
              )
            : (
                <View style={styles.body}>
                  <View style={[styles.left, { paddingHorizontal: padding, width: Math.round(winWidth * 0.26) }]}>
                    <View style={[styles.coverCard, {
                      width: coverSize,
                      height: coverSize,
                      borderRadius: Math.round(14 * uiScale),
                      backgroundColor: theme['c-primary-alpha-900'],
                      borderColor: theme['c-border-background'],
                    }]}>
                      {
                        hasMusic
                          ? <Image url={musicInfo.pic} style={{ width: coverSize, height: coverSize, borderRadius: Math.round(13 * uiScale) }} />
                          : <Icon name="music_time" rawSize={Math.round(coverSize * 0.4)} color={theme['c-primary']} />
                      }
                    </View>
                    <View style={styles.info}>
                      <Text size={titleSize} color={theme['c-font']} numberOfLines={1} style={styles.centerText}>{title || '-'}</Text>
                      <Text size={singerSize} color={theme['c-font-label']} numberOfLines={1} style={[styles.centerText, { marginTop: Math.round(4 * uiScale) }]}>{singer}</Text>
                    </View>
                    <View style={styles.progressRow}>
                      {
                        showTime
                          ? <Text size={timeSize} color={theme['c-500']} style={styles.timeText}>{nowPlayTimeStr}</Text>
                          : null
                      }
                      <View style={styles.progress}>
                        <ProgressPlain progress={progress} duration={maxPlayTime} buffered={buffered} />
                      </View>
                      {
                        showTime
                          ? <Text size={timeSize} color={theme['c-500']} style={styles.timeText}>{maxPlayTimeStr}</Text>
                          : null
                      }
                    </View>
                  </View>
                  <View style={styles.lyricPanel}>
                    <Lyric mode="single-line" fontScale={1.5 * uiScale} />
                  </View>
                  <View style={[styles.right, { paddingHorizontal: padding, width: Math.round(winWidth * 0.27), gap }]}>
                    {renderQrCard()}
                    <View style={[styles.card, {
                      flex: 1,
                      padding: Math.round(12 * uiScale),
                      backgroundColor: theme['c-primary-alpha-900'],
                      borderColor: theme['c-border-background'],
                    }]}>
                      {renderQueue()}
                    </View>
                  </View>
                </View>
              )
        }
        {controls}
      </View>
    </TvFocusScope>
  )

  function renderQrCard() {
    return (
      <View style={[styles.card, {
        padding: Math.round(12 * uiScale),
        backgroundColor: theme['c-primary-alpha-900'],
        borderColor: theme['c-border-background'],
      }]}>
        <Text size={sectionTitleSize} color={theme['c-primary']} style={styles.cardTitle}>{t('ktv_scan_title')}</Text>
        {
          qrOrder
            ? serverUrl
              ? (
                  <>
                    <View style={styles.qrWrap}>
                      <QrCode value={serverUrl} size={qrSize} quietZone={2} />
                    </View>
                    <Text size={Math.round(11 * uiScale)} color={theme['c-font-label']} numberOfLines={1} style={styles.qrAddress}>{serverUrl}</Text>
                    <Text size={Math.round(11 * uiScale)} color={theme['c-font-label']} style={styles.qrTip}>
                      {isPortrait ? t('ktv_scan_tip') : t('ktv_scan_phone_tip', { address: serverUrl.replace(/^https?:\/\//, '') })}
                    </Text>
                  </>
                )
              : (
                  <Text size={Math.round(12 * uiScale)} color={theme['c-font-label']} style={styles.qrTip}>{t('ktv_scan_connecting')}</Text>
                )
            : (
                <Text size={Math.round(12 * uiScale)} color={theme['c-font-label']} style={styles.qrTip}>{t('ktv_scan_disabled')}</Text>
              )
        }
      </View>
    )
  }

  function renderQueue() {
    return (
      <>
        <Text size={sectionTitleSize} color={theme['c-primary']} style={styles.cardTitle}>
          {t('ktv_queue_title')} ({queueItems.length})
        </Text>
        {
          queueItems.length
            ? (
                <View style={{ gap: Math.round(6 * uiScale) }}>
                  {
                    queueItems.slice(0, maxQueueCount).map((item, index) => (
                      <View key={index} style={styles.queueItem}>
                        <Text size={listTextSize} color={theme['c-primary']} style={styles.queueIndex}>{index + 1}</Text>
                        <View style={styles.queueTextWrap}>
                          <Text size={listTextSize} color={theme['c-font']} numberOfLines={1}>{item.name}</Text>
                          {item.singer ? <Text size={Math.round(11 * uiScale)} color={theme['c-font-label']} numberOfLines={1}>{item.singer}</Text> : null}
                        </View>
                      </View>
                    ))
                  }
                  {moreCount > 0 ? <Text size={Math.round(11 * uiScale)} color={theme['c-font-label']} style={{ marginTop: 2 }}>{t('ktv_queue_more', { num: moreCount })}</Text> : null}
                </View>
              )
            : <Text size={Math.round(12 * uiScale)} color={theme['c-font-label']} style={styles.qrTip}>{t('ktv_queue_empty')}</Text>
        }
      </>
    )
  }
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
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  hint: {
    flex: 1,
    textAlign: 'center',
    paddingHorizontal: 12,
  },
  body: {
    flex: 1,
    flexDirection: 'row',
    minHeight: 0,
  },
  left: {
    alignItems: 'center',
    justifyContent: 'center',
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
    marginTop: 12,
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
  lyricPanel: {
    flex: 1,
    minWidth: 0,
  },
  right: {
    justifyContent: 'center',
    flexShrink: 0,
  },
  card: {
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
    marginVertical: 4,
  },
  qrAddress: {
    textAlign: 'center',
    marginTop: 6,
  },
  qrTip: {
    textAlign: 'center',
    lineHeight: 18,
    marginTop: 4,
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
  controls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    flexShrink: 0,
  },
  portraitBody: {
    flex: 1,
    minHeight: 0,
  },
  portraitInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  portraitInfoText: {
    flex: 1,
    minWidth: 0,
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  portraitLyric: {
    flex: 1,
    minHeight: 0,
  },
  portraitBottom: {
    flexDirection: 'row',
    alignItems: 'stretch',
    flexShrink: 0,
    marginBottom: 4,
  },
})
