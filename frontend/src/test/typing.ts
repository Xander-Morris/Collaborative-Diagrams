import { fireEvent } from '@testing-library/react'

/** Replaces the selected text of a shape's editor, which is all of it at first. Pasting, unlike typing, is instant. */
export function retype(editor: Element, text: string) {
  const getData = (type: string) => (type === 'text/plain' ? text : '')
  if (text) fireEvent.paste(editor, { clipboardData: { getData } })
  else fireEvent.keyDown(editor, { key: 'Backspace' })
}
