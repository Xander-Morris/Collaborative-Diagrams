import { fireEvent } from '@testing-library/react'

type Point = { x: number; y: number }

// React Flow follows a drag on the event's window, which must be jsdom's own rather than Vitest's stand-in.
const { window: view } = (globalThis as unknown as { jsdom: { window: Window } }).jsdom
const at = ({ x, y }: Point) => ({ clientX: x, clientY: y, view })

export const press = (element: Element, point: Point) => fireEvent.mouseDown(element, at(point))
export const moveTo = (point: Point) => fireEvent.mouseMove(document, at(point))
export const letGo = (point: Point) => fireEvent.mouseUp(document, at(point))

/** Presses and moves, without letting go. */
export function startDrag(element: Element, from: Point, to: Point) {
  press(element, from)
  // The first small move only passes the threshold that tells a drag from a click.
  moveTo({ x: from.x + 2, y: from.y + 2 })
  moveTo(to)
}

export function drag(element: Element, from: Point, to: Point) {
  startDrag(element, from, to)
  letGo(to)
}
