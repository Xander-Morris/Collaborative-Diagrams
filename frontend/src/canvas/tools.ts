import { useEffect } from 'react'
import type { ConnectorElement } from '@/src/sync/protocol'
import type { PlaceableShape } from './shapes'
import { isElsewhere } from './shortcuts'

/** What a click or drag on the canvas does. */
export type Tool =
  { type: 'select' } | { type: 'place'; shape: PlaceableShape } | { type: 'connect'; style: ConnectorElement['style'] }

/** Tools that can be dragged from the toolbar onto the canvas. */
export type DraggableTool = Exclude<Tool, { type: 'select' }>

export const SELECT: Tool = { type: 'select' }

const SHORTCUTS: Record<string, Tool> = {
  v: SELECT,
  escape: SELECT,
  t: { type: 'place', shape: 'text' },
  n: { type: 'place', shape: 'sticky' },
  r: { type: 'place', shape: 'rectangle' },
  c: { type: 'connect', style: 'solid' }
}

export function useToolShortcuts(enabled: boolean, setTool: (tool: Tool) => void) {
  useEffect(() => {
    if (!enabled) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || isElsewhere(event)) return
      const tool = SHORTCUTS[event.key.toLowerCase()]
      if (tool) setTool(tool)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled, setTool])
}
