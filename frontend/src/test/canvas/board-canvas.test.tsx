import { useCallback, useEffect, useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { meQuery } from '@/src/api/auth'
import { BoardCanvas } from '@/src/canvas/BoardCanvas'
import type { ToolDrag } from '@/src/canvas/toolDrag'
import { SELECT, type Tool } from '@/src/canvas/tools'
import { createQueryClient } from '@/src/router'
import { applyChanges, toDocument } from '@/src/sync/document'
import { PresenceStore, type PresenceReporter } from '@/src/sync/presence'
import type { Change, Element as BoardElement, NodeElement, PresenceUpdate } from '@/src/sync/protocol'
import { ada, lin } from '../app'
import { connector, node, remove } from '../elements'
import { drag, letGo, moveTo, startDrag } from './mouse'

let submitted: Change[][]
let presence: PresenceStore
const reporter = { cursor: vi.fn(), drag: vi.fn() }
/** Reaches into the open board, for what the canvas doesn't do itself. */
const outside = {
  /** Changes made by someone else. */
  remote: (_changes: Change[]) => {},
  setTool: (_tool: Tool) => {},
  setDrag: (_drag: ToolDrag | null) => {}
}

beforeEach(() => {
  submitted = []
  presence = new PresenceStore()
  reporter.cursor.mockReset()
  reporter.drag.mockReset()
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1000, 800))
})

// After a drag, the click that would follow is swallowed until the next tick. Don't let that reach the next test.
afterEach(() => new Promise<void>((resolve) => setTimeout(resolve)))

function Board({ elements, editable }: { elements: BoardElement[]; editable: boolean }) {
  const [document, setDocument] = useState(() => toDocument(elements))
  const [tool, changeTool] = useState<Tool>(SELECT)
  const [dragged, changeDrag] = useState<ToolDrag | null>(null)
  const apply = (changes: Change[]) => setDocument((current) => applyChanges(current, changes))
  useEffect(() => {
    outside.remote = (changes) => act(() => apply(changes))
    outside.setTool = (next) => act(() => changeTool(next))
    outside.setDrag = (next) => act(() => changeDrag(next))
  }, [])
  const submit = useCallback((changes: Change[]) => {
    submitted.push(changes)
    apply(changes)
  }, [])
  return (
    <>
      <output>{JSON.stringify(tool)}</output>
      <button>Elsewhere</button>
      <BoardCanvas
        document={document}
        editable={editable}
        tool={tool}
        setTool={changeTool}
        drag={dragged}
        onDragEnd={() => changeDrag(null)}
        submit={submit}
        presence={presence}
        reporter={reporter as unknown as PresenceReporter}
      />
    </>
  )
}

function open(elements: BoardElement[], { editable = true } = {}) {
  const queryClient = createQueryClient()
  queryClient.setQueryData(meQuery.queryKey, ada)
  return render(
    <QueryClientProvider client={queryClient}>
      <Board elements={elements} editable={editable} />
    </QueryClientProvider>
  )
}

const pane = () => document.querySelector('.react-flow__pane')!
const shape = (name: string) => screen.getByRole('group', { name })
const shapeIds = () => [...document.querySelectorAll<HTMLElement>('.react-flow__node')].map((n) => n.dataset.id)
const edge = (id: string) => document.querySelector(`.react-flow__edge[data-id="${id}"]`)!
const editor = () => screen.getByRole('textbox')
const created = () => submitted.flat().flatMap((change) => (change.type === 'create' ? [change.element] : []))
const position = (name: string) => shape(name).style.transform

/** Types into the open editor and clicks away. */
function write(text: string) {
  fireEvent.change(editor(), { target: { value: text } })
  fireEvent.blur(editor())
}

const two = [node('a'), node('b', { x: 400 })]

test('shapes draw back to front, with ties settled the same way for everyone', () => {
  open([
    node('front', { z: 'b0' }),
    node('tie2', { z: 'a5' }),
    node('back', { z: 'a1' }),
    node('tie1', { z: 'a5' }),
    node('tie3', { z: 'a5' })
  ])
  expect(shapeIds()).toEqual(['back', 'tie1', 'tie2', 'tie3', 'front'])
})

test('shapes and connectors are named by what they are and say', () => {
  open([
    node('a', { label: '' }),
    node('b', { shape: 'triangle' }),
    node('c', { shape: 'text' }),
    connector('ab', 'a', 'b', { label: 'yes', style: 'dashed' }),
    connector('bc', 'b', 'c')
  ])
  expect(shape('Rectangle')).toBeInTheDocument()
  expect(shape('Triangle: b')).toBeInTheDocument()
  expect(shape('Text box: c')).toBeInTheDocument()
  expect(edge('ab')).toHaveAttribute('aria-label', 'Connector: yes')
  expect(edge('bc')).toHaveAttribute('aria-label', 'Connector')
  expect(edge('ab').querySelector('[stroke-dasharray]')).not.toBeNull()
  expect(edge('bc').querySelector('[stroke-dasharray]')).toBeNull()
  expect(screen.getByText('yes')).toBeInTheDocument()
})

test('a finished drag is one change, shown to others on the way', () => {
  open(two)
  startDrag(shape('Rectangle: a'), { x: 100, y: 100 }, { x: 200, y: 150 })
  expect(submitted).toEqual([])
  const [[frame]] = reporter.drag.mock.lastCall as [PresenceUpdate['drag']]
  expect(frame).toMatchObject({ id: 'a', w: 160, h: 80 })
  expect(frame.x).toBeGreaterThan(50)

  letGo({ x: 200, y: 150 })
  expect(submitted).toHaveLength(1)
  expect(submitted[0]).toEqual([{ type: 'update', id: 'a', props: { x: frame.x, y: frame.y } }])
  expect(reporter.drag).toHaveBeenLastCalledWith([])
})

test('arrow keys move the selected shape', () => {
  open(two)
  fireEvent.click(shape('Rectangle: a'))
  fireEvent.keyDown(shape('Rectangle: a'), { key: 'ArrowRight' })
  expect(submitted).toMatchObject([[{ type: 'update', id: 'a', props: { y: 0 } }]])
  expect(position('Rectangle: a')).not.toBe('translate(0px,0px)')
})

test('dropping a shape where it started changes nothing', () => {
  open(two)
  const start = position('Rectangle: a')
  startDrag(shape('Rectangle: a'), { x: 100, y: 100 }, { x: 150, y: 100 })
  expect(position('Rectangle: a')).not.toBe(start)
  moveTo({ x: 102, y: 102 }) // Drags count from where the first small move ended.
  expect(position('Rectangle: a')).toBe(start)
  letGo({ x: 102, y: 102 })
  expect(submitted).toEqual([])
})

test('a shape someone deletes while it is dragged is gone, not brought back', () => {
  open(two)
  startDrag(shape('Rectangle: a'), { x: 100, y: 100 }, { x: 200, y: 150 })
  outside.remote([remove('a')])
  expect(reporter.drag).toHaveBeenLastCalledWith([])
  letGo({ x: 200, y: 150 })
  expect(submitted).toEqual([])
  expect(shapeIds()).toEqual(['b'])
})

test('resizing is one change with the final size', () => {
  open(two)
  fireEvent.click(shape('Rectangle: a'))
  const corner = shape('Rectangle: a').querySelector('.react-flow__resize-control.handle.bottom.right')!
  startDrag(corner, { x: 160, y: 80 }, { x: 220, y: 120 })
  expect(submitted).toEqual([])
  const [[frame]] = reporter.drag.mock.lastCall as [PresenceUpdate['drag']]
  expect(frame.w).toBeGreaterThan(200)
  letGo({ x: 220, y: 120 })
  expect(submitted).toEqual([[{ type: 'update', id: 'a', props: { x: 0, y: 0, w: frame.w, h: frame.h } }]])
  expect(reporter.drag).toHaveBeenLastCalledWith([])
})

test('shapes move as other people drag them', () => {
  open(two)
  const person = { connectionId: 'c1', userId: lin.id, displayName: 'Lin', color: lin.color }
  act(() => {
    presence.receive({ type: 'people', people: [person] })
    presence.receive({
      type: 'presence',
      from: 'c1',
      cursor: { x: 70, y: 80 },
      drag: [{ id: 'a', x: 33, y: 44, w: 160, h: 80 }]
    })
  })
  expect(position('Rectangle: a')).toBe('translate(33px,44px)')
  expect(screen.getByTestId('cursor')).toHaveTextContent('Lin')
  expect(screen.getByTestId('cursor').style.transform).toBe('translate(70px, 80px)')
  // Another tab of my own is not another person.
  act(() => presence.receive({ type: 'people', people: [{ ...person, userId: ada.id }] }))
  expect(screen.queryByTestId('cursor')).toBeNull()
})

test('others learn where the pointer is, until it leaves', () => {
  open([])
  fireEvent.pointerMove(pane(), { clientX: 30, clientY: 40 })
  expect(reporter.cursor).toHaveBeenLastCalledWith({ x: 30, y: 40 })
  fireEvent.pointerLeave(document.querySelector('.react-flow')!)
  expect(reporter.cursor).toHaveBeenLastCalledWith(null)
})

test('a click with a shape tool places it there, selected, then goes back to selecting', () => {
  open([])
  outside.setTool({ type: 'place', shape: 'rectangle' })
  fireEvent.click(pane(), { clientX: 300, clientY: 200 })
  expect(created()).toMatchObject([{ shape: 'rectangle', x: 220, y: 160, w: 160, h: 80, label: '', z: 'a1' }])
  expect(shape('Rectangle')).toHaveClass('selected')
  expect(screen.getByRole('status')).toHaveTextContent(JSON.stringify(SELECT))
  fireEvent.click(pane(), { clientX: 500, clientY: 200 })
  expect(created()).toHaveLength(1)
})

test('double-clicking empty canvas starts a text box, saved when clicking away', () => {
  open([node('a')])
  fireEvent.doubleClick(pane(), { clientX: 300, clientY: 200 })
  expect(created()).toMatchObject([{ shape: 'text', x: 300, y: 180 }])
  expect(editor()).toHaveFocus()
  write('Plan')
  expect(shape('Text box: Plan')).toBeInTheDocument()
  expect(submitted.at(-1)).toMatchObject([{ type: 'update', props: { label: 'Plan', h: 40 } }])
})

test('a text box left empty is removed, and one left alone is not saved again', () => {
  open([node('t', { shape: 'text', label: 'Keep' })])
  fireEvent.doubleClick(shape('Text box: Keep'))
  write('Keep')
  expect(submitted).toEqual([])
  fireEvent.doubleClick(shape('Text box: Keep'))
  write('  ')
  expect(submitted).toEqual([[remove('t')]])
  expect(shapeIds()).toEqual([])
})

test('Escape saves the label of a shape or connector', async () => {
  open([...two, connector('ab', 'a', 'b')])
  fireEvent.doubleClick(shape('Rectangle: a'))
  expect(editor()).toHaveValue('a')
  await userEvent.keyboard('Start{Escape}')
  expect(submitted).toEqual([[{ type: 'update', id: 'a', props: { label: 'Start' } }]])

  fireEvent.doubleClick(edge('ab'))
  await userEvent.keyboard('yes{Escape}')
  expect(submitted.at(-1)).toEqual([{ type: 'update', id: 'ab', props: { label: 'yes' } }])
  fireEvent.doubleClick(edge('ab'))
  fireEvent.blur(editor())
  expect(submitted).toHaveLength(2)
})

test('Enter edits the one selected element, unless the focus is on a control', () => {
  open(two)
  fireEvent.click(shape('Rectangle: a'))
  fireEvent.keyDown(screen.getByRole('button', { name: 'Elsewhere' }), { key: 'Enter' })
  fireEvent.keyDown(window, { key: 'x' })
  expect(screen.queryByRole('textbox')).toBeNull()
  fireEvent.keyDown(window, { key: 'Enter' })
  expect(editor()).toHaveValue('a')
})

test('Delete removes the selection, and connectors go with their shapes', async () => {
  open([...two, node('c', { x: 800 }), connector('ab', 'a', 'b'), connector('bc', 'b', 'c')])
  fireEvent.click(edge('bc'))
  expect(edge('bc')).toHaveClass('selected')
  fireEvent.keyDown(document.body, { key: 'Delete' })
  fireEvent.keyUp(document.body, { key: 'Delete' })
  await vi.waitFor(() => expect(submitted).toEqual([[remove('bc')]]))
  fireEvent.click(shape('Rectangle: a'))
  fireEvent.keyDown(document.body, { key: 'Delete' })
  fireEvent.keyUp(document.body, { key: 'Delete' })
  await vi.waitFor(() => expect(submitted.at(-1)).toEqual([remove('a')]))
  expect(shapeIds()).toEqual(['b', 'c'])
})

test('clicking two shapes with the connector tool joins them, once', () => {
  open(two)
  outside.setTool({ type: 'connect', style: 'dashed' })
  const handle = (name: string) => shape(name).querySelector('.react-flow__handle')!
  const join = () => {
    fireEvent.click(handle('Rectangle: a'))
    fireEvent.click(handle('Rectangle: b'))
  }
  join()
  expect(created()).toMatchObject([{ kind: 'connector', from: 'a', to: 'b', style: 'dashed', z: 'a1' }])
  join()
  expect(created()).toHaveLength(1)
  // The tool stays on for the next one.
  expect(screen.getByRole('status')).toHaveTextContent('connect')
})

test('viewers can look but not change anything', () => {
  open([node('a')], { editable: false })
  drag(shape('Rectangle: a'), { x: 100, y: 100 }, { x: 200, y: 150 })
  fireEvent.doubleClick(pane(), { clientX: 300, clientY: 200 })
  fireEvent.doubleClick(shape('Rectangle: a'))
  fireEvent.click(shape('Rectangle: a'))
  fireEvent.keyDown(document.body, { key: 'Delete' })
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(submitted).toEqual([])
})

const start = { x: 5, y: 5 }
const release = (over: Element | null, x: number, y: number) => {
  vi.spyOn(document, 'elementFromPoint').mockReturnValueOnce(over)
  fireEvent.pointerUp(window, { clientX: x, clientY: y })
}

test('a shape dragged from the toolbar lands where it is dropped', () => {
  open([])
  screen.getByRole('button', { name: 'Elsewhere' }).focus()
  outside.setDrag({ tool: { type: 'place', shape: 'ellipse' }, start })
  fireEvent.pointerMove(window, { clientX: 200, clientY: 150 })
  expect(screen.getByTestId('tool-ghost').style.transform).toContain('translate(200px, 150px)')
  release(pane(), 300, 200)
  expect(created() as NodeElement[]).toMatchObject([{ shape: 'ellipse', x: 230, y: 150 }])
  expect(screen.queryByTestId('tool-ghost')).toBeNull()
  expect(document.body).toHaveFocus()
})

test('a drop outside the canvas, Escape, or a cancelled touch adds nothing', () => {
  open([])
  const text: ToolDrag = { tool: { type: 'place', shape: 'text' }, start }
  outside.setDrag(text)
  release(screen.getByRole('button', { name: 'Elsewhere' }), 300, 200)
  expect(screen.queryByTestId('tool-ghost')).toBeNull()
  outside.setDrag(text)
  fireEvent.keyDown(window, { key: 'a' })
  expect(screen.getByTestId('tool-ghost')).toBeInTheDocument()
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(screen.queryByTestId('tool-ghost')).toBeNull()
  outside.setDrag(text)
  fireEvent.pointerCancel(window)
  expect(screen.queryByTestId('tool-ghost')).toBeNull()
  expect(submitted).toEqual([])
})

test('a connector dropped on a shape starts there', () => {
  open(two)
  outside.setDrag({ tool: { type: 'connect', style: 'dashed' }, start })
  expect(screen.getByTestId('tool-ghost').querySelector('[stroke-dasharray]')).not.toBeNull()
  release(shape('Rectangle: a'), 10, 10)
  fireEvent.click(shape('Rectangle: b').querySelector('.react-flow__handle')!)
  expect(created()).toMatchObject([{ from: 'a', to: 'b', style: 'dashed' }])
})

test('a connector dropped on empty canvas only picks the tool', () => {
  open(two)
  outside.setDrag({ tool: { type: 'connect', style: 'solid' }, start })
  release(pane(), 300, 300)
  expect(screen.getByRole('status')).toHaveTextContent('"solid"')
  fireEvent.click(shape('Rectangle: b').querySelector('.react-flow__handle')!)
  expect(submitted).toEqual([])
})
