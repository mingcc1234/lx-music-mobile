import { memo, useEffect, useState } from 'react'
import { AppState, StyleSheet, TouchableOpacity, View } from 'react-native'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import Progress, { ProgressPlain } from '@/components/player/Progress'
import Lyric from './Lyric'
import { useIsPlay, usePlayerMusicInfo, useProgress } from '@/store/player/hook'
import { useBufferProgress } from '@/plugins/player'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useWindowSize } from '@/utils/hooks'
import { playNext, playPrev, togglePlay } from '@/core/player/player'
import { screenkeepAwake, screenUnkeepAwake } from '@/utils/nativeModules/utils'
import { pop } from '@/navigation'
import { setComponentId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import { useStatusbarHeight } from '@/store/common/hook'
import { formatMusicName } from '@/utils/tools'
import PlayModeSelectBtn from '@/components/player/PlayModeSelectBtn'
import { switchCurrentMusicSource } from '@/core/carSourceSwitch'
import { useI18n } from '@/lang'
import { usePhoneMusicPlayback } from '@/store/phoneMusic/hook'
import { sendPhoneMusicCommand } from '@/core/phoneMusic'
import { openPhoneMusicAccessSettings } from '@/utils/nativeModules/car'

const ControlBtn = ({ icon, size, onPress, primary = false }: {
  icon: string
  size: number
  onPress: () => void
  primary?: boolean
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
        backgroundColor: primary ? theme['c-primary-alpha-800'] : 'transparent',
      }]}
    >
      <Icon name={icon} rawSize={Math.round(size * (primary ? 0.46 : 0.4))} color={theme['c-button-font']} />
    </TouchableOpacity>
  )
}

/**
 * 车机模式播放详情页：左侧大封面 + 歌曲信息 + 大触控播放控制，右侧大字歌词
 */
export default memo(({ componentId }: { componentId: string }) => {
  const musicInfo = usePlayerMusicInfo()
  const isPlay = useIsPlay()
  const { progress, nowPlayTimeStr, maxPlayTimeStr, maxPlayTime } = useProgress()
  const buffered = useBufferProgress()
  const theme = useTheme()
  const keepScreenOn = useSettingValue('car.keepScreenOn')
  const drivingMode = useSettingValue('car.drivingMode')
  const allowProgressBarSeek = useSettingValue('common.allowProgressBarSeek')
  const downloadFileName = useSettingValue('download.fileName')
  const { width: winWidth, height: winHeight } = useWindowSize()
  const statusBarHeight = useStatusbarHeight()
  const t = useI18n()
  const [switchingSource, setSwitchingSource] = useState(false)
  const phoneMusic = usePhoneMusicPlayback()
  const isPhoneMode = phoneMusic.active

  useEffect(() => {
    setComponentId(COMPONENT_IDS.playDetail, componentId)
  }, [componentId])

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

  const handleSwitchSource = () => {
    if (switchingSource) return
    setSwitchingSource(true)
    void switchCurrentMusicSource().finally(() => {
      setSwitchingSource(false)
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
  const infoHeight = Math.ceil(titleSize * 1.5) + Math.ceil(singerSize * 1.5) + (compact ? 2 : 3)
  const progressRowHeight = Math.max(progressHeight, Math.ceil(timeSize * 1.5))
  const reservedHeight =
    (headerBtnSize + headerPadV * 2) +
    coverPadding * 2 +
    infoHeight + infoMarginTop +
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
            style={{ ...styles.backBtn, width: headerBtnSize, height: headerBtnSize, borderRadius: headerBtnSize / 2 }}
            activeOpacity={0.6}
            onPress={handleBack}
          >
            <Icon name="chevron-left" rawSize={compact ? 24 : 28} color={theme['c-font']} />
          </TouchableOpacity>
        </View>
        {
          drivingMode
            ? null
            : isPhoneMode
              ? (
                  <View style={{ ...styles.picWrap, paddingVertical: coverPadding }}>
                    <View style={[styles.phoneCover, {
                      width: coverSize,
                      height: coverSize,
                      backgroundColor: theme['c-primary-light-900-alpha-200'],
                    }]}>
                      <Icon name="music_time" rawSize={Math.round(coverSize * 0.36)} color={theme['c-primary']} />
                    </View>
                  </View>
                )
              : (
                  <View style={{ ...styles.picWrap, paddingVertical: coverPadding }}>
                    <Image url={musicInfo.pic} style={{ width: coverSize, height: coverSize, borderRadius: compact ? 6 : 8 }} />
                  </View>
                )
        }
        <View style={{ ...styles.info, marginTop: infoMarginTop }}>
          <Text numberOfLines={1} size={titleSize} color={theme['c-font']}>{title || '-'}</Text>
          <Text numberOfLines={1} size={singerSize} color={theme['c-font-label']} style={{ marginTop: compact ? 2 : 3 }}>{singer}</Text>
        </View>
        <View style={{ ...styles.progressRow, marginTop: progressMarginTop }}>
          <Text size={timeSize} color={theme['c-500']}>{nowStr}</Text>
          <View style={{ ...styles.progress, height: progressHeight }}>
            {
              isPhoneMode
                ? <ProgressPlain progress={phoneMusic.progress} duration={phoneMusic.duration} buffered={0} />
                : allowProgressBarSeek
                  ? <Progress progress={progress} duration={maxPlayTime} buffered={buffered} />
                  : <ProgressPlain progress={progress} duration={maxPlayTime} buffered={buffered} />
            }
          </View>
          <Text size={timeSize} color={theme['c-500']}>{maxStr}</Text>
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
          <ControlBtn icon={isPlaying ? 'pause' : 'play'} size={controlSize} primary onPress={handleTogglePlay} />
          <ControlBtn icon="nextMusic" size={controlSize * 0.86} onPress={handlePlayNext} />
        </View>
        {
          isPhoneMode
            ? null
            : (
                <TouchableOpacity
                  activeOpacity={0.6}
                  disabled={switchingSource}
                  onPress={handleSwitchSource}
                  style={[styles.switchBtn, {
                    height: switchBtnHeight,
                    marginTop: switchMarginTop,
                    paddingHorizontal: compact ? 14 : 18,
                    borderColor: theme['c-primary-alpha-800'],
                    opacity: switchingSource ? 0.5 : 1,
                  }]}
                >
                  <Icon name="share" rawSize={compact ? 16 : 18} color={theme['c-primary-font']} />
                  <Text size={compact ? 13 : 15} color={theme['c-primary-font']} style={styles.switchBtnText}>{t('car_switch_source')}</Text>
                </TouchableOpacity>
              )
        }
      </View>
      <View style={styles.right}>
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
    paddingVertical: 4,
  },
  backBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  picWrap: {
    flexShrink: 0,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  phoneCover: {
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: {
    width: '100%',
    alignItems: 'center',
  },
  progressRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
  },
  progress: {
    flex: 1,
    justifyContent: 'center',
    marginHorizontal: 10,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  controlBtn: {
    alignItems: 'center',
    justifyContent: 'center',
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
  right: {
    flex: 1,
    justifyContent: 'center',
    paddingLeft: 8,
    paddingRight: 16,
  },
  accessTip: {
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  accessTipText: {
    textAlign: 'center',
  },
})
