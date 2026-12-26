import { useEffectEvent, useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useReactFlowStoreApi, useViewport, type ReactFlowState } from '@xyflow/react'
import { MoveUpRight } from 'lucide-react'
import type { Point } from '../../canvas/geometry'
import { shapeInfo, shapePath, type PlaceableShape } from '../../canvas/shapes'
import type { ToolDrag } from '../../canvas/toolDrag'
import type { DraggableTool } from '../../canvas/tools'

/** `target` is what the tool was dropped on, or null when the drag was cancelled. */
export type OnDrop = (
  tool: DraggableTool,
  target: Element | null,
  point: Point,
  /** Starts a connector as if the shape had been clicked with the connector tool. */
  startConnector: ReactFlowState['updateConnectionClickStart']
) => void

/** Follows the pointer, showing what will land on the canvas at its real size. */
export function ToolGhost({ tool, start, onEnd }: ToolDrag & { onEnd: OnDrop }) {
  const { zoom } = useViewport()
  const [point, setPoint] = useState(start)
  const { optionsStore } = useReactFlowStoreApi()
  const end = useEffectEvent((target: Element | null, at: Point) =>
    onEnd(tool, target, at, optionsStore.getState().updateConnectionClickStart)
  )

  useLayoutEffect(() => {
    const listening = new AbortController()
    const { signal } = listening
    const at = (event: PointerEvent) => ({ x: event.clientX, y: event.clientY })
    const cancel = () => end(null, start)
    window.addEventListener('pointermove', (event) => setPoint(at(event)), { signal })
    window.addEventListener(
      'pointerup',
      (event) => end(document.elementFromPoint(event.clientX, event.clientY), at(event)),
      { signal }
    )
    window.addEventListener('pointercancel', cancel, { signal })
    window.addEventListener('keydown', (event) => event.key === 'Escape' && cancel(), { signal })
    return () => listening.abort()
  }, [start])

  // In the body, because the canvas would clip it and draw it behind the toolbar.
  return createPortal(
    <div
      aria-hidden
      data-testid="tool-ghost"
      className="pointer-events-none fixed top-0 left-0 z-30 opacity-70"
      style={{ transform: `translate(${point.x}px, ${point.y}px) translate(-50%, -50%)` }}
    >
      {tool.type === 'connect' ? (
        <MoveUpRight className="size-8 text-brand" strokeDasharray={tool.style === 'dashed' ? '3 4' : undefined} />
      ) : (
        <ShapeGhost shape={tool.shape} zoom={zoom} />
      )}
    </div>,
    document.body
  )
}

function ShapeGhost({ shape, zoom }: { shape: PlaceableShape; zoom: number }) {
  const { w, h, color } = shapeInfo(shape)
  return (
    <svg
      data-color={color}
      width={w * zoom}
      height={h * zoom}
      viewBox={`0 0 ${w} ${h}`}
      className="shape-color overflow-visible"
    >
      <path
        d={shapePath(shape, w, h)}
        className="fill-(--shape-fill) stroke-brand stroke-[1.5]"
        strokeLinejoin="round"
        // A text box has no outline once placed.
        strokeDasharray={shape === 'text' ? '4 4' : undefined}
      />
    </svg>
  )
}
