import { memo, useMemo } from 'react'
import { View } from 'react-native'
import { useLrcPlay, useLrcSet } from '@/plugins/lyric'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import Text from '@/components/common/Text'
import { createStyle } from '@/utils/tools'

const FULL_BEFORE = 2
const FULL_AFTER = 4

/**
 * 车机播放页歌词：支持多行、单行（当前句 + 下一句）、关闭三种模式
 */
export default memo(() => {
  const lines = useLrcSet()
  const { line } = useLrcPlay()
  const settingLyricMode = useSettingValue('car.lyricMode')
  const drivingMode = useSettingValue('car.drivingMode')
  // 驾驶专注模式下强制精简为单行歌词，减少行车时的视觉干扰
  const lyricMode = drivingMode && settingLyricMode == 'full' ? 'single-line' : settingLyricMode
  const theme = useTheme()
  const t = useI18n()

  const content = useMemo(() => {
    if (lyricMode == 'off') return null
    if (!lines.length) {
      return (
        <View style={styles.empty}>
          <Text size={22} color={theme['c-350']}>{t('play_detail_no_lyric')}</Text>
        </View>
      )
    }

    const activeLine = line < 0 ? 0 : Math.min(line, lines.length - 1)
    const start = lyricMode == 'single-line' ? activeLine : Math.max(activeLine - FULL_BEFORE, 0)
    const end = lyricMode == 'single-line'
      ? Math.min(activeLine + 1, lines.length - 1)
      : Math.min(activeLine + FULL_AFTER, lines.length - 1)

    const items: React.ReactNode[] = []
    for (let index = start; index <= end; index++) {
      const item = lines[index]
      const active = index == activeLine
      items.push(
        <View key={`${index}_${item.text}`} style={styles.line}>
          <Text
            size={active ? 30 : 21}
            color={active ? theme['c-primary'] : theme['c-350']}
            style={{ ...styles.lineText, opacity: active ? 1 : 0.75 }}
            numberOfLines={2}
          >{item.text}</Text>
          {
            item.extendedLyrics.map((text, i) => (
              <Text key={i} size={active ? 18 : 14} color={theme['c-300']} style={styles.lineText} numberOfLines={1}>{text}</Text>
            ))
          }
        </View>,
      )
    }
    return items
  }, [lyricMode, lines, line, theme, t])

  if (lyricMode == 'off') return null

  return (
    <View style={styles.container}>
      {content}
    </View>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  empty: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  line: {
    alignItems: 'center',
    paddingVertical: 8,
    maxWidth: '100%',
  },
  lineText: {
    textAlign: 'center',
  },
})
