import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { Dimensions, type View } from 'react-native'
import { onTvKey, setRemoteKeyEnabled, type TvKey } from '@/utils/nativeModules/tv'
import { registerTvScrollShiftListener, scrollForTvDirection, type TvScrollTarget } from './tvScrollRegistry'

interface FocusRect {
  x: number
  y: number
  width: number
  height: number
}

type ViewNode = React.ElementRef<typeof View>

interface FocusableItem {
  id: string
  ref: React.RefObject<ViewNode>
  onPress: () => void
  rect: FocusRect | null
  scrollTarget?: TvScrollTarget | null
}

type Direction = 'up' | 'down' | 'left' | 'right'

class FocusManager {
  private readonly items = new Map<string, FocusableItem>()
  private focusedId: string | null = null
  private readonly listeners = new Map<string, Set<() => void>>()
  private defaultId: string | null
  readonly priority: number
  readonly acceptTouchables: boolean

  constructor(defaultId: string | null, priority = 0, acceptTouchables = false) {
    this.defaultId = defaultId
    this.priority = priority
    this.acceptTouchables = acceptTouchables
  }

  subscribe = (id: string, listener: () => void) => {
    let listeners = this.listeners.get(id)
    if (!listeners) {
      listeners = new Set()
      this.listeners.set(id, listeners)
    }
    const set = listeners
    set.add(listener)
    return () => {
      set.delete(listener)
      if (!set.size) this.listeners.delete(id)
    }
  }

  getFocusedId = () => this.focusedId

  private emit(prevId: string | null, nextId: string | null) {
    const ids = [prevId, nextId]
    for (const id of ids) {
      if (!id) continue
      const listeners = this.listeners.get(id)
      if (!listeners) continue
      for (const listener of listeners) listener()
    }
  }

  setFocused(id: string | null) {
    if (id === this.focusedId) return
    const prevId = this.focusedId
    this.focusedId = id
    this.emit(prevId, id)
  }

  setDefault(id: string | null) {
    this.defaultId = id
    if (this.focusedId == null && id && this.items.has(id)) this.setFocused(id)
  }

  register(item: FocusableItem) {
    this.items.set(item.id, item)
    if (this.focusedId == null) {
      if (this.defaultId == null || this.defaultId === item.id) this.setFocused(item.id)
    }
    requestAnimationFrame(() => {
      this.measureItem(item)
    })
    return () => {
      this.items.delete(item.id)
      if (this.focusedId === item.id) {
        const first = this.items.keys().next().value
        this.setFocused(first ?? null)
      }
    }
  }

  ensureFocus() {
    if (this.focusedId != null && this.items.has(this.focusedId)) return
    if (this.defaultId && this.items.has(this.defaultId)) {
      this.setFocused(this.defaultId)
      return
    }
    const first = this.items.keys().next().value
    if (first) this.setFocused(first)
  }

  private measureItem(item: FocusableItem) {
    const node = item.ref.current
    if (!node || typeof node.measureInWindow != 'function') return
    try {
      node.measureInWindow((x, y, width, height) => {
        if (width > 0 && height > 0) item.rect = { x, y, width, height }
      })
    } catch {}
  }

  refreshItem(id: string) {
    const item = this.items.get(id)
    if (item) this.measureItem(item)
  }

  refreshRects() {
    for (const item of this.items.values()) this.measureItem(item)
  }

  focusFirst() {
    for (const item of this.items.values()) {
      if (item.id === this.defaultId && item.rect) {
        this.setFocused(item.id)
        return
      }
    }
    const first = this.items.keys().next().value
    if (first) this.setFocused(first)
  }

  handleKey(key: TvKey) {
    if (!this.items.size) return
    if (key === 'center') {
      const item = this.focusedId ? this.items.get(this.focusedId) : null
      item?.onPress()
      return
    }
    if (key === 'menu') return
    this.moveFocus(key)
  }

  private findCandidate(
    current: FocusableItem,
    cur: FocusRect,
    direction: Direction,
    sameTarget: TvScrollTarget | null,
  ): string | null {
    const curCx = cur.x + cur.width / 2
    const curCy = cur.y + cur.height / 2
    let bestId: string | null = null
    let bestScore = Number.POSITIVE_INFINITY

    for (const item of this.items.values()) {
      if (item.id === current.id || !item.rect) continue
      if (sameTarget && item.scrollTarget !== sameTarget) continue
      const rect = item.rect
      const cx = rect.x + rect.width / 2
      const cy = rect.y + rect.height / 2
      // 过滤屏幕外元素，避免焦点跳到需滚动才能看到的内容
      if (this.acceptTouchables) {
        const sr = item.scrollTarget?.rect
        if (sr) {
          if (cx < sr.x || cx > sr.x + sr.width || cy < sr.y || cy > sr.y + sr.height) continue
        } else {
          const win = Dimensions.get('window')
          if (cx < 0 || cx > win.width || cy < 0 || cy > win.height) continue
        }
      }
      const dx = cx - curCx
      const dy = cy - curCy
      let primary = 0
      let secondary = 0
      switch (direction) {
        case 'left':
          if (dx >= -4) continue
          primary = -dx
          secondary = Math.abs(dy)
          break
        case 'right':
          if (dx <= 4) continue
          primary = dx
          secondary = Math.abs(dy)
          break
        case 'up':
          if (dy >= -4) continue
          primary = -dy
          secondary = Math.abs(dx)
          break
        case 'down':
          if (dy <= 4) continue
          primary = dy
          secondary = Math.abs(dx)
          break
      }
      const overlapY = Math.min(cur.y + cur.height, rect.y + rect.height) - Math.max(cur.y, rect.y) > 0
      const overlapX = Math.min(cur.x + cur.width, rect.x + rect.width) - Math.max(cur.x, rect.x) > 0
      const axisOverlap = direction === 'left' || direction === 'right' ? overlapY : overlapX
      const score = primary + secondary * (axisOverlap ? 1.5 : 4)
      if (score < bestScore) {
        bestScore = score
        bestId = item.id
      }
    }
    return bestId
  }

  private moveFocus(direction: Direction) {
    const current = this.focusedId ? this.items.get(this.focusedId) : null
    if (!current?.rect) {
      this.refreshRects()
      this.focusFirst()
      return
    }
    const cur = current.rect
    const scrollTarget = current.scrollTarget ?? null
    if (this.acceptTouchables && scrollTarget) {
      // 优先在当前滚动容器内移动，避免跨区域跳到下方固定按钮导致列表无法翻页
      const inTarget = this.findCandidate(current, cur, direction, scrollTarget)
      if (inTarget) {
        this.setFocused(inTarget)
        return
      }
      const isHorizontal = direction === 'left' || direction === 'right'
      if (isHorizontal === scrollTarget.horizontal && scrollForTvDirection(direction, cur, scrollTarget)) {
        return
      }
    }
    const bestId = this.findCandidate(current, cur, direction, null)
    if (bestId) {
      this.setFocused(bestId)
      return
    }
    if (this.acceptTouchables) {
      scrollForTvDirection(direction, cur)
    }
  }

  shiftScrollRects(target: TvScrollTarget, dx: number, dy: number) {
    for (const item of this.items.values()) {
      if (item.scrollTarget !== target || !item.rect) continue
      item.rect = { x: item.rect.x + dx, y: item.rect.y + dy, width: item.rect.width, height: item.rect.height }
    }
  }
}

const FocusContext = createContext<FocusManager | null>(null)

const scopeStack: FocusManager[] = []
let globalKeyUnsubscribe: (() => void) | null = null

const getTopScope = (): FocusManager | null => {
  let top: FocusManager | null = null
  for (const manager of scopeStack) {
    if (top == null || manager.priority >= top.priority) top = manager
  }
  return top
}

const pushScope = (manager: FocusManager) => {
  scopeStack.push(manager)
  if (globalKeyUnsubscribe == null) {
    globalKeyUnsubscribe = onTvKey((key) => {
      getTopScope()?.handleKey(key)
    })
  }
  void setRemoteKeyEnabled(true)
}

const popScope = (manager: FocusManager) => {
  const index = scopeStack.indexOf(manager)
  if (index >= 0) scopeStack.splice(index, 1)
  if (!scopeStack.length) {
    globalKeyUnsubscribe?.()
    globalKeyUnsubscribe = null
    void setRemoteKeyEnabled(false)
  }
}

export const TvFocusScope = ({ children, defaultId, priority = 0, acceptTouchables = false }: {
  children: ReactNode
  defaultId?: string
  priority?: number
  acceptTouchables?: boolean
}) => {
  const managerRef = useRef<FocusManager | null>(null)
  if (managerRef.current == null) managerRef.current = new FocusManager(defaultId ?? null, priority, acceptTouchables)
  const manager = managerRef.current

  useEffect(() => {
    if (defaultId) manager.setDefault(defaultId)
  }, [manager, defaultId])

  useEffect(() => {
    pushScope(manager)
    const timer = setTimeout(() => {
      manager.ensureFocus()
      manager.refreshRects()
    }, 200)
    const removeRefresher = acceptTouchables
      ? registerTvScrollShiftListener((target, dx, dy) => {
        manager.shiftScrollRects(target, dx, dy)
      })
      : null
    return () => {
      clearTimeout(timer)
      removeRefresher?.()
      popScope(manager)
    }
  }, [manager, acceptTouchables])

  return (
    <FocusContext.Provider value={manager}>
      {children}
    </FocusContext.Provider>
  )
}

const useFocusRegistration = (
  manager: FocusManager | null,
  id: string,
  onPress: () => void,
  scrollTarget?: TvScrollTarget | null,
) => {
  const ref = useRef<ViewNode>(null)
  const onPressRef = useRef(onPress)
  onPressRef.current = onPress

  useEffect(() => {
    if (!manager) return
    return manager.register({
      id,
      ref,
      onPress: () => { onPressRef.current() },
      rect: null,
      scrollTarget,
    })
  }, [manager, id, scrollTarget])

  const subscribe = useCallback((listener: () => void) => {
    return manager ? manager.subscribe(id, listener) : () => {}
  }, [manager, id])
  const getSnapshot = useCallback(() => {
    return manager?.getFocusedId() === id
  }, [manager, id])
  const focused = useSyncExternalStore(subscribe, getSnapshot)

  const onLayout = useCallback(() => {
    manager?.refreshItem(id)
  }, [manager, id])

  const focus = useCallback(() => {
    manager?.setFocused(id)
  }, [manager, id])

  return { ref, focused, onLayout, focus }
}

export const useTvFocus = (id: string, onPress: () => void) => {
  const manager = useContext(FocusContext)
  return useFocusRegistration(manager, id, onPress)
}

/**
 * 普通移动端页面组件使用的焦点注册：仅当所在页面处于电视环境且未处于显式 TvFocusScope 内时生效
 */
export const useAutoTvFocus = (id: string, onPress: () => void, scrollTarget?: TvScrollTarget | null) => {
  const manager = useContext(FocusContext)
  return useFocusRegistration(manager != null && manager.acceptTouchables ? manager : null, id, onPress, scrollTarget)
}
