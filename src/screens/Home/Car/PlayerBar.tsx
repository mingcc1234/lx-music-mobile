import { memo } from 'react'
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import Progress, { ProgressPlain } from '@/components/player/Progress'
import { useBufferProgress } from '@/plugins/player'
import { useIsPlay, useIsPlayLoading, usePlayerMusicInfo, useProgress } from '@/store/player/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { playNext, playPrev, togglePlay } from '@/core/player/player'
import { navigations } from '@/navigation'
import commonState from '@/store/common/state'
import { formatMusicName } from '@/utils/tools'
import PlayModeSelectBtn from '@/components/player/PlayModeSelectBtn'
import { usePhoneMusicPlayback } from '@/store/phoneMusic/hook'
import { sendPhoneMusicCommand } from '@/core/phoneMusic'
import { useI18n } from '@/lang'
import OperationStatus from '@/components/player/OperationStatus'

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
        backgroundColor: primary ? theme['c-primary-alpha-800'] : 'transparent',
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
 * 车机模式底部播放条：大尺寸封面、歌曲信息、可拖动进度条与大触控播放按钮
 */
export default memo(() => {
  const musicInfo = usePlayerMusicInfo()
  const isPlay = useIsPlay()
  const isPlayLoading = useIsPlayLoading()
  const { progress, nowPlayTimeStr, maxPlayTimeStr, maxPlayTime } = useProgress()
  const buffered = useBufferProgress()
  const theme = useTheme()
  const { height: winHeight } = useWindowSize()
  const downloadFileName = useSettingValue('download.fileName')
  const allowProgressBarSeek = useSettingValue('common.allowProgressBarSeek')
  const showTime = useSettingValue('tv.ktvShowTime')
  const t = useI18n()
  const phoneMusic = usePhoneMusicPlayback()
  // 本机音乐播放时保持本机界面与控制，手机蓝牙音乐仅在本机暂停时接管显示
  const isPhoneMode = phoneMusic.active && !isPlay

  const barHeight = Math.max(Math.min(winHeight * 0.17, 124), 98)
  const picSize = Math.max(barHeight - 20, 56)
  const btnSize = Math.max(Math.min(barHeight * 0.64, 82), 52)

  const handleOpenDetail = () => {
    if (!isPhoneMode && !musicInfo.id) return
    navigations.pushPlayDetailScreen(commonState.componentIds.home!)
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
  const progressValue = isPhoneMode ? phoneMusic.progress : progress
  const maxPlayTimeValue = isPhoneMode ? phoneMusic.duration : maxPlayTime

  return (
    <View style={{
      ...styles.container,
      height: barHeight,
      backgroundColor: theme['c-content-background'],
      borderTopColor: theme['c-border-background'],
    }}>
      <TouchableOpacity style={styles.picWrap} activeOpacity={0.7} onPress={handleOpenDetail}>
        {
          isPhoneMode
            ? (
                <View style={[styles.phoneCover, {
                  width: picSize,
                  height: picSize,
                  backgroundColor: theme['c-primary-light-900-alpha-200'],
                }]}>
                  <Icon name="music_time" rawSize={Math.round(picSize * 0.4)} color={theme['c-primary']} />
                </View>
              )
            : <Image url={musicInfo.pic} style={{ width: picSize, height: picSize, borderRadius: 6 }} />
        }
      </TouchableOpacity>
      <View style={styles.center}>
        <TouchableOpacity style={styles.info} activeOpacity={0.7} onPress={handleOpenDetail}>
          <Text numberOfLines={1} size={16} color={theme['c-font']}>{title || '-'}</Text>
          <Text numberOfLines={1} size={13} color={theme['c-font-label']} style={styles.singer}>{singer}</Text>
        </TouchableOpacity>
        <OperationStatus size={11} style={styles.status} />
        <View style={styles.progressRow}>
          {
            showTime
              ? <Text size={12} color={theme['c-500']}>{nowStr}</Text>
              : null
          }
          <View style={styles.progress}>
            {
              isPhoneMode
                ? <ProgressPlain progress={progressValue} duration={maxPlayTimeValue} buffered={0} />
                : allowProgressBarSeek
                  ? <Progress progress={progress} duration={maxPlayTime} buffered={buffered} />
                  : <ProgressPlain progress={progress} duration={maxPlayTime} buffered={buffered} />
            }
          </View>
          {
            showTime
              ? <Text size={12} color={theme['c-500']}>{maxStr}</Text>
              : null
          }
        </View>
      </View>
      <View style={styles.controls}>
        {
          isPhoneMode
            ? (
                <View style={{ width: Math.max(btnSize * 0.72, 44), alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="music_time" rawSize={Math.round(btnSize * 0.34)} color={theme['c-primary']} />
                </View>
              )
            : <PlayModeSelectBtn size={Math.max(btnSize * 0.72, 44)} iconSize={Math.round(btnSize * 0.34)} />
        }
        <ControlBtn icon="prevMusic" size={btnSize * 0.86} onPress={handlePlayPrev} />
        <ControlBtn icon={isPlaying ? 'pause' : 'play'} size={btnSize} primary loading={!isPhoneMode && isPlayLoading} onPress={handleTogglePlay} />
        <ControlBtn icon="nextMusic" size={btnSize * 0.86} onPress={handlePlayNext} />
      </View>
    </View>
  )
})

const styles = StyleSheet.create({
  container: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    borderTopWidth: 1,
    elevation: 10,
  },
  picWrap: {
    flexGrow: 0,
    flexShrink: 0,
  },
  phoneCover: {
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: {
    flex: 1,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  info: {
    justifyContent: 'center',
  },
  singer: {
    marginTop: 2,
  },
  status: {
    marginTop: 1,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  progress: {
    flex: 1,
    height: 28,
    justifyContent: 'center',
    marginHorizontal: 8,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 8,
  },
  controlBtn: {
    alignItems: 'center',
    justifyContent: 'center',
  },
})
