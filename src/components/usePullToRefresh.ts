import { useEffect, useRef, useState } from 'react'
import {
  PULL_HOLD_PX,
  pullGestureMove,
  pullReady,
  shouldArmPull,
} from '../lib/pullToRefresh'

const SCROLLER = 'main.content'

export function usePullToRefresh({
  enabled,
  onRefresh,
}: {
  enabled: boolean
  onRefresh: () => Promise<void>
}) {
  const [offset, setOffset] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const refreshingRef = useRef(false)
  const onRefreshRef = useRef(onRefresh)
  onRefreshRef.current = onRefresh

  useEffect(() => {
    if (!enabled) return
    const scroller = document.querySelector(SCROLLER)
    if (!(scroller instanceof HTMLElement)) return

    let tracking = false
    let startX = 0
    let startY = 0
    let offsetNow = 0

    const paint = (next: number) => {
      offsetNow = next
      setOffset(next)
    }

    const onStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) return
      if (
        !shouldArmPull({
          scrollTop: scroller.scrollTop,
          refreshing: refreshingRef.current,
          target: event.target,
        })
      ) {
        tracking = false
        return
      }
      tracking = true
      startX = event.touches[0].clientX
      startY = event.touches[0].clientY
      paint(0)
    }

    const onMove = (event: TouchEvent) => {
      if (!tracking || event.touches.length !== 1) return
      const next = pullGestureMove({
        tracking,
        scrollTop: scroller.scrollTop,
        deltaX: event.touches[0].clientX - startX,
        deltaY: event.touches[0].clientY - startY,
      })
      tracking = next.tracking
      paint(next.offset)
      if (next.blockScroll && event.cancelable) event.preventDefault()
    }

    const onEnd = () => {
      const commit = tracking && pullReady(offsetNow) && !refreshingRef.current
      tracking = false
      if (!commit) {
        paint(0)
        return
      }
      refreshingRef.current = true
      setRefreshing(true)
      paint(PULL_HOLD_PX)
      void onRefreshRef.current().finally(() => {
        refreshingRef.current = false
        setRefreshing(false)
        paint(0)
      })
    }

    const onCancel = () => {
      tracking = false
      if (!refreshingRef.current) paint(0)
    }

    scroller.addEventListener('touchstart', onStart, { passive: true })
    scroller.addEventListener('touchmove', onMove, { passive: false })
    scroller.addEventListener('touchend', onEnd)
    scroller.addEventListener('touchcancel', onCancel)
    return () => {
      scroller.removeEventListener('touchstart', onStart)
      scroller.removeEventListener('touchmove', onMove)
      scroller.removeEventListener('touchend', onEnd)
      scroller.removeEventListener('touchcancel', onCancel)
      if (!refreshingRef.current) setOffset(0)
    }
  }, [enabled])

  const shown = refreshing ? Math.max(offset, PULL_HOLD_PX) : offset
  return {
    offset: shown,
    refreshing,
    pulling: shown > 0 && !refreshing,
    ready: !refreshing && pullReady(shown),
  }
}
