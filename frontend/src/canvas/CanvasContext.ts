import { createContext, use } from 'react'
import type { Element } from '@/src/sync/protocol'
import type { TextTools } from './textTools'

type CanvasActions = {
  boardId: string
  /** The element whose text is being typed, if any. */
  editing: string | null
  /** Whether selected shapes show resize handles. */
  resizable: boolean
  /** Saves typed text. `height` is how tall the text needs to be. */
  finishEditing: (element: Element, text: { label: string; format?: string }, height: number) => void
  /** Hands over the tools for the text being typed, or null when typing ends. */
  setTyping: (tools: TextTools | null) => void
  resize: (id: string, frame: { x: number; y: number; width: number; height: number }) => void
}

/** Provided by `BoardCanvas`, which draws everything that uses it. */
export const CanvasContext = createContext<CanvasActions | null>(null)

export const useCanvas = (): CanvasActions => use(CanvasContext)!
