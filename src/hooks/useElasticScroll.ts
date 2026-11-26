import { useEffect, useRef } from 'react'

export interface UseElasticScrollOptions {
  /** Maximum subtle elastic displacement in px (default: 7, range 5-8px) */
  maxOffset?: number
  /** Return spring duration in ms (default: 360) */
  springDurationMs?: number
  /** Disable elastic scroll dynamically if needed */
  disabled?: boolean
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Reusable Xiaomi HyperOS / MIUI-inspired subtle boundary elastic scroll hook.
 * Applies GPU-only translate3d() strictly to the inner content wrapper, never to the container or root,
 * ensuring sticky/fixed elements and nested independent scroll regions never break.
 */
export function useElasticScroll<
  TContainer extends HTMLElement = HTMLDivElement,
  TContent extends HTMLElement = HTMLDivElement
>(options: UseElasticScrollOptions = {}) {
  const { maxOffset = 7, springDurationMs = 360, disabled = false } = options
  const containerRef = useRef<TContainer | null>(null)
  const contentRef = useRef<TContent | null>(null)

  useEffect(() => {
    if (disabled) return
    const container = containerRef.current
    const content = contentRef.current
    if (!container || !content) return

    let currentOffset = 0
    let rafId: number | null = null
    let wheelResetTimer: number | null = null
    let touchActive = false
    let touchStartY = 0
    let pullingDirection: 'top' | 'bottom' | null = null

    const setTransform = (offsetPx: number, animate: boolean) => {
      currentOffset = offsetPx
      if (rafId !== null) cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(() => {
        if (!content) return
        if (animate) {
          content.classList.remove('elastic-scroll-content--dragging')
          content.classList.add('elastic-scroll-content--spring')
          content.style.transitionDuration = `${springDurationMs}ms`
        } else {
          content.classList.remove('elastic-scroll-content--spring')
          content.classList.add('elastic-scroll-content--dragging')
        }
        content.style.transform =
          offsetPx === 0 ? 'translate3d(0, 0, 0)' : `translate3d(0, ${offsetPx.toFixed(2)}px, 0)`
      })
    }

    const releaseSpring = () => {
      if (currentOffset !== 0) {
        setTransform(0, true)
      }
      pullingDirection = null
    }

    const isAtTop = () => container.scrollTop <= 0
    const isAtBottom = () =>
      container.scrollTop + container.clientHeight >= container.scrollHeight - 1
    const hasScrollableContent = () => container.scrollHeight > container.clientHeight + 2

    /** Check if a nested elastic container closer to the event target should own the scroll */
    const isOwnedByNestedElastic = (target: EventTarget | null): boolean => {
      let node = target as HTMLElement | null
      while (node && node !== container) {
        if (node.dataset?.elasticScroll === 'true') {
          if (node.scrollHeight > node.clientHeight + 2) {
            return true
          }
        }
        node = node.parentElement
      }
      return false
    }

    // ---- DESKTOP WHEEL BOUNDARY FEEDBACK ----
    const onWheel = (e: WheelEvent) => {
      if (prefersReducedMotion()) return
      if (Math.abs(e.deltaY) < 2) return
      if (isOwnedByNestedElastic(e.target)) return
      // Only trigger subtle boundary feedback if container actually scrolls or is at boundary
      if (!hasScrollableContent()) return

      const atTopPull = e.deltaY < 0 && isAtTop()
      const atBottomPull = e.deltaY > 0 && isAtBottom()

      if (!atTopPull && !atBottomPull) {
        if (currentOffset !== 0) releaseSpring()
        return
      }

      const direction = atTopPull ? 1 : -1
      const impulse = Math.min(Math.abs(e.deltaY) * 0.08, maxOffset)
      const damped = direction * maxOffset * Math.tanh((Math.abs(currentOffset) + impulse) / maxOffset)

      setTransform(damped, false)

      if (wheelResetTimer !== null) window.clearTimeout(wheelResetTimer)
      wheelResetTimer = window.setTimeout(() => {
        releaseSpring()
      }, 95)
    }

    // ---- MOBILE TOUCH ELASTIC PULL ----
    const onTouchStart = (e: TouchEvent) => {
      if (prefersReducedMotion() || e.touches.length !== 1) return
      if (isOwnedByNestedElastic(e.target)) return
      touchActive = true
      touchStartY = e.touches[0].clientY
      pullingDirection = null
    }

    const onTouchMove = (e: TouchEvent) => {
      if (!touchActive || prefersReducedMotion() || e.touches.length !== 1) return
      if (!hasScrollableContent()) return

      const deltaY = e.touches[0].clientY - touchStartY

      if (deltaY > 0 && isAtTop()) {
        pullingDirection = 'top'
        const offset = maxOffset * Math.tanh(deltaY / 90)
        setTransform(offset, false)
      } else if (deltaY < 0 && isAtBottom()) {
        pullingDirection = 'bottom'
        const offset = -maxOffset * Math.tanh(Math.abs(deltaY) / 90)
        setTransform(offset, false)
      } else if (pullingDirection !== null) {
        releaseSpring()
      }
    }

    const onTouchEnd = () => {
      if (!touchActive) return
      touchActive = false
      releaseSpring()
    }

    container.addEventListener('wheel', onWheel, { passive: true })
    container.addEventListener('touchstart', onTouchStart, { passive: true })
    container.addEventListener('touchmove', onTouchMove, { passive: true })
    container.addEventListener('touchend', onTouchEnd, { passive: true })
    container.addEventListener('touchcancel', onTouchEnd, { passive: true })

    return () => {
      container.removeEventListener('wheel', onWheel)
      container.removeEventListener('touchstart', onTouchStart)
      container.removeEventListener('touchmove', onTouchMove)
      container.removeEventListener('touchend', onTouchEnd)
      container.removeEventListener('touchcancel', onTouchEnd)
      if (rafId !== null) cancelAnimationFrame(rafId)
      if (wheelResetTimer !== null) window.clearTimeout(wheelResetTimer)
    }
  }, [maxOffset, springDurationMs, disabled])

  return { containerRef, contentRef }
}
