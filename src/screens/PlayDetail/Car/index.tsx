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
import { useI18n } from '@/lang'
import { switchCurrentMusicSource } from '@/core/carSourceSwitch'

const handlePlayPrev = () => {
  void playPrev()
}
const handlePlayNext = () => {
  void playNext()
}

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
  const t = useI18n()
  const [isSwitchingSource, setIsSwitchingSource] = useState(false)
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
    if (isSwitchingSource) return
    setIsSwitchingSource(true)
    void switchCurrentMusicSource().finally(() => {
      setIsSwitchingSource(false)
    })
  }

  const leftWidth = Math.max(Math.min(winWidth * 0.4, winHeight * 0.72), 220)
  const coverSize = Math.max(Math.min(leftWidth * 0.72, (winHeight - statusBarHeight) * 0.5), 120)
  const controlSize = Math.max(Math.min(winHeight * 0.13, 92), 52)

  const title = musicInfo.id
    ? musicInfo.singer
      ? formatMusicName(downloadFileName, musicInfo.name, musicInfo.singer)
      : musicInfo.name
    : ''

  return (
    <View style={{ ...styles.container, paddingTop: statusBarHeight }}>
      <View style={{ ...styles.left, width: leftWidth }}>
        <View style={styles.header}>
          <TouchableOpacity style={styles.backBtn} activeOpacity={0.6} onPress={handleBack}>
            <Icon name="chevron-left" rawSize={28} color={theme['c-font']} />
          </TouchableOpacity>
        </View>
        {
          drivingMode
            ? null
            : (
                <View style={styles.picWrap}>
                  <Image url={musicInfo.pic} style={{ width: coverSize, height: coverSize, borderRadius: 8 }} />
                </View>
              )
        }
        <View style={styles.info}>
          <Text numberOfLines={1} size={20} color={theme['c-font']}>{title || '-'}</Text>
          <Text numberOfLines={1} size={15} color={theme['c-font-label']} style={styles.singer}>{musicInfo.singer}</Text>
        </View>
        <View style={styles.progressRow}>
          <Text size={13} color={theme['c-500']}>{nowPlayTimeStr}</Text>
          <View style={styles.progress}>
            {
              allowProgressBarSeek
                ? <Progress progress={progress} duration={maxPlayTime} buffered={buffered} />
                : <ProgressPlain progress={progress} duration={maxPlayTime} buffered={buffered} />
            }
          </View>
          <Text size={13} color={theme['c-500']}>{maxPlayTimeStr}</Text>
        </View>
        <View style={styles.controls}>
          <ControlBtn icon="prevMusic" size={controlSize * 0.86} onPress={handlePlayPrev} />
          <ControlBtn icon={isPlay ? 'pause' : 'play'} size={controlSize} primary onPress={togglePlay} />
          <ControlBtn icon="nextMusic" size={controlSize * 0.86} onPress={handlePlayNext} />
        </View>
        <TouchableOpacity
          style={{
            ...styles.switchBtn,
            backgroundColor: theme['c-button-background'],
            opacity: isSwitchingSource ? 0.5 : 1,
          }}
          activeOpacity={0.7}
          disabled={isSwitchingSource}
          onPress={handleSwitchSource}
        >
          <Icon name="share" rawSize={22} color={theme['c-button-font']} />
          <Text size={15} color={theme['c-button-font']} style={styles.switchText}>
            {isSwitchingSource ? t('car_switch_source_doing') : t('car_switch_source')}
          </Text>
        </TouchableOpacity>
      </View>
      <View style={styles.right}>
        <Lyric />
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
    paddingHorizontal: 16,
    paddingBottom: 12,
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
    flexShrink: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 8,
  },
  info: {
    width: '100%',
    marginTop: 8,
    alignItems: 'center',
  },
  singer: {
    marginTop: 3,
  },
  progressRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
  },
  progress: {
    flex: 1,
    height: 30,
    justifyContent: 'center',
    marginHorizontal: 10,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginTop: 10,
  },
  controlBtn: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
    height: 64,
    paddingHorizontal: 22,
    borderRadius: 12,
  },
  switchText: {
    marginLeft: 8,
  },
  right: {
    flex: 1,
    justifyContent: 'center',
    paddingLeft: 8,
    paddingRight: 16,
  },
})
