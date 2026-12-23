import { useState } from 'react'

export const TOOLBAR_POSITIONS = ['left', 'right', 'top', 'bottom'] as const
export type ToolbarPosition = (typeof TOOLBAR_POSITIONS)[number]

const KEY = 'toolbar-position'

function load(): ToolbarPosition {
  try {
    const saved = localStorage.getItem(KEY)
    return TOOLBAR_POSITIONS.find((position) => position === saved) ?? 'left'
  } catch {
    return 'left' // Storage can be blocked.
  }
}

/** Where this person keeps the toolbar. Remembered in this browser, for every board. */
export function useToolbarPosition() {
  const [position, setPosition] = useState(load)
  const change = (next: ToolbarPosition) => {
    setPosition(next)
    try {
      localStorage.setItem(KEY, next)
    } catch {
      // Still applies until the page closes.
    }
  }
  return [position, change] as const
}
