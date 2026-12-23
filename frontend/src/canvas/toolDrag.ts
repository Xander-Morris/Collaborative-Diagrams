import type { PointerEvent as ReactPointerEvent } from 'react'
import { flushSync } from 'react-dom'
import type { Point } from './geometry'
import type { DraggableTool } from './tools'

/** A tool on its way from the toolbar to the canvas, and where on the screen the drag began. */
export type ToolDrag = { tool: DraggableTool; start: Point }

/** Moving less than this is still a click. */
const THRESHOLD = 5

/** Makes a `pointerdown` handler that calls `onStart` once the press turns into a drag. */
export function dragStarter(onStart: (start: Point) => void) {
  return (down: ReactPointerEvent) => {
    if (down.button !== 0 || !down.isPrimary) return
    const { clientX, clientY } = down
    const waiting = new AbortController()
    const { signal } = waiting
    const onMove = (move: PointerEvent) => {
      if (Math.hypot(move.clientX - clientX, move.clientY - clientY) < THRESHOLD) return
      waiting.abort()
      // Renders right away, so ToolGhost is listening before the pointer can be released.
      flushSync(() => onStart({ x: move.clientX, y: move.clientY }))
    }
    window.addEventListener('pointermove', onMove, { signal })
    window.addEventListener('pointerup', () => waiting.abort(), { signal })
    window.addEventListener('pointercancel', () => waiting.abort(), { signal })
  }
}
