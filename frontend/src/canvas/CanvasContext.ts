import { createContext, use } from 'react'
import type { Element } from '@/src/sync/protocol'

type CanvasActions = {
  /** The element whose text is being typed, if any. */
  editing: string | null
  /** Whether selected shapes show resize handles. */
  resizable: boolean
  /** Saves typed text. `height` is how tall the text needs to be. */
  finishEditing: (element: Element, label: string, height: number) => void
  resize: (id: string, frame: { x: number; y: number; width: number; height: number }) => void
}

/** Provided by `BoardCanvas`, which draws everything that uses it. */
export const CanvasContext = createContext<CanvasActions | null>(null)

export const useCanvas = (): CanvasActions => use(CanvasContext)!
