import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Animated, Easing, View, type ColorValue, type LayoutChangeEvent } from 'react-native'
import { useLrcPlay, useLrcSet, type Line } from '@/plugins/lyric'
import { useTextShadow, useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import Text from '@/components/common/Text'
import { createStyle } from '@/utils/tools'
import { setSpText } from '@/utils/pixelRatio'

const FULL_BEFORE = 2
const FULL_AFTER = 4
// 可见区域上下各多渲染一行作为缓冲，使行进出可见区域时能平滑淡入淡出
const BUFFER_LINES = 1
// 动画时长尽量短，避免当前句出现/高亮有延迟感
const HIGHLIGHT_DURATION = 180
const SHIFT_DURATION = 180

// 以当前行字号作为布局基准，通过 transform scale 缩放，避免切换时触发布局重排
const MAIN_ACTIVE_SIZE = 30
const MAIN_INACTIVE_SIZE = 21
const EXT_ACTIVE_SIZE = 18
const EXT_INACTIVE_SIZE = 14

// 行状态：0 缓冲区（不可见）、1 可见非当前行、2 当前行
type LineState = 0 | 1 | 2

interface CarLyricLineProps {
  index: number
  text: string
  extendedLyrics: string[]
  state: LineState
  fontScale: number
  onLayout: (index: number, height: number) => void
}

const CarLyricLine = memo(({ index, text, extendedLyrics, state, fontScale, onLayout }: CarLyricLineProps) => {
  const theme = useTheme()
  const textShadow = useTextShadow()
  // 用连续状态值驱动字号缩放、颜色与透明度的平滑过渡
  const anim = useRef(new Animated.Value(state)).current
  const prevStateRef = useRef(state)

  const handleLayout = ({ nativeEvent }: LayoutChangeEvent) => {
    onLayout(index, nativeEvent.layout.height)
  }

  useEffect(() => {
    if (prevStateRef.current == state) return
    prevStateRef.current = state
    const animation = Animated.timing(anim, {
      toValue: state,
      duration: HIGHLIGHT_DURATION,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    })
    animation.start()
    return () => {
      animation.stop()
    }
  }, [anim, state])

  const mainFontSize = setSpText(MAIN_ACTIVE_SIZE * fontScale)
  const extFontSize = setSpText(EXT_ACTIVE_SIZE * fontScale)
  const mainInactiveScale = setSpText(MAIN_INACTIVE_SIZE * fontScale) / mainFontSize
  const extInactiveScale = setSpText(EXT_INACTIVE_SIZE * fontScale) / extFontSize

  const opacity = anim.interpolate({
    inputRange: [0, 1, 2],
    outputRange: [0, 0.75, 1],
  })
  const mainScale = anim.interpolate({
    inputRange: [0, 1, 2],
    outputRange: [mainInactiveScale, mainInactiveScale, 1],
  })
  const extScale = anim.interpolate({
    inputRange: [0, 1, 2],
    outputRange: [extInactiveScale, extInactiveScale, 1],
  })
  const mainColor = anim.interpolate({
    inputRange: [0, 1, 2],
    outputRange: [theme['c-350'], theme['c-350'], theme['c-primary']],
  })

  const shadowStyle = textShadow
    ? {
        textShadowColor: theme['c-primary-dark-300-alpha-800'],
        textShadowOffset: { width: 0.2, height: 0.2 },
        textShadowRadius: 2,
      }
    : undefined

  return (
    <Animated.View style={{ ...styles.line, opacity }} onLayout={handleLayout}>
      <Animated.Text
        style={[
          styles.lineText,
          shadowStyle,
          {
            fontSize: mainFontSize,
            color: mainColor as unknown as ColorValue,
            transform: [{ scale: mainScale }],
          },
        ]}
        textBreakStrategy="simple"
      >{text}</Animated.Text>
      {
        extendedLyrics.map((line, i) => (
          <Animated.Text
            key={i}
            style={[
              styles.extLineText,
              shadowStyle,
              {
                fontSize: extFontSize,
                color: theme['c-300'],
                transform: [{ scale: extScale }],
              },
            ]}
            numberOfLines={1}
            textBreakStrategy="simple"
          >{line}</Animated.Text>
        ))
      }
    </Animated.View>
  )
})

const getLineState = (index: number, activeLine: number, visibleBefore: number, visibleAfter: number): LineState => {
  if (index == activeLine) return 2
  if (index >= activeLine - visibleBefore && index <= activeLine + visibleAfter) return 1
  return 0
}

interface Props {
  lines?: Line[]
  activeLine?: number
  emptyText?: string
  mode?: 'full' | 'single-line' | 'off'
  fontScale?: number
}

/**
 * 车机/K歌播放页歌词：支持多行、单行（当前句 + 下一句）、关闭三种模式；
 * 可通过 props 传入外部歌词（手机蓝牙音乐）与字号倍率
 */
export default memo(({ lines: customLines, activeLine: customActiveLine, emptyText, mode: customMode, fontScale = 1 }: Props = {}) => {
  const ownLines = useLrcSet()
  const { line } = useLrcPlay()
  const lines = customLines ?? ownLines
  const settingLyricMode = useSettingValue('car.lyricMode')
  const drivingMode = useSettingValue('car.drivingMode')
  // 驾驶专注模式下强制精简为单行歌词，减少行车时的视觉干扰
  const lyricMode = customMode ?? (drivingMode && settingLyricMode == 'full' ? 'single-line' : settingLyricMode)
  const theme = useTheme()
  const t = useI18n()

  const heightsRef = useRef(new Map<number, number>())
  const translateY = useRef(new Animated.Value(0)).current
  const animRef = useRef<Animated.CompositeAnimation | null>(null)
  const prevLinesRef = useRef<Line[]>(lines)
  const lyricKeyRef = useRef(0)
  // 歌词内容变化时更换行 key，避免复用上一首歌的动画状态
  if (prevLinesRef.current !== lines) {
    prevLinesRef.current = lines
    lyricKeyRef.current += 1
    heightsRef.current.clear()
  }
  const lyricKey = lyricKeyRef.current

  const activeLine = lines.length
    ? (customActiveLine != null
        ? Math.max(0, Math.min(customActiveLine, lines.length - 1))
        : (line < 0 ? 0 : Math.min(line, lines.length - 1)))
    : 0
  const visibleBefore = lyricMode == 'single-line' ? 0 : FULL_BEFORE
  const visibleAfter = lyricMode == 'single-line' ? 1 : FULL_AFTER
  const from = lines.length ? Math.max(activeLine - visibleBefore - BUFFER_LINES, 0) : 0
  const to = lines.length ? Math.min(activeLine + visibleAfter + BUFFER_LINES, lines.length - 1) : -1
  const [containerHeight, setContainerHeight] = useState(0)
  const [, setLayoutVersion] = useState(0)

  const handleContainerLayout = useCallback(({ nativeEvent }: LayoutChangeEvent) => {
    const height = nativeEvent.layout.height
    setContainerHeight(prev => prev === height ? prev : height)
  }, [])

  const handleLineLayout = useCallback((index: number, height: number) => {
    if (heightsRef.current.get(index) === height) return
    heightsRef.current.set(index, height)
    setLayoutVersion(v => v + 1)
  }, [])

  // 计算让当前句垂直居中所需的位移
  let activeTop: number | null = 0
  let activeHeight: number | null = null
  if (lines.length && containerHeight > 0) {
    for (let i = from; i < activeLine; i++) {
      const height = heightsRef.current.get(i)
      if (height == null) {
        activeTop = null
        break
      }
      activeTop += height
    }
    const height = heightsRef.current.get(activeLine)
    activeHeight = height ?? null
  }
  const targetOffset = activeTop != null && activeHeight != null
    ? containerHeight / 2 - (activeTop + activeHeight / 2)
    : null

  const prevWindowRef = useRef({ from, activeLine, lyricMode, lyricKey, offset: 0, hasOffset: false })

  useLayoutEffect(() => {
    const prev = prevWindowRef.current
    if (targetOffset == null) {
      prevWindowRef.current = { ...prev, from, activeLine, lyricMode, lyricKey }
      return
    }
    const isNewLyric = lyricKey != prev.lyricKey || lyricMode != prev.lyricMode
    if (isNewLyric) {
      animRef.current?.stop()
      animRef.current = null
      translateY.stopAnimation()
      translateY.setValue(targetOffset)
      prevWindowRef.current = { from, activeLine, lyricMode, lyricKey, offset: targetOffset, hasOffset: true }
      return
    }
    if (activeLine === prev.activeLine) {
      if (!prev.hasOffset || Math.abs(targetOffset - prev.offset) >= 0.5) {
        animRef.current?.stop()
        animRef.current = null
        translateY.stopAnimation()
        translateY.setValue(targetOffset)
      }
      prevWindowRef.current = { from, activeLine, lyricMode, lyricKey, offset: targetOffset, hasOffset: true }
      return
    }
    // 顺序切句时从新句原来的屏幕位置滚动到居中位置；跳转场景直接定位
    const isSequential = activeLine === prev.activeLine + 1 || activeLine === prev.activeLine - 1
    const sumHeights = (start: number, end: number): number | null => {
      let total = 0
      for (let i = start; i < end; i++) {
        const height = heightsRef.current.get(i)
        if (height == null) return null
        total += height
      }
      return total
    }
    let startOffset = targetOffset
    if (isSequential && prev.hasOffset) {
      const oldTop = sumHeights(prev.from, activeLine)
      const newTop = sumHeights(from, activeLine)
      if (oldTop != null && newTop != null) startOffset = prev.offset + oldTop - newTop
    }
    animRef.current?.stop()
    translateY.stopAnimation()
    if (Math.abs(startOffset - targetOffset) < 0.5) {
      translateY.setValue(targetOffset)
      prevWindowRef.current = { from, activeLine, lyricMode, lyricKey, offset: targetOffset, hasOffset: true }
      return
    }
    translateY.setValue(startOffset)
    const animation = Animated.timing(translateY, {
      toValue: targetOffset,
      duration: SHIFT_DURATION,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    })
    animRef.current = animation
    animation.start(() => {
      if (animRef.current === animation) animRef.current = null
    })
    prevWindowRef.current = { from, activeLine, lyricMode, lyricKey, offset: targetOffset, hasOffset: true }
  }, [targetOffset, activeLine, from, lyricMode, lyricKey, translateY])

  useEffect(() => {
    return () => {
      animRef.current?.stop()
      translateY.stopAnimation()
    }
  }, [translateY])

  if (lyricMode == 'off') return null

  if (!lines.length) {
    return (
      <View style={styles.empty}>
        <Text size={22} color={theme['c-350']}>{emptyText ?? t('play_detail_no_lyric')}</Text>
      </View>
    )
  }

  const items: React.ReactNode[] = []
  for (let index = from; index <= to; index++) {
    const item = lines[index]
    if (!item) continue
    items.push(
      <CarLyricLine
        key={`${lyricKey}_${index}`}
        index={index}
        text={item.text}
        extendedLyrics={item.extendedLyrics}
        state={getLineState(index, activeLine, visibleBefore, visibleAfter)}
        fontScale={fontScale}
        onLayout={handleLineLayout}
      />,
    )
  }

  return (
    <View style={styles.container} onLayout={handleContainerLayout}>
      <Animated.View style={{ ...styles.content, transform: [{ translateY }] }}>
        {items}
      </Animated.View>
    </View>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 24,
    overflow: 'hidden',
  },
  content: {
    width: '100%',
    alignItems: 'center',
  },
  empty: {
    flex: 1,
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
  extLineText: {
    textAlign: 'center',
  },
})
