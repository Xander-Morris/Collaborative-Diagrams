import { useEffect } from 'react'
import type { ConnectorElement } from '@/src/sync/protocol'
import type { PlaceableShape } from './shapes'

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
  r: { type: 'place', shape: 'rectangle' },
  c: { type: 'connect', style: 'solid' }
}

export function useToolShortcuts(enabled: boolean, setTool: (tool: Tool) => void) {
  useEffect(() => {
    if (!enabled) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return
      // Letters mean something else while typing or in an open menu.
      if (event.target instanceof Element && event.target.closest('input, textarea, [role=menu]')) return
      const tool = SHORTCUTS[event.key.toLowerCase()]
      if (tool) setTool(tool)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled, setTool])
}
