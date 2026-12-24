import { createContext } from 'react'

export interface TvScrollRect {
  x: number
  y: number
  width: number
  height: number
}

export interface TvScrollTarget {
  rect: TvScrollRect | null
  horizontal: boolean
  /**
   * 按方向滚动指定距离，若已经无法继续滚动则返回 false
   */
  scrollBy: (delta: number) => boolean
}

export const TvScrollContext = createContext<TvScrollTarget | null>(null)

type ScrollShiftListener = (target: TvScrollTarget, dx: number, dy: number) => void

const targets = new Set<TvScrollTarget>()
const shiftListeners = new Set<ScrollShiftListener>()

export const registerTvScrollTarget = (target: TvScrollTarget) => {
  targets.add(target)
  return () => {
    targets.delete(target)
  }
}

export const registerTvScrollShiftListener = (listener: ScrollShiftListener) => {
  shiftListeners.add(listener)
  return () => {
    shiftListeners.delete(listener)
  }
}

/**
 * 滚动时直接平移该容器内焦点元素的坐标，避免频繁调用原生测量
 */
export const notifyTvScrollShift = (target: TvScrollTarget, dx: number, dy: number) => {
  if (!dx && !dy) return
  for (const listener of shiftListeners) listener(target, dx, dy)
}

/**
 * 焦点到达滚动容器边缘时，滚动当前焦点所在的最内层滚动容器
 */
export const scrollForTvDirection = (
  direction: 'up' | 'down' | 'left' | 'right',
  rect: TvScrollRect,
  preferredTarget?: TvScrollTarget | null,
): boolean => {
  const isHorizontal = direction === 'left' || direction === 'right'
  const cx = rect.x + rect.width / 2
  const cy = rect.y + rect.height / 2
  let best: TvScrollTarget | null = null
  if (preferredTarget) {
    if (preferredTarget.rect && preferredTarget.horizontal === isHorizontal) {
      best = preferredTarget
    }
  } else {
    let bestArea = Number.POSITIVE_INFINITY
    for (const target of targets) {
      // 只考虑与当前移动方向一致的滚动容器，避免被内层横向容器挡住
      if (target.horizontal !== isHorizontal) continue
      const tr = target.rect
      if (!tr) continue
      const overlapW = Math.min(rect.x + rect.width, tr.x + tr.width) - Math.max(rect.x, tr.x)
      const overlapH = Math.min(rect.y + rect.height, tr.y + tr.height) - Math.max(rect.y, tr.y)
      const insideCenter = cx >= tr.x && cx <= tr.x + tr.width && cy >= tr.y && cy <= tr.y + tr.height
      if (!insideCenter && (overlapW <= 0 || overlapH <= 0)) continue
      const area = tr.width * tr.height
      if (area < bestArea) {
        bestArea = area
        best = target
      }
    }
  }
  if (!best?.rect) return false
  const viewport = isHorizontal ? best.rect.width : best.rect.height
  const step = Math.max(180, Math.round(viewport * 0.55))
  const delta = direction === 'down' || direction === 'right' ? step : -step
  return best.scrollBy(delta)
}
