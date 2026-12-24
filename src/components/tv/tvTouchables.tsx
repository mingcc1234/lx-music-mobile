import { forwardRef, useCallback, useContext, useEffect, useId, useRef } from 'react'
import {
  FlatList as RNFlatList,
  Platform,
  Pressable as RNPressable,
  ScrollView as RNScrollView,
  StyleSheet,
  TouchableHighlight as RNTouchableHighlight,
  TouchableOpacity as RNTouchableOpacity,
  UIManager,
  findNodeHandle,
} from 'react-native'
import { useTheme } from '@/store/theme/hook'
import { isTvEnvironment } from '@/core/tv'
import { useAutoTvFocus } from './TvFocusScope'
import { TvScrollContext, notifyTvScrollShift, registerTvScrollTarget, type TvScrollTarget } from './tvScrollRegistry'

type AnyTouchableProps = Record<string, any> & {
  children?: React.ReactNode
  style?: any
  disabled?: boolean
  onPress?: (...args: any[]) => void
  onLayout?: (event: any) => void
}

const createTvTouchable = (Original: React.ComponentType<any>, name: string) => {
  const Wrapped = forwardRef<any, AnyTouchableProps>((props, forwardedRef) => {
    const theme = useTheme()
    const scrollTarget = useContext(TvScrollContext)
    const id = 'tv-auto-' + useId()
    const { ref, focused, onLayout } = useAutoTvFocus(id, () => {
      if (props.disabled === true) return
      props.onPress?.({
        nativeEvent: { locationX: 0, locationY: 0, pageX: 0, pageY: 0 },
      })
    }, scrollTarget)
    const setRef = useCallback((node: any) => {
      ;(ref as React.MutableRefObject<any>).current = node
      if (typeof forwardedRef === 'function') forwardedRef(node)
      else if (forwardedRef) forwardedRef.current = node
    }, [forwardedRef, ref])
    const flatStyle = StyleSheet.flatten(props.style) as Record<string, any> | undefined
    const hasTransform = flatStyle?.transform != null
    const focusStyle = focused
      ? (hasTransform
          ? { opacity: 0.78 }
          : {
              opacity: 0.92,
              transform: [{ scale: 1.045 }],
              ...(Platform.OS === 'android'
                ? {
                    elevation: 8,
                    shadowColor: theme['c-primary'],
                  }
                : {}),
            })
      : null

    return (
      <Original
        {...props}
        ref={setRef}
        onLayout={(event: any) => {
          onLayout()
          props.onLayout?.(event)
        }}
        style={focusStyle ? [props.style, focusStyle] : props.style}
      />
    )
  })
  Wrapped.displayName = `Tv${name}`
  return Wrapped
}

export const TouchableOpacity = createTvTouchable(RNTouchableOpacity, 'TouchableOpacity')
export const TouchableHighlight = createTvTouchable(RNTouchableHighlight, 'TouchableHighlight')
export const Pressable = createTvTouchable(RNPressable, 'Pressable')

const useNodeRef = (forwardedRef: any) => {
  const innerRef = useRef<any>(null)
  const setRef = useCallback((node: any) => {
    innerRef.current = node
    if (typeof forwardedRef === 'function') forwardedRef(node)
    else if (forwardedRef) forwardedRef.current = node
  }, [forwardedRef])
  return { innerRef, setRef }
}

const measureViaUIManager = (node: any, target: TvScrollTarget) => {
  const handle = findNodeHandle(node as Parameters<typeof findNodeHandle>[0])
  if (!handle) return false
  try {
    UIManager.measure(handle, (x, y, width, height, pageX, pageY) => {
      if (width <= 0 || height <= 0) return
      target.rect = { x: pageX, y: pageY, width, height }
    })
    return true
  } catch {
    return false
  }
}

/**
 * 兼容 ScrollView / FlatList 的节点结构，优先使用 measureInWindow 获取容器在屏幕上的位置
 */
const measureNodeRect = (node: any, target: TvScrollTarget, depth = 0): boolean => {
  if (!node || depth > 3) return false
  if (typeof node.measureInWindow === 'function') {
    try {
      node.measureInWindow((x: number, y: number, width: number, height: number) => {
        if (width <= 0 || height <= 0) return
        target.rect = { x, y, width, height }
      })
      return true
    } catch {}
  }
  if (typeof node.getNativeScrollRef === 'function') {
    const inner = node.getNativeScrollRef()
    if (inner && inner !== node && measureNodeRect(inner, target, depth + 1)) return true
  }
  if (typeof node.getScrollResponder === 'function') {
    const responder = node.getScrollResponder()
    if (responder && responder !== node && measureNodeRect(responder, target, depth + 1)) return true
  }
  return measureViaUIManager(node, target)
}

const createTvScrollable = (Original: React.ComponentType<any>, name: string) => {
  const Wrapped = forwardRef<any, Record<string, any>>((props, forwardedRef) => {
    const { innerRef, setRef } = useNodeRef(forwardedRef)
    const offsetRef = useRef({ x: 0, y: 0 })
    const metricsRef = useRef({ contentWidth: 0, contentHeight: 0, layoutWidth: 0, layoutHeight: 0 })
    const targetRef = useRef<TvScrollTarget>({
      rect: null,
      horizontal: !!props.horizontal,
      scrollBy: (delta: number) => {
        const node = innerRef.current
        if (!node) return false
        const horizontal = targetRef.current.horizontal
        const offset = offsetRef.current
        const metrics = metricsRef.current
        const content = horizontal ? metrics.contentWidth : metrics.contentHeight
        const layout = horizontal ? metrics.layoutWidth : metrics.layoutHeight
        let next = (horizontal ? offset.x : offset.y) + delta
        if (layout > 0 && content > 0) {
          const max = Math.max(0, content - layout)
          next = Math.min(max, Math.max(0, next))
        } else {
          next = Math.max(0, next)
        }
        if (Math.abs(next - (horizontal ? offset.x : offset.y)) < 1) return false
        try {
          if (typeof node.scrollToOffset == 'function') {
            node.scrollToOffset({ offset: next, animated: true })
          } else if (typeof node.scrollTo == 'function') {
            node.scrollTo(horizontal
              ? { x: next, y: offset.y, animated: true }
              : { x: offset.x, y: next, animated: true })
          } else {
            return false
          }
        } catch {
          return false
        }
        return true
      },
    })
    targetRef.current.horizontal = !!props.horizontal
    const updateRect = useCallback(() => {
      measureNodeRect(innerRef.current, targetRef.current)
    }, [innerRef])

    useEffect(() => {
      if (!isTvEnvironment()) return
      const unregister = registerTvScrollTarget(targetRef.current)
      const timer = setTimeout(updateRect, 150)
      const retryTimer = setTimeout(updateRect, 600)
      return () => {
        clearTimeout(timer)
        clearTimeout(retryTimer)
        unregister()
      }
    }, [updateRect])

    const isTv = isTvEnvironment()
    const handleScroll = (event: any) => {
      const offset = event?.nativeEvent?.contentOffset
      if (offset) {
        const x = offset.x ?? 0
        const y = offset.y ?? 0
        const dx = x - offsetRef.current.x
        const dy = y - offsetRef.current.y
        offsetRef.current.x = x
        offsetRef.current.y = y
        if (isTv) notifyTvScrollShift(targetRef.current, -dx, -dy)
      }
      const contentSize = event?.nativeEvent?.contentSize
      if (contentSize) {
        metricsRef.current.contentWidth = contentSize.width ?? 0
        metricsRef.current.contentHeight = contentSize.height ?? 0
      }
      const layoutMeasurement = event?.nativeEvent?.layoutMeasurement
      if (layoutMeasurement) {
        metricsRef.current.layoutWidth = layoutMeasurement.width ?? 0
        metricsRef.current.layoutHeight = layoutMeasurement.height ?? 0
      }
      props.onScroll?.(event)
    }
    const handleLayout = (event: any) => {
      const layout = event?.nativeEvent?.layout
      if (layout) {
        metricsRef.current.layoutWidth = layout.width ?? 0
        metricsRef.current.layoutHeight = layout.height ?? 0
      }
      props.onLayout?.(event)
      setTimeout(updateRect, 0)
    }
    const handleContentSizeChange = (width: number, height: number) => {
      metricsRef.current.contentWidth = width ?? 0
      metricsRef.current.contentHeight = height ?? 0
      props.onContentSizeChange?.(width, height)
    }

    return (
      <TvScrollContext.Provider value={targetRef.current}>
        <Original
          {...props}
          ref={setRef}
          onScroll={isTv ? handleScroll : props.onScroll}
          scrollEventThrottle={isTv ? (props.scrollEventThrottle ?? 16) : props.scrollEventThrottle}
          onLayout={isTv ? handleLayout : props.onLayout}
          onContentSizeChange={isTv ? handleContentSizeChange : props.onContentSizeChange}
        />
      </TvScrollContext.Provider>
    )
  })
  Wrapped.displayName = `Tv${name}`
  return Wrapped
}

export const ScrollView = createTvScrollable(RNScrollView, 'ScrollView')
export const FlatList = createTvScrollable(RNFlatList, 'FlatList') as unknown as typeof RNFlatList
