import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { View } from 'react-native'
import { onTvKey, setRemoteKeyEnabled, type TvKey } from '@/utils/nativeModules/tv'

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
}

type Direction = 'up' | 'down' | 'left' | 'right'

class FocusManager {
  private readonly items = new Map<string, FocusableItem>()
  private focusedId: string | null = null
  private readonly listeners = new Set<() => void>()
  private measuring = false
  private defaultId: string | null

  constructor(defaultId: string | null) {
    this.defaultId = defaultId
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getFocusedId = () => this.focusedId

  private emit() {
    for (const listener of this.listeners) listener()
  }

  setFocused(id: string | null) {
    if (id === this.focusedId) return
    this.focusedId = id
    this.emit()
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

  private measureItem(item: FocusableItem) {
    const node = item.ref.current
    if (!node || typeof node.measureInWindow != 'function') return
    try {
      node.measureInWindow((x, y, width, height) => {
        if (width > 0 && height > 0) item.rect = { x, y, width, height }
      })
    } catch {}
  }

  refreshRects() {
    for (const item of this.items.values()) this.measureItem(item)
  }

  private async measureAll(): Promise<void> {
    const tasks: Array<Promise<void>> = []
    for (const item of this.items.values()) {
      const node = item.ref.current
      if (!node || typeof node.measureInWindow != 'function') continue
      tasks.push(new Promise<void>((resolve) => {
        let settled = false
        const done = () => {
          if (settled) return
          settled = true
          resolve()
        }
        const timer = setTimeout(done, 60)
        try {
          node.measureInWindow((x, y, width, height) => {
            clearTimeout(timer)
            if (width > 0 && height > 0) item.rect = { x, y, width, height }
            done()
          })
        } catch {
          clearTimeout(timer)
          done()
        }
      }))
    }
    await Promise.all(tasks)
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
    if (this.measuring) return
    this.measuring = true
    void this.measureAll().then(() => {
      this.measuring = false
      this.moveFocus(key)
    }).catch(() => {
      this.measuring = false
    })
  }

  private moveFocus(direction: Direction) {
    const current = this.focusedId ? this.items.get(this.focusedId) : null
    if (!current?.rect) {
      this.refreshRects()
      this.focusFirst()
      return
    }
    const cur = current.rect
    const curCx = cur.x + cur.width / 2
    const curCy = cur.y + cur.height / 2
    let bestId: string | null = null
    let bestScore = Number.POSITIVE_INFINITY

    for (const item of this.items.values()) {
      if (item.id === current.id || !item.rect) continue
      const rect = item.rect
      const cx = rect.x + rect.width / 2
      const cy = rect.y + rect.height / 2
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
    if (bestId) this.setFocused(bestId)
  }
}

const FocusContext = createContext<FocusManager | null>(null)

const scopeStack: FocusManager[] = []
let globalKeyUnsubscribe: (() => void) | null = null

const pushScope = (manager: FocusManager) => {
  scopeStack.push(manager)
  if (globalKeyUnsubscribe == null) {
    globalKeyUnsubscribe = onTvKey((key) => {
      const top = scopeStack[scopeStack.length - 1]
      top?.handleKey(key)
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

export const TvFocusScope = ({ children, defaultId }: {
  children: ReactNode
  defaultId?: string
}) => {
  const managerRef = useRef<FocusManager | null>(null)
  if (managerRef.current == null) managerRef.current = new FocusManager(defaultId ?? null)
  const manager = managerRef.current

  useEffect(() => {
    if (defaultId) manager.setDefault(defaultId)
  }, [manager, defaultId])

  useEffect(() => {
    pushScope(manager)
    const timer = setTimeout(() => {
      manager.refreshRects()
    }, 200)
    return () => {
      clearTimeout(timer)
      popScope(manager)
    }
  }, [manager])

  return (
    <FocusContext.Provider value={manager}>
      {children}
    </FocusContext.Provider>
  )
}

export const useTvFocus = (id: string, onPress: () => void) => {
  const manager = useContext(FocusContext)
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
    })
  }, [manager, id])

  const focused = useSyncExternalStore(
    manager ? manager.subscribe : () => () => {},
    () => manager?.getFocusedId() === id,
  )

  const onLayout = useCallback(() => {
    manager?.refreshRects()
  }, [manager])

  const focus = useCallback(() => {
    manager?.setFocused(id)
  }, [manager, id])

  return { ref, focused, onLayout, focus }
}
