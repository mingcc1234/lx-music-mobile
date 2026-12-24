import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Animated, AppState, BackHandler, Easing, StyleSheet, View } from 'react-native'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { Icon, IconMaterialCommunityIcons } from '@/components/common/Icon'
import QrCode from '@/components/common/QrCode'
import { ProgressPlain } from '@/components/player/Progress'
import OperationStatus from '@/components/player/OperationStatus'
import Lyric from './Car/Lyric'
import TvButton from '@/components/tv/TvButton'
import { TvFocusScope } from '@/components/tv/TvFocusScope'
import { useIsPlay, useIsPlayLoading, usePlayMusicInfo, usePlayerMusicInfo, useProgress, useTempPlayList } from '@/store/player/hook'
import { useBufferProgress } from '@/plugins/player'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { useStatusbarHeight } from '@/store/common/hook'
import { useWindowSize } from '@/utils/hooks'
import { play, playNext, togglePlay } from '@/core/player/player'
import { clearTempPlayeList, removeTempPlayList, shuffleTempPlayList, topTempPlayList } from '@/core/player/tempPlayList'
import { switchCurrentMusicSource } from '@/core/carSourceSwitch'
import { isAccompanimentName, switchInstrumentalVersion } from '@/core/instrumentalSwitch'
import { updateSetting } from '@/core/common'
import {
  getKtvBoards,
  getKtvBoardSongs,
  orderKtvSongById,
  refreshKtvServerUrl,
  subscribeKtvCheers,
  useKtvServerUrl,
  type KtvCheer,
  type KtvSongItem,
} from '@/core/ktv'
import { toast } from '@/utils/tools'
import { screenkeepAwake, screenUnkeepAwake } from '@/utils/nativeModules/utils'

const CheerItem = memo(({ cheer, size, onDone }: { cheer: KtvCheer, size: number, onDone: (id: number) => void }) => {
  const anim = useRef(new Animated.Value(0)).current

  useEffect(() => {
    const animation = Animated.timing(anim, {
      toValue: 1,
      duration: 3200,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    })
    animation.start(() => {
      onDone(cheer.id)
    })
    return () => {
      animation.stop()
    }
  }, [anim, cheer.id, onDone])

  const translateY = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -96],
  })
  const opacity = anim.interpolate({
    inputRange: [0, 0.12, 0.72, 1],
    outputRange: [0, 1, 1, 0],
  })

  return (
    <Animated.View style={[styles.cheerItem, { opacity, transform: [{ translateY }] }]}>
      <Text size={Math.round(size * 1.15)} color="#fff">{cheer.emoji}</Text>
      {
        cheer.nickname
          ? <Text size={Math.round(size * 0.52)} color="#fff" style={styles.cheerName} numberOfLines={1}>{cheer.nickname}</Text>
          : null
      }
    </Animated.View>
  )
})

const MODAL_QUEUE_MAX = 8

export default memo(() => {
  const musicInfo = usePlayerMusicInfo()
  const playMusicInfo = usePlayMusicInfo()
  const isPlay = useIsPlay()
  const isPlayLoading = useIsPlayLoading()
  const { progress, nowPlayTimeStr, maxPlayTimeStr, maxPlayTime } = useProgress()
  const buffered = useBufferProgress()
  const tempPlayList = useTempPlayList()
  const theme = useTheme()
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const { width: winWidth, height: winHeight } = useWindowSize()
  const qrOrder = useSettingValue('tv.qrOrder')
  const remoteControl = useSettingValue('car.remoteControl')
  const oneSong = useSettingValue('tv.ktvOneSong')
  const showTime = useSettingValue('tv.ktvShowTime')
  const ktvLyricMode = useSettingValue('tv.ktvLyricMode')
  const ktvSoundEffect = useSettingValue('tv.ktvSoundEffect')
  const serverUrl = useKtvServerUrl()
  const showPhoneQr = qrOrder || remoteControl
  const qrUrl = serverUrl ? (qrOrder ? serverUrl : (remoteControl ? `${serverUrl}/remote` : '')) : ''
  const qrTitleKey = qrOrder ? 'ktv_scan_title' : 'ktv_remote_title'
  const qrTipKey = qrOrder ? 'ktv_scan_tip' : 'ktv_remote_tip'
  const [switchingSource, setSwitchingSource] = useState(false)
  const [switchingInstrumental, setSwitchingInstrumental] = useState(false)
  const [showQueue, setShowQueue] = useState(false)
  const [cheers, setCheers] = useState<KtvCheer[]>([])
  const [hotSongs, setHotSongs] = useState<KtvSongItem[]>([])
  const [hotBoardName, setHotBoardName] = useState('')
  const [hotLoading, setHotLoading] = useState(false)
  const hotLoadedRef = useRef(false)
  const instrumentalActive = isAccompanimentName(musicInfo.name)
  const hasMusic = !!musicInfo.id
  const isPortrait = winHeight > winWidth * 1.1

  const handleCheerDone = useCallback((id: number) => {
    setCheers(prev => prev.filter(item => item.id !== id))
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
    return subscribeKtvCheers((cheer) => {
      setCheers(prev => [...prev.slice(-4), cheer])
    })
  }, [])

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (showQueue) {
        setShowQueue(false)
        return true
      }
      updateSetting({ 'tv.ktvMode': false })
      return true
    })
    return () => {
      subscription.remove()
    }
  }, [showQueue])

  const handleExitKtv = () => {
    updateSetting({ 'tv.ktvMode': false })
    toast(t('ktv_mode_off_tip'), 'short')
  }

  const handleTogglePlay = () => {
    togglePlay()
  }

  const handleNext = () => {
    void playNext()
  }

  const handleRestart = () => {
    if (!musicInfo.id) return
    global.app_event.setProgress(0)
    if (!isPlay) play()
  }

  const handleSwitchSource = () => {
    if (switchingSource) return
    setSwitchingSource(true)
    void switchCurrentMusicSource().catch(() => {}).finally(() => {
      setSwitchingSource(false)
    })
  }

  const handleSwitchInstrumental = () => {
    if (switchingInstrumental) return
    setSwitchingInstrumental(true)
    void switchInstrumentalVersion().catch(() => {}).finally(() => {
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

  const handleToggleLyricMode = () => {
    updateSetting({ 'tv.ktvLyricMode': ktvLyricMode == 'full' ? 'single-line' : 'full' })
  }

  const handleToggleSoundEffect = () => {
    updateSetting({ 'tv.ktvSoundEffect': !ktvSoundEffect })
  }

  const handleQueueTop = (index: number) => {
    if (index <= 0) {
      toast(t('ktv_queue_already_top'), 'short')
      return
    }
    topTempPlayList(index)
    toast(t('ktv_queue_top_done'), 'short')
  }

  const handleQueueRemove = (index: number) => {
    removeTempPlayList(index)
  }

  const handleClearQueue = () => {
    if (!tempPlayList.length) return
    clearTempPlayeList()
    toast(t('ktv_queue_clear_done'), 'short')
  }

  const handleOrderHot = (song: KtvSongItem) => {
    const ordered = orderKtvSongById(song.id)
    if (!ordered) {
      toast(t('ktv_order_expired'), 'short')
      return
    }
    toast(t('ktv_order_added', { name: ordered.name }), 'short')
  }

  useEffect(() => {
    if (hasMusic || hotLoadedRef.current) return
    hotLoadedRef.current = true
    let cancelled = false
    const loadHotSongs = async() => {
      setHotLoading(true)
      try {
        const groups = await getKtvBoards()
        const first = groups[0]
        if (!first) return
        const board = first.boards.find(item => /热歌|飙升|新歌/.test(item.name)) ?? first.boards[0]
        if (!board) return
        const songs = await getKtvBoardSongs(board.id)
        if (cancelled || !songs.length) return
        setHotBoardName(board.name)
        setHotSongs(songs.slice(0, 4))
      } catch {
      } finally {
        if (!cancelled) setHotLoading(false)
      }
    }
    void loadHotSongs()
    return () => {
      cancelled = true
    }
  }, [hasMusic])

  const openQueue = () => {
    setShowQueue(true)
  }

  const uiScale = isPortrait
    ? Math.max(0.85, Math.min(1.4, winWidth / 420))
    : Math.max(0.8, Math.min(2.2, Math.min(winWidth / 960, winHeight / 540)))
  const padding = Math.round(16 * uiScale)
  const gap = Math.round(12 * uiScale)
  const headerHeight = Math.round(56 * uiScale)
  const titleSize = 21 * uiScale
  const singerSize = 14 * uiScale
  const timeSize = 13 * uiScale
  const sectionTitleSize = 15 * uiScale
  const listTextSize = 13 * uiScale
  const hintSize = 12 * uiScale
  const controlHeight = Math.round(58 * uiScale)
  const controlMinWidth = Math.round((isPortrait ? 96 : 118) * uiScale)
  const playControlHeight = Math.round(66 * uiScale)
  const coverSize = isPortrait
    ? Math.max(Math.min(winWidth * 0.2, 96), 64)
    : Math.max(Math.min(winWidth * 0.16, winHeight * 0.3), 76)
  const qrSize = isPortrait ? Math.round(180 * uiScale) : Math.round(220 * uiScale)
  const playingQrSize = isPortrait ? Math.round(84 * uiScale) : Math.max(Math.round(112 * uiScale), 132)
  const secondaryControlHeight = Math.round(46 * uiScale)
  const ownerName = playMusicInfo.ktvOwnerName ?? ''
  const queueItems = tempPlayList.map(item => {
    const info = item.musicInfo
    const base = 'progress' in info
      ? {
          name: info.metadata.musicInfo.name,
          singer: info.metadata.musicInfo.singer ?? '',
        }
      : {
          name: info.name,
          singer: info.singer ?? '',
        }
    return {
      ...base,
      ownerName: item.ktvOwnerName ?? '',
      instrumental: !!item.ktvInstrumental,
    }
  })

  const renderQueueDrawer = () => {
    const rows = queueItems.slice(0, MODAL_QUEUE_MAX)
    return (
      <View style={styles.modalMask}>
        <TvFocusScope defaultId={rows.length ? 'ktvQueueItem0' : 'ktvQueueClose'}>
          <View style={[styles.modalPanel, isPortrait ? styles.modalPanelPortrait : null, {
            padding: Math.round(18 * uiScale),
            gap: Math.round(10 * uiScale),
            backgroundColor: theme['c-content-background'],
            borderColor: theme['c-border-background'],
          }]}>
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleWrap}>
                <Text size={18 * uiScale} color={theme['c-font']} style={styles.modalTitle}>
                  {t('ktv_queue_title')} ({queueItems.length})
                </Text>
                <Text size={hintSize} color={theme['c-font-label']} numberOfLines={1}>{t('ktv_queue_drawer_hint')}</Text>
              </View>
              <TvButton
                id="ktvQueueClose"
                icon="close"
                label={t('tv_settings_close')}
                iconSize={Math.round(18 * uiScale)}
                textSize={Math.round(13 * uiScale)}
                onPress={() => { setShowQueue(false) }}
                style={{ height: Math.round(42 * uiScale) }}
                innerStyle={{ paddingHorizontal: 10, paddingVertical: 4 }}
              />
            </View>
            {
              rows.length
                ? (
                    <View style={{ gap: Math.round(6 * uiScale) }}>
                      {
                        rows.map((item, index) => (
                          <View key={index} style={[styles.queueRow, { gap: Math.round(8 * uiScale) }]}>
                            <TvButton
                              id={`ktvQueueItem${index}`}
                              onPress={() => { handleQueueTop(index) }}
                              active={index === 0}
                              style={{ flex: 1, height: Math.round(54 * uiScale) }}
                              innerStyle={{ justifyContent: 'flex-start', paddingHorizontal: Math.round(12 * uiScale) }}
                            >
                              <Text size={sectionTitleSize} color={theme['c-primary']} style={styles.queueIndex}>{index + 1}</Text>
                              <View style={styles.queueTextWrap}>
                                <Text size={listTextSize} color={theme['c-font']} numberOfLines={1}>
                                  {item.name}{item.instrumental ? ` (${t('ktv_tag_instrumental')})` : ''}
                                </Text>
                                <Text size={Math.round(11 * uiScale)} color={theme['c-font-label']} numberOfLines={1}>
                                  {item.singer}{item.ownerName ? ` · ${item.ownerName}` : ''}
                                </Text>
                              </View>
                            </TvButton>
                            <TvButton
                              id={`ktvQueueRemove${index}`}
                              icon="close"
                              iconSize={Math.round(18 * uiScale)}
                              onPress={() => { handleQueueRemove(index) }}
                              style={{ width: Math.round(54 * uiScale), height: Math.round(54 * uiScale) }}
                              innerStyle={{ paddingHorizontal: 0, paddingVertical: 0 }}
                            />
                          </View>
                        ))
                      }
                      {
                        queueItems.length > MODAL_QUEUE_MAX
                          ? <Text size={hintSize} color={theme['c-font-label']}>{t('ktv_queue_more', { num: queueItems.length - MODAL_QUEUE_MAX })}</Text>
                          : null
                      }
                    </View>
                  )
                : <Text size={Math.round(13 * uiScale)} color={theme['c-font-label']} style={styles.emptyText}>{t('ktv_queue_empty')}</Text>
            }
            <View style={[styles.modalFooter, { gap: Math.round(8 * uiScale) }]}>
              <TvButton
                id="ktvQueueClear"
                icon="close"
                label={t('ktv_queue_clear')}
                iconSize={Math.round(18 * uiScale)}
                textSize={Math.round(13 * uiScale)}
                disabled={!queueItems.length}
                onPress={handleClearQueue}
                style={{ flex: 1, height: Math.round(48 * uiScale) }}
                innerStyle={{ paddingHorizontal: 8 }}
              />
              <TvButton
                id="ktvQueueShuffle"
                icon="list-random"
                label={t('ktv_shuffle')}
                iconSize={Math.round(18 * uiScale)}
                textSize={Math.round(13 * uiScale)}
                disabled={queueItems.length < 2}
                onPress={() => { setShowQueue(false); handleShuffleQueue() }}
                style={{ flex: 1, height: Math.round(48 * uiScale) }}
                innerStyle={{ paddingHorizontal: 8 }}
              />
            </View>
          </View>
        </TvFocusScope>
      </View>
    )
  }

  if (!hasMusic) {
    return (
      <TvFocusScope defaultId={queueItems.length ? 'ktvStandbyQueue' : (hotSongs.length ? 'ktvHot0' : 'ktvStandbyExit')}>
        <View style={[styles.container, { paddingTop: statusBarHeight, paddingHorizontal: padding }]}>
          <View style={[styles.header, { height: headerHeight }]}>
            <View style={[styles.badge, { backgroundColor: theme['c-primary-alpha-800'], paddingHorizontal: Math.round(12 * uiScale), paddingVertical: Math.round(6 * uiScale) }]}>
              <IconMaterialCommunityIcons name="microphone" size={Math.round(18 * uiScale)} color={theme['c-primary']} />
              <Text size={16 * uiScale} color={theme['c-primary']} style={{ marginLeft: 6 }}>KTV</Text>
            </View>
            <Text size={hintSize} color={theme['c-font-label']} numberOfLines={1} style={styles.hint}>{t('ktv_remote_hint')}</Text>
            <TvButton
              id="ktvStandbyExit"
              icon="chevron-left"
              label={t('ktv_exit')}
              iconSize={Math.round(20 * uiScale)}
              textSize={Math.round(14 * uiScale)}
              onPress={handleExitKtv}
              style={{ height: Math.round(42 * uiScale), paddingHorizontal: 4 }}
              innerStyle={{ paddingHorizontal: 10, paddingVertical: 4 }}
            />
          </View>
          <View style={[styles.standbyBody, { flexDirection: isPortrait ? 'column' : 'row', gap: Math.round(18 * uiScale), paddingVertical: padding }]}>
            <View style={[styles.standbyCard, {
              padding: Math.round(18 * uiScale),
              gap: Math.round(8 * uiScale),
              backgroundColor: theme['c-primary-alpha-900'],
              borderColor: theme['c-border-background'],
            }]}>
              <Text size={18 * uiScale} color={theme['c-primary']} style={styles.centerText}>{t(qrTitleKey)}</Text>
              {
                showPhoneQr
                  ? qrUrl
                    ? (
                        <>
                          <View style={styles.qrWrap}>
                            <QrCode value={qrUrl} size={qrSize} quietZone={2} />
                          </View>
                          <Text size={Math.round(13 * uiScale)} color={theme['c-font']} numberOfLines={2} style={[styles.centerText, { width: '100%' }]}>{qrUrl}</Text>
                          <Text size={Math.round(12 * uiScale)} color={theme['c-font-label']} style={styles.centerText}>{t(qrTipKey)}</Text>
                        </>
                      )
                    : <Text size={Math.round(14 * uiScale)} color={theme['c-font-label']} style={styles.centerText}>{t('ktv_scan_connecting')}</Text>
                  : <Text size={Math.round(14 * uiScale)} color={theme['c-font-label']} style={styles.centerText}>{t('ktv_scan_disabled')}</Text>
              }
            </View>
            <View style={[styles.standbySide, {
              width: isPortrait ? '100%' : '36%',
              padding: Math.round(18 * uiScale),
              gap: Math.round(10 * uiScale),
              backgroundColor: theme['c-primary-alpha-900'],
              borderColor: theme['c-border-background'],
            }]}>
              {
                queueItems.length
                  ? (
                      <>
                        <Text size={sectionTitleSize} color={theme['c-primary']} style={styles.cardTitle}>{t('ktv_queue_title')} ({queueItems.length})</Text>
                        <View style={{ gap: Math.round(6 * uiScale) }}>
                          {
                            queueItems.slice(0, 5).map((item, index) => (
                              <View key={index} style={styles.queueItem}>
                                <Text size={listTextSize} color={theme['c-primary']} style={styles.queueIndex}>{index + 1}</Text>
                                <View style={styles.queueTextWrap}>
                                  <Text size={listTextSize} color={theme['c-font']} numberOfLines={1}>
                                    {item.name}{item.instrumental ? ` (${t('ktv_tag_instrumental')})` : ''}
                                  </Text>
                                  <Text size={Math.round(11 * uiScale)} color={theme['c-font-label']} numberOfLines={2}>
                                    {item.singer}{item.ownerName ? ` · ${item.ownerName}` : ''}
                                  </Text>
                                </View>
                              </View>
                            ))
                          }
                          {
                            queueItems.length > 5
                              ? <Text size={hintSize} color={theme['c-font-label']}>{t('ktv_queue_more', { num: queueItems.length - 5 })}</Text>
                              : null
                          }
                        </View>
                        <Text size={Math.round(12 * uiScale)} color={theme['c-font-label']} style={styles.standbyTip}>{t('ktv_standby_tip')}</Text>
                        <TvButton
                          id="ktvStandbyQueue"
                          icon="list-order"
                          label={t('ktv_queue_open', { num: queueItems.length })}
                          iconSize={Math.round(20 * uiScale)}
                          textSize={Math.round(14 * uiScale)}
                          onPress={openQueue}
                          style={{ height: Math.round(52 * uiScale) }}
                        />
                      </>
                    )
                  : (
                      <>
                        <Text size={sectionTitleSize} color={theme['c-primary']} style={styles.cardTitle}>
                          {t('ktv_hot_recommend')}{hotBoardName ? ` · ${hotBoardName}` : ''}
                        </Text>
                        {
                          hotSongs.length
                            ? (
                                <View style={{ gap: Math.round(6 * uiScale) }}>
                                  {
                                    hotSongs.map((song, index) => (
                                      <TvButton
                                        key={song.id}
                                        id={`ktvHot${index}`}
                                        onPress={() => { handleOrderHot(song) }}
                                        style={{ height: Math.round(50 * uiScale) }}
                                        innerStyle={{ justifyContent: 'flex-start', paddingHorizontal: Math.round(12 * uiScale) }}
                                      >
                                        <Text size={listTextSize} color={theme['c-primary']} style={styles.queueIndex}>{index + 1}</Text>
                                        <View style={styles.queueTextWrap}>
                                          <Text size={listTextSize} color={theme['c-font']} numberOfLines={1}>{song.name}</Text>
                                          <Text size={Math.round(11 * uiScale)} color={theme['c-font-label']} numberOfLines={1}>{song.singer}</Text>
                                        </View>
                                      </TvButton>
                                    ))
                                  }
                                </View>
                              )
                            : (
                                <Text size={Math.round(13 * uiScale)} color={theme['c-font-label']} style={styles.emptyText}>
                                  {hotLoading ? t('ktv_hot_loading') : t('ktv_queue_empty')}
                                </Text>
                              )
                        }
                        <Text size={Math.round(12 * uiScale)} color={theme['c-font-label']} style={styles.standbyTip}>{t('ktv_standby_tip')}</Text>
                      </>
                    )
              }
            </View>
          </View>
          {showQueue ? renderQueueDrawer() : null}
        </View>
      </TvFocusScope>
    )
  }

  return (
    <TvFocusScope defaultId="ktvPlay">
      <View style={[styles.container, { paddingTop: statusBarHeight }]}>
        <View style={[styles.header, { paddingHorizontal: padding, height: headerHeight }]}>
          <View style={styles.headerLeft}>
            <View style={[styles.badge, { backgroundColor: theme['c-primary-alpha-800'], paddingHorizontal: Math.round(12 * uiScale), paddingVertical: Math.round(6 * uiScale) }]}>
              <IconMaterialCommunityIcons name="microphone" size={Math.round(18 * uiScale)} color={theme['c-primary']} />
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

        <View style={[styles.body, { flexDirection: isPortrait ? 'column' : 'row', paddingHorizontal: padding, gap }]}>
          <View style={[styles.nowPanel, { width: isPortrait ? '100%' : Math.round(winWidth * 0.21), gap: Math.round(10 * uiScale) }]}>
            <View style={[styles.nowRow, isPortrait ? styles.nowRowPortrait : null, { gap }]}>
              <View style={[styles.coverCard, {
                width: coverSize,
                height: coverSize,
                borderRadius: Math.round(14 * uiScale),
                backgroundColor: theme['c-primary-alpha-900'],
                borderColor: theme['c-border-background'],
              }]}>
                {
                  musicInfo.pic
                    ? <Image url={musicInfo.pic} style={{ width: coverSize, height: coverSize, borderRadius: Math.round(13 * uiScale) }} />
                    : <Icon name="music_time" rawSize={Math.round(coverSize * 0.4)} color={theme['c-primary']} />
                }
              </View>
              <View style={isPortrait ? styles.infoPortrait : styles.info}>
                <Text size={titleSize} color={theme['c-font']} numberOfLines={isPortrait ? 1 : 2} style={isPortrait ? undefined : styles.centerText}>
                  {musicInfo.name || '-'}
                </Text>
                <Text size={singerSize} color={theme['c-font-label']} numberOfLines={1} style={[isPortrait ? undefined : styles.centerText, { marginTop: Math.round(4 * uiScale) }]}>
                  {musicInfo.singer}
                </Text>
                {
                  ownerName
                    ? (
                        <Text size={Math.round(12 * uiScale)} color={theme['c-primary']} numberOfLines={1} style={[isPortrait ? undefined : styles.centerText, { marginTop: Math.round(4 * uiScale) }]}>
                          {t('ktv_singing_owner', { name: ownerName })}
                        </Text>
                      )
                    : null
                }
                <View style={{ height: Math.round(18 * uiScale), marginTop: Math.round(4 * uiScale), justifyContent: 'center' }}>
                  <OperationStatus size={Math.round(11 * uiScale)} style={isPortrait ? undefined : styles.centerText} />
                </View>
              </View>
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
            <Lyric
              mode={ktvLyricMode}
              fontScale={(ktvLyricMode == 'full' ? (isPortrait ? 1.0 : 1.15) : (isPortrait ? 1.15 : 1.2)) * uiScale}
            />
          </View>

          {
            !isPortrait
              ? (
                  <View style={[styles.playingQueueCard, {
                    width: Math.max(Math.round(winWidth * 0.22), 210),
                    padding: Math.round(12 * uiScale),
                    gap: Math.round(8 * uiScale),
                    backgroundColor: theme['c-primary-alpha-900'],
                    borderColor: theme['c-border-background'],
                  }]}>
                    <Text size={Math.round(13 * uiScale)} color={theme['c-primary']} style={styles.queueTitle}>
                      {t('ktv_queue_title')} ({queueItems.length})
                    </Text>
                    {
                      queueItems.length
                        ? (
                            <View style={{ gap: Math.round(7 * uiScale) }}>
                              {
                                queueItems.slice(0, 6).map((item, index) => (
                                  <View key={index} style={[styles.playingQueueItem, { gap: Math.round(6 * uiScale) }]}>
                                    <Text size={Math.round(11 * uiScale)} color={theme['c-primary']} style={styles.playingQueueIndex}>{index + 1}</Text>
                                    <View style={styles.playingQueueInfo}>
                                      <Text size={Math.round(13 * uiScale)} color={theme['c-font']} numberOfLines={1}>
                                        {item.name}{item.instrumental ? ` (${t('ktv_tag_instrumental')})` : ''}
                                      </Text>
                                      <Text size={Math.round(10 * uiScale)} color={theme['c-font-label']} numberOfLines={2}>
                                        {item.singer}{item.ownerName ? ` · ${t('ktv_queue_owner', { name: item.ownerName })}` : ''}
                                      </Text>
                                    </View>
                                  </View>
                                ))
                              }
                              {
                                queueItems.length > 6
                                  ? <Text size={Math.round(10 * uiScale)} color={theme['c-font-label']}>{t('ktv_queue_more', { num: queueItems.length - 6 })}</Text>
                                  : null
                              }
                            </View>
                          )
                        : <Text size={Math.round(11 * uiScale)} color={theme['c-font-label']} style={styles.centerText}>{t('ktv_queue_empty')}</Text>
                    }
                  </View>
                )
              : null
          }

          {
            !isPortrait && showPhoneQr
              ? (
                  <View style={[styles.playingQrCard, {
                    width: playingQrSize + Math.round(22 * uiScale),
                    padding: Math.round(11 * uiScale),
                    gap: Math.round(6 * uiScale),
                    backgroundColor: theme['c-primary-alpha-900'],
                    borderColor: theme['c-border-background'],
                  }]}>
                    <Text size={Math.round(12 * uiScale)} color={theme['c-primary']} style={styles.qrTitle}>{t(qrTitleKey)}</Text>
                    {
                      qrUrl
                        ? (
                            <>
                              <QrCode value={qrUrl} size={playingQrSize} quietZone={2} />
                              <Text size={Math.round(10 * uiScale)} color={theme['c-font-label']} numberOfLines={2} style={[styles.centerText, { width: '100%' }]}>
                                {qrUrl.replace(/^https?:\/\//, '')}
                              </Text>
                            </>
                          )
                        : <Text size={Math.round(11 * uiScale)} color={theme['c-font-label']} style={styles.centerText}>{t('ktv_scan_connecting')}</Text>
                    }
                  </View>
                )
              : null
          }
        </View>

        {
          isPortrait && queueItems.length
            ? (
                <View style={[styles.playingQueueStrip, {
                  marginHorizontal: padding,
                  padding: Math.round(10 * uiScale),
                  backgroundColor: theme['c-primary-alpha-900'],
                  borderColor: theme['c-border-background'],
                }]}>
                  <Text size={Math.round(12 * uiScale)} color={theme['c-primary']} style={styles.queueTitle}>
                    {t('ktv_queue_title')} ({queueItems.length})
                  </Text>
                  {
                    queueItems.slice(0, 3).map((item, index) => (
                      <View key={index} style={[styles.playingQueueItem, { gap: Math.round(6 * uiScale) }]}>
                        <Text size={Math.round(11 * uiScale)} color={theme['c-primary']} style={styles.playingQueueIndex}>{index + 1}</Text>
                        <View style={styles.playingQueueInfo}>
                          <Text size={Math.round(12 * uiScale)} color={theme['c-font']} numberOfLines={1}>
                            {item.name}{item.instrumental ? ` (${t('ktv_tag_instrumental')})` : ''}
                          </Text>
                          <Text size={Math.round(10 * uiScale)} color={theme['c-font-label']} numberOfLines={2}>
                            {item.singer}{item.ownerName ? ` · ${t('ktv_queue_owner', { name: item.ownerName })}` : ''}
                          </Text>
                        </View>
                      </View>
                    ))
                  }
                </View>
              )
            : null
        }

        {
          isPortrait && showPhoneQr
            ? (
                <View style={[styles.playingQrStrip, {
                  marginHorizontal: padding,
                  padding: Math.round(10 * uiScale),
                  gap: Math.round(12 * uiScale),
                  backgroundColor: theme['c-primary-alpha-900'],
                  borderColor: theme['c-border-background'],
                }]}>
                  {
                    qrUrl
                      ? <QrCode value={qrUrl} size={playingQrSize} quietZone={2} />
                      : null
                  }
                  <View style={styles.qrStripText}>
                    <Text size={Math.round(13 * uiScale)} color={theme['c-primary']} style={styles.cardTitle}>{t(qrTitleKey)}</Text>
                    <Text size={Math.round(11 * uiScale)} color={theme['c-font']} numberOfLines={2}>
                      {qrUrl ? qrUrl.replace(/^https?:\/\//, '') : t('ktv_scan_connecting')}
                    </Text>
                    <Text size={Math.round(11 * uiScale)} color={theme['c-font-label']} numberOfLines={2}>{t(qrTipKey)}</Text>
                  </View>
                </View>
              )
            : null
        }

        <View style={[styles.controlsWrap, { paddingHorizontal: padding, paddingBottom: padding, gap: Math.round(8 * uiScale) }]}>
          <View style={[styles.controlsPrimary, { gap }]}>
            <TvButton
              id="ktvPlay"
              icon={isPlayLoading ? 'music_time' : (isPlay ? 'pause' : 'play')}
              label={isPlayLoading ? t('loading') : (isPlay ? t('pause') : t('play'))}
              iconSize={Math.round(26 * uiScale)}
              textSize={Math.round(16 * uiScale)}
              onPress={handleTogglePlay}
              active
              style={{ flex: 1.3, minWidth: controlMinWidth, height: playControlHeight }}
            />
            <TvButton
              id="ktvNext"
              icon="nextMusic"
              label={t('ktv_next')}
              iconSize={Math.round(22 * uiScale)}
              textSize={Math.round(14 * uiScale)}
              onPress={handleNext}
              style={{ flex: 1, minWidth: controlMinWidth, height: controlHeight }}
            />
            <TvButton
              id="ktvRestart"
              icon="single-loop"
              label={t('ktv_restart')}
              iconSize={Math.round(20 * uiScale)}
              textSize={Math.round(13 * uiScale)}
              onPress={handleRestart}
              style={{ flex: 0.95, minWidth: controlMinWidth, height: controlHeight }}
            />
            <TvButton
              id="ktvInstrumental"
              mciIcon={instrumentalActive ? 'account-voice' : 'music-note'}
              label={t(instrumentalActive ? 'car_switch_instrumental_original' : 'car_switch_instrumental')}
              iconSize={Math.round(20 * uiScale)}
              textSize={Math.round(13 * uiScale)}
              disabled={switchingInstrumental}
              active={instrumentalActive}
              onPress={handleSwitchInstrumental}
              style={{ flex: 1.1, minWidth: controlMinWidth, height: controlHeight }}
            />
          </View>
          <View style={[styles.controlsSecondary, { gap: Math.round(8 * uiScale) }]}>
            <TvButton
              id="ktvQueue"
              icon="list-order"
              label={t('ktv_queue_open', { num: queueItems.length })}
              iconSize={Math.round(18 * uiScale)}
              textSize={Math.round(13 * uiScale)}
              active={showQueue}
              onPress={openQueue}
              innerStyle={{ paddingHorizontal: 6 }}
              style={{ flex: 1.25, minWidth: controlMinWidth, height: secondaryControlHeight }}
            />
            <TvButton
              id="ktvLyricMode"
              icon={ktvLyricMode == 'full' ? 'lyric-on' : 'lyric-off'}
              label={t(ktvLyricMode == 'full' ? 'ktv_lyric_full' : 'ktv_lyric_single')}
              iconSize={Math.round(18 * uiScale)}
              textSize={Math.round(13 * uiScale)}
              onPress={handleToggleLyricMode}
              innerStyle={{ paddingHorizontal: 6 }}
              style={{ flex: 1.05, minWidth: controlMinWidth, height: secondaryControlHeight }}
            />
            <TvButton
              id="ktvSoundEffect"
              icon="playback-rate"
              label={`${t('ktv_sound_effect')}：${t(ktvSoundEffect ? 'tv_settings_on' : 'tv_settings_off')}`}
              iconSize={Math.round(18 * uiScale)}
              textSize={Math.round(13 * uiScale)}
              active={ktvSoundEffect}
              onPress={handleToggleSoundEffect}
              innerStyle={{ paddingHorizontal: 6 }}
              style={{ flex: 1.45, minWidth: controlMinWidth, height: secondaryControlHeight }}
            />
            <TvButton
              id="ktvRoundRobin"
              icon="list-loop"
              label={`${t('ktv_round_robin')}：${t(oneSong ? 'tv_settings_on' : 'tv_settings_off')}`}
              iconSize={Math.round(18 * uiScale)}
              textSize={Math.round(13 * uiScale)}
              active={oneSong}
              onPress={handleToggleOneSong}
              innerStyle={{ paddingHorizontal: 6 }}
              style={{ flex: 1.2, minWidth: controlMinWidth, height: secondaryControlHeight }}
            />
            <TvButton
              id="ktvShuffle"
              icon="list-random"
              label={t('ktv_shuffle')}
              iconSize={Math.round(18 * uiScale)}
              textSize={Math.round(13 * uiScale)}
              disabled={tempPlayList.length < 2}
              onPress={handleShuffleQueue}
              innerStyle={{ paddingHorizontal: 6 }}
              style={{ flex: 0.95, minWidth: controlMinWidth, height: secondaryControlHeight }}
            />
            <TvButton
              id="ktvSource"
              icon="share"
              label={t('car_switch_source')}
              iconSize={Math.round(18 * uiScale)}
              textSize={Math.round(13 * uiScale)}
              disabled={switchingSource}
              onPress={handleSwitchSource}
              innerStyle={{ paddingHorizontal: 6 }}
              style={{ flex: 0.85, minWidth: controlMinWidth, height: secondaryControlHeight }}
            />
          </View>
        </View>

        <View style={[styles.cheerLayer, { top: statusBarHeight + headerHeight, right: padding }]} pointerEvents="none">
          {
            cheers.map(cheer => (
              <CheerItem key={cheer.id} cheer={cheer} size={Math.round(22 * uiScale)} onDone={handleCheerDone} />
            ))
          }
        </View>

        {showQueue ? renderQueueDrawer() : null}
      </View>
    </TvFocusScope>
  )
})

const styles = StyleSheet.create({
  container: {
    flex: 1,
    overflow: 'hidden',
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
  },
  hint: {
    flex: 1,
    textAlign: 'center',
    paddingHorizontal: 12,
  },
  body: {
    flex: 1,
    minHeight: 0,
  },
  nowPanel: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  nowRow: {
    alignItems: 'center',
    width: '100%',
  },
  nowRowPortrait: {
    flexDirection: 'row',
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
    flexShrink: 0,
  },
  info: {
    width: '100%',
    alignItems: 'center',
  },
  infoPortrait: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-start',
  },
  centerText: {
    textAlign: 'center',
  },
  progressRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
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
    minHeight: 0,
  },
  controlsWrap: {
    flexShrink: 0,
  },
  controlsPrimary: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  controlsSecondary: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  playingQrCard: {
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    borderWidth: 1,
    flexShrink: 0,
  },
  qrTitle: {
    fontWeight: '600',
  },
  playingQueueCard: {
    alignSelf: 'stretch',
    borderRadius: 16,
    borderWidth: 1,
    flexShrink: 0,
    justifyContent: 'flex-start',
    overflow: 'hidden',
  },
  playingQueueStrip: {
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 8,
    gap: 6,
  },
  queueTitle: {
    fontWeight: '600',
    marginBottom: 2,
  },
  playingQueueItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  playingQueueIndex: {
    width: 16,
    textAlign: 'center',
    flexShrink: 0,
  },
  playingQueueInfo: {
    flex: 1,
    minWidth: 0,
  },
  playingQrStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 8,
  },
  qrStripText: {
    flex: 1,
    minWidth: 0,
  },
  cardTitle: {
    fontWeight: '600',
    marginBottom: 2,
  },
  standbyBody: {
    flex: 1,
    alignItems: 'stretch',
    justifyContent: 'center',
    minHeight: 0,
  },
  standbyCard: {
    flex: 1,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  standbySide: {
    flexShrink: 0,
    borderRadius: 18,
    borderWidth: 1,
    justifyContent: 'center',
  },
  standbyTip: {
    lineHeight: 18,
  },
  qrWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 6,
  },
  emptyText: {
    textAlign: 'center',
    paddingVertical: 12,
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
  modalMask: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.62)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
    elevation: 20,
  },
  modalPanel: {
    width: '72%',
    maxWidth: 760,
    borderRadius: 18,
    borderWidth: 1,
  },
  modalPanelPortrait: {
    width: '92%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  modalTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  modalTitle: {
    fontWeight: '600',
  },
  modalFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  queueRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cheerLayer: {
    position: 'absolute',
    alignItems: 'flex-end',
    zIndex: 15,
    elevation: 15,
  },
  cheerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 22,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginBottom: 8,
  },
  cheerName: {
    marginLeft: 8,
  },
})
