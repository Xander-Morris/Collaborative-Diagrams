import type { Restyle, TextFormat } from './richText'

/** Changes how some text looks: what is selected while typing, or otherwise everything in the selected shapes. */
export type TextTools = {
  format: TextFormat
  restyle: (change: Restyle) => void
  setHeading: (heading: number) => void
  /** While typing, goes back to the text. */
  focus?: () => void
  /** While typing, called when the focus leaves the tools, which may mean the typing is over. */
  leave?: () => void
}

/** Whether something belongs to the bar or one of its menus. Typing goes on while these are used. */
export const isTextTool = (target: EventTarget | null) =>
  target instanceof Element && target.closest('[data-text-tool]') !== null
