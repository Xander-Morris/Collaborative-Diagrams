import { useCallback, useEffect, useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { meQuery } from '@/src/api/auth'
import { BoardCanvas } from '@/src/components/canvas/BoardCanvas'
import type { ToolDrag } from '@/src/canvas/toolDrag'
import { SELECT, type Tool } from '@/src/canvas/tools'
import { createQueryClient } from '@/src/router'
import { applyChanges, toDocument } from '@/src/sync/document'
import { PresenceStore, type PresenceReporter } from '@/src/sync/presence'
import type { Change, Element as BoardElement, NodeElement, PresenceUpdate } from '@/src/sync/protocol'
import { ada, lin } from '../app'
import { connector, create, node, remove } from '../elements'
import { drag, letGo, moveTo, startDrag } from './mouse'
import { retype } from '../typing'

let submitted: Change[][]
let presence: PresenceStore
const reporter = { cursor: vi.fn(), drag: vi.fn() }
/** Reaches into the open board, for what the canvas doesn't do itself. */
const outside = {
  /** Changes made by someone else. */
  remote: (_changes: Change[]) => {},
  setTool: (_tool: Tool) => {},
  setDrag: (_drag: ToolDrag | null) => {},
  follow: (_userId: string) => {}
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

function Board({ elements, editable, at }: { elements: BoardElement[]; editable: boolean; at?: string }) {
  const [document, setDocument] = useState(() => toDocument(elements))
  const [tool, changeTool] = useState<Tool>(SELECT)
  const [dragged, changeDrag] = useState<ToolDrag | null>(null)
  const [following, setFollowing] = useState<string | null>(null)
  const apply = (changes: Change[]) => setDocument((current) => applyChanges(current, changes))
  useEffect(() => {
    outside.remote = (changes) => act(() => apply(changes))
    outside.setTool = (next) => act(() => changeTool(next))
    outside.setDrag = (next) => act(() => changeDrag(next))
    outside.follow = (userId) => act(() => setFollowing(userId))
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
        boardId="b1"
        live
        document={document}
        at={at}
        editable={editable}
        tool={tool}
        setTool={changeTool}
        drag={dragged}
        onDragEnd={() => changeDrag(null)}
        submit={submit}
        presence={presence}
        following={following}
        onStopFollowing={() => setFollowing(null)}
        reporter={reporter as unknown as PresenceReporter}
      />
    </>
  )
}

function open(elements: BoardElement[], { editable = true, at }: { editable?: boolean; at?: string } = {}) {
  const queryClient = createQueryClient()
  queryClient.setQueryData(meQuery.queryKey, ada)
  return render(
    <QueryClientProvider client={queryClient}>
      <Board elements={elements} editable={editable} at={at} />
    </QueryClientProvider>
  )
}

const pane = () => document.querySelector('.react-flow__pane')!
const shape = (name: string | RegExp) => screen.getByRole('group', { name })
const shapeIds = () => [...document.querySelectorAll<HTMLElement>('.react-flow__node')].map((n) => n.dataset.id)
const edge = (id: string) => document.querySelector(`.react-flow__edge[data-id="${id}"]`)!
/** Not the box for the font size. */
const typing = { name: /^(Text|Connector label)$/ }
const editor = () => screen.getByRole('textbox', typing)
const created = () => submitted.flat().flatMap((change) => (change.type === 'create' ? [change.element] : []))
const position = (name: string) => shape(name).style.transform

/** Types into the open editor and clicks away. */
function write(text: string) {
  retype(editor(), text)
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

test('the element a link points at is selected and brought into view, once', async () => {
  const far = node('far', { x: 5000, y: 5000 })
  open([], { at: 'far' })
  const view = document.querySelector<HTMLElement>('.react-flow__viewport')!
  const start = view.style.transform
  outside.remote([create(node('a')), create(far)])
  expect(shape('Rectangle: far')).toHaveClass('selected')
  await waitFor(() => expect(view.style.transform).not.toBe(start))

  fireEvent.click(pane())
  const moved = view.style.transform
  outside.remote([create(node('b'))])
  expect(shape('Rectangle: far')).not.toHaveClass('selected')
  expect(view.style.transform).toBe(moved)
})

test('a link can point at a connector, or at something that is gone', () => {
  open([...two, connector('ab', 'a', 'b')], { at: 'ab' })
  expect(edge('ab')).toHaveClass('selected')
  cleanup()
  open(two, { at: 'gone' })
  expect(document.querySelector('.selected')).toBeNull()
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
  const person = { connectionId: 'c1', userId: lin.id, displayName: 'Lin', color: lin.color, ai: false }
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

test('the view follows an AI until this person moves it', async () => {
  open(two)
  const view = document.querySelector<HTMLElement>('.react-flow__viewport')!
  const start = view.style.transform
  // Your own AI has a pointer too, unlike your other tabs.
  const mine = { connectionId: 'me', userId: ada.id, displayName: 'Ada', color: ada.color, ai: false }
  const ai = { ...mine, connectionId: 'c1', displayName: "Ada's AI", ai: true }
  const point = (x: number, y: number) =>
    act(() => presence.receive({ type: 'presence', from: 'c1', cursor: { x, y }, drag: [] }))
  act(() => presence.receive({ type: 'people', people: [mine, ai] }))
  outside.follow(ada.id)
  expect(view.style.transform).toBe(start)

  point(5000, 5000)
  expect(screen.getByTestId('cursor')).toHaveTextContent("Ada's AI")
  await waitFor(() => expect(view.style.transform).toBe('translate(-4950px,-4950px) scale(1)'))
  // Somebody else arriving is no reason to move.
  act(() => presence.receive({ type: 'people', people: [ai] }))
  point(5000, 6000)
  await waitFor(() => expect(view.style.transform).toBe('translate(-4950px,-5950px) scale(1)'))

  fireEvent.wheel(pane(), { deltaY: 100, clientX: 10, clientY: 10 })
  const moved = view.style.transform
  expect(moved).not.toBe('translate(-4950px,-5950px) scale(1)')
  point(0, 0)
  await new Promise((resolve) => setTimeout(resolve, 400))
  expect(view.style.transform).toBe(moved)
})

test('a group is an outline, so that the connectors inside it show', () => {
  open([node('g', { shape: 'group' }), node('a')])
  const outline = (name: string) => shape(name).querySelector('path')!
  expect(outline('Shape: g')).toHaveClass('fill-none')
  expect(outline('Rectangle: a')).not.toHaveClass('fill-none')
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
  expect(editor()).toHaveTextContent('a')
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
  expect(screen.queryByRole('textbox', typing)).toBeNull()
  fireEvent.keyDown(window, { key: 'Enter' })
  expect(editor()).toHaveTextContent('a')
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
  expect(screen.queryByRole('textbox', typing)).toBeNull()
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

// Selecting, copying, and arranging.

const bar = () => screen.queryByRole('toolbar', { name: 'Selection' })
const press = (key: string, init = {}) => fireEvent.keyDown(document.body, { key, ...init })
const ctrl = { ctrlKey: true }
const select = (...names: string[]) =>
  names.forEach((name, index) => {
    if (index > 0) fireEvent.keyDown(document, { key: 'Control', ctrlKey: true })
    fireEvent.click(shape(name), { ctrlKey: index > 0 })
    if (index > 0) fireEvent.keyUp(document, { key: 'Control' })
  })

/** A clipboard that lasts as long as the object. */
function clipboard(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    clipboardData: {
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? '',
      clearData: () => data.clear()
    }
  }
}

const abc = [...two, node('c', { x: 800 }), connector('ab', 'a', 'b', { label: 'uses' }), connector('bc', 'b', 'c')]

test('sticky notes start yellow and ready to type in', () => {
  open([])
  outside.setTool({ type: 'place', shape: 'sticky' })
  fireEvent.click(pane(), { clientX: 300, clientY: 200 })
  expect(created()).toMatchObject([{ shape: 'sticky', color: 'yellow', x: 220, y: 120 }])
  expect(bar()).toBeNull() // Out of the way while typing.
  write('')
  expect(shape('Sticky note')).toBeInTheDocument()
  expect(bar()).toBeInTheDocument()
  const paper = shape('Sticky note').querySelector('path')!
  expect(paper).toHaveClass('stroke-brand')
  fireEvent.click(pane())
  expect(paper).toHaveClass('stroke-none')
})

test('copied shapes paste under the pointer with the connectors between them', () => {
  open(abc)
  select('Rectangle: a', 'Rectangle: b')
  const copied = clipboard()
  fireEvent.copy(document.body, copied)
  expect(copied.data.get('text/plain')).toBe('a\nb\nuses')
  fireEvent.pointerMove(pane(), { clientX: 280, clientY: 340 })
  fireEvent.paste(document.body, copied)

  const [first, second, line] = created() as [NodeElement, NodeElement, { from: string; to: string }]
  expect(created()).toHaveLength(3)
  expect(first).toMatchObject({ label: 'a', x: 0, y: 300, z: 'a2' })
  expect(second).toMatchObject({ label: 'b', x: 400, y: 300, z: 'a3' })
  expect(line).toMatchObject({ kind: 'connector', from: first.id, to: second.id, z: 'a4' })
  expect(new Set(document.querySelectorAll('.react-flow__node.selected'))).toHaveProperty('size', 2)
  expect(first.id).not.toBe('a')
})

test('cutting removes what it copies', () => {
  open(abc)
  select('Rectangle: a')
  const cut = clipboard()
  fireEvent.cut(document.body, cut)
  expect(submitted).toEqual([[remove('a')]])
  fireEvent.paste(document.body, cut)
  // The pointer isn't over the board, so it goes in the middle of the screen.
  expect(created()).toMatchObject([{ label: 'a', x: 420, y: 360 }])
})

test('pasted text becomes a text box tall enough for it', () => {
  open([])
  fireEvent.paste(document.body, clipboard({ 'text/plain': `  One\n\n${'x'.repeat(60)} ` }))
  expect(created()).toMatchObject([{ shape: 'text', label: `One\n\n${'x'.repeat(60)}`, h: 116 }])
  fireEvent.paste(document.body, clipboard({ 'text/plain': ' ' }))
  fireEvent.paste(document.body)
  expect(created()).toHaveLength(1)
})

test('shapes that could not be drawn are not pasted', () => {
  open([])
  const format = 'application/x-collaborative-diagrams'
  for (const bad of [
    '{',
    '{}',
    '[]',
    JSON.stringify([node('a', { x: null as never })]),
    JSON.stringify([node('a', { label: 5 as never })]),
    JSON.stringify([node('a'), connector('ab', 'a', 'b')]),
    JSON.stringify([node('a'), connector('ab', 'b', 'a')])
  ]) {
    fireEvent.paste(document.body, clipboard({ [format]: bad }))
  }
  expect(submitted).toEqual([])
})

test('the clipboard is left alone while typing, with text selected, or with nothing to copy', () => {
  open(two)
  const untouched = clipboard()
  fireEvent.copy(document.body, untouched)
  select('Rectangle: a')
  vi.spyOn(window, 'getSelection').mockReturnValueOnce({ type: 'Range' } as Selection)
  fireEvent.copy(document.body, untouched)
  expect(untouched.data.size).toBe(0)
  fireEvent.doubleClick(shape('Rectangle: a'))
  fireEvent.copy(editor(), untouched)
  fireEvent.paste(editor(), clipboard({ 'text/plain': 'typed' }))
  // The editor copies its own text, and not the shape.
  expect(untouched.data.has('application/x-collaborative-diagrams')).toBe(false)
  expect(submitted).toEqual([])
})

test('viewers can copy, but not cut, paste, or arrange', () => {
  open(two, { editable: false })
  select('Rectangle: a')
  const copied = clipboard()
  fireEvent.cut(document.body, copied)
  expect(copied.data.size).toBe(2)
  fireEvent.paste(document.body, copied)
  press('d', ctrl)
  press(']')
  expect(submitted).toEqual([])
  expect(bar()).toBeNull()
})

test('the keyboard selects everything and duplicates it', () => {
  open(two)
  press('d', ctrl)
  expect(submitted).toEqual([])
  fireEvent.keyDown(window, { key: 'a', ...ctrl })
  press('d', { metaKey: true })
  expect(created()).toMatchObject([
    { label: 'a', x: 24, y: 24 },
    { label: 'b', x: 424, y: 24 }
  ])
  press('d', { ...ctrl, altKey: true })
  document.addEventListener('keydown', (event) => event.preventDefault(), { once: true })
  press('d', ctrl) // Something else has already dealt with this one.
  press('q')
  expect(submitted).toHaveLength(1)
})

test('shapes move to the front or back, keeping their order', () => {
  open([node('a', { z: 'a1' }), node('b', { z: 'a2', x: 200 }), node('c', { z: 'a3', x: 400 })])
  select('Rectangle: b', 'Rectangle: a')
  press(']')
  expect(shapeIds()).toEqual(['c', 'a', 'b'])
  press('[')
  expect(shapeIds()).toEqual(['a', 'b', 'c'])
})

test('the bar colours the selected shapes, once', async () => {
  open([node('a', { color: 'red' }), node('b', { x: 400 })])
  select('Rectangle: a', 'Rectangle: b')
  const pick = async (name: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Color' }))
    const swatch = await screen.findByRole('button', { name })
    const pressed = swatch.getAttribute('aria-pressed')
    fireEvent.click(swatch)
    return pressed
  }
  expect(await pick('Red')).toBe('false')
  expect(submitted).toEqual([[{ type: 'update', id: 'b', props: { color: 'red' } }]])
  expect(await pick('Red')).toBe('true')
  expect(submitted).toHaveLength(1)
})

test('the bar changes connectors between solid and dashed', () => {
  open(abc)
  fireEvent.click(edge('ab'))
  expect(screen.queryByRole('button', { name: 'Color' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Solid line' })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(screen.getByRole('button', { name: 'Solid line' }))
  expect(submitted).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Dashed line' }))
  expect(submitted).toEqual([[{ type: 'update', id: 'ab', props: { style: 'dashed' } }]])
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
  expect(submitted.at(-1)).toEqual([remove('ab')])
  expect(bar()).toBeNull()
})

test('the bar sits above the selection, or below when there is no room', () => {
  open([node('high'), node('low', { y: 300, x: 200 })])
  select('Rectangle: low')
  expect(bar()!.parentElement).toHaveClass('-translate-y-full')
  fireEvent.click(shape('Rectangle: high'))
  expect(bar()!.parentElement).not.toHaveClass('-translate-y-full')
})

// Formatting text.

const textBar = () => screen.queryByRole('toolbar', { name: 'Text' })
const tool = (name: string) => screen.getByRole('button', { name })
const size = () => screen.getByRole('textbox', { name: 'Font size' })
/** With a mouse, which leaves the focus in the text. */
const pick = async (menu: string, option: string) => {
  await userEvent.click(tool(menu))
  await userEvent.click(await screen.findByRole('button', { name: option }))
}
const key = (name: string, init = {}) => fireEvent.keyDown(editor(), { key: name, ...init })
const saved = () => submitted.at(-1)
const update = (id: string, props: object) => [{ type: 'update', id, props }]

test('the text tools format everything in the selected shapes', async () => {
  open([node('a', { label: 'One' }), node('b', { x: 400, label: 'Two', format: '0-3:b' }), node('c', { label: '' })])
  select('Rectangle')
  expect(textBar()).toBeNull() // It has no text.
  select('Rectangle: One', 'Rectangle: Two')
  expect(tool('Bold')).toHaveAttribute('aria-pressed', 'false')
  fireEvent.click(tool('Bold'))
  expect(saved()).toEqual(update('a', { format: '0-3:b' }))
  expect(tool('Bold')).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(tool('Bold'))
  expect(saved()).toEqual([...update('a', { format: '' }), ...update('b', { format: '' })])
  fireEvent.click(tool('Italic'))
  fireEvent.click(tool('Underline'))
  await pick('Text style', 'Heading 2')
  await pick('Font', 'Times New Roman')
  await pick('Text color', 'Red')
  await pick('Highlight', 'Yellow')
  expect(saved()).toMatchObject([{ props: { format: '0:2 0-3:i,u,f-times,c-red,h-yellow' } }, { id: 'b' }])
  const run = screen.getByText('One')
  expect(run).toHaveAttribute('data-color', 'red')
  expect(run.parentElement).toHaveAttribute('data-color', 'yellow')
  expect(run.parentElement!.style.fontFamily).toContain('Times New Roman')
  expect(run.parentElement!.parentElement!.style.fontSize).toBe('28px')
  const count = submitted.length
  await pick('Highlight', 'Yellow')
  expect(submitted).toHaveLength(count)
})

test('text that differs shows as mixed, and grows from the size it had', () => {
  open([
    node('a', { label: 'One', format: '0:1' }),
    node('b', { x: 400, label: 'Two', format: '0-3:f-arial' }),
    node('c', { x: 800, label: 'Big', format: '0-3:s-96' })
  ])
  select('Rectangle: One', 'Rectangle: Two', 'Rectangle: Big')
  expect(tool('Text style')).toHaveTextContent('Mixed')
  expect(tool('Font')).toHaveTextContent('Mixed')
  expect(size()).toHaveValue('')
  fireEvent.focus(size())
  fireEvent.blur(size())
  expect(submitted).toEqual([])
  fireEvent.click(tool('Larger text'))
  expect(saved()).toEqual([...update('a', { format: '0:1 0-3:s-33' }), ...update('b', { format: '0-3:f-arial,s-15' })])
})

test('a size can be typed, within limits', async () => {
  open([node('a')])
  select('Rectangle: a')
  await userEvent.type(size(), '24{Enter}')
  expect(saved()).toEqual(update('a', { format: '0-1:s-24' }))
  await userEvent.type(size(), '500{Enter}')
  expect(saved()).toEqual(update('a', { format: '0-1:s-96' }))
  await userEvent.type(size(), 'big{Enter}')
  expect(size()).toHaveValue('96')
  expect(submitted).toHaveLength(2)
  fireEvent.click(tool('Smaller text'))
  expect(size()).toHaveValue('95')
})

test('a text box grows with its text, as part of the same step', () => {
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(90)
  open([node('t', { shape: 'text', h: 40 }), node('a', { x: 400, h: 40 })])
  select('Text box: t', 'Rectangle: a')
  fireEvent.click(tool('Bold'))
  expect(submitted).toHaveLength(2)
  expect(saved()).toEqual(update('t', { h: 90 }))
})

test('while typing, the tools format what is selected', async () => {
  open([node('a', { label: 'One' })])
  fireEvent.doubleClick(shape('Rectangle: One'))
  expect(bar()).toBeNull()
  await userEvent.click(tool('Bold'))
  expect(editor()).toHaveFocus()
  key('i', ctrl)
  key('u', ctrl)
  key('u', ctrl)
  await pick('Text style', 'Heading 1')
  expect(editor()).toHaveFocus()
  expect(submitted).toEqual([])
  key('Escape')
  expect(submitted).toEqual([update('a', { label: 'One', format: '0:1 0-3:b,i' })])
  // Taking it all away again is a change too.
  fireEvent.doubleClick(shape('Rectangle: One'))
  key('b', ctrl)
  key('i', ctrl)
  await pick('Text style', 'Normal text')
  key('Escape')
  expect(saved()).toEqual(update('a', { label: 'One', format: '' }))
})

test('with nothing selected, the tools are for what is typed next', async () => {
  open([])
  fireEvent.doubleClick(pane(), { clientX: 300, clientY: 200 })
  expect(editor()).toHaveAttribute('data-placeholder', 'Type something')
  await userEvent.click(tool('Larger text'))
  await userEvent.click(tool('Bold'))
  expect(size()).toHaveValue('15')
  retype(editor(), 'a')
  expect(editor()).not.toHaveAttribute('data-placeholder')
  key('Enter')
  await pick('Text style', 'Heading 3')
  expect(size()).toHaveValue('24')
  expect(tool('Bold')).toHaveAttribute('aria-pressed', 'true')
  key('Escape')
  expect(saved()).toMatchObject([{ props: { label: 'a\n', format: '1:3 0-1:b,s-15' } }])
})

test('blank lines can be selected on their own', () => {
  open([node('a', { label: '\n' })])
  fireEvent.doubleClick(shape('Rectangle:'))
  key('a', ctrl)
  expect(size()).toHaveValue('14')
  fireEvent.click(tool('Bold'))
  key('Escape')
  expect(submitted).toEqual([])
})

test('typing goes on while the size is changed, and ends when the focus goes elsewhere', async () => {
  open([node('a')])
  fireEvent.doubleClick(shape('Rectangle: a'))
  await userEvent.click(size())
  await userEvent.keyboard('30{Enter}')
  expect(editor()).toHaveFocus()
  await new Promise((resolve) => setTimeout(resolve, 5))
  await userEvent.click(size())
  await new Promise((resolve) => setTimeout(resolve, 5))
  expect(submitted).toEqual([])
  await userEvent.keyboard('20')
  act(() => screen.getByRole('button', { name: 'Elsewhere' }).focus())
  await vi.waitFor(() => expect(submitted).toEqual([update('a', { label: 'a', format: '0-1:s-20' })]))
  expect(screen.queryByRole('textbox', typing)).toBeNull()
})

test('a shape deleted by someone else while its size is typed is not saved', async () => {
  open([node('a')])
  fireEvent.doubleClick(shape('Rectangle: a'))
  await userEvent.click(size())
  fireEvent.blur(size())
  outside.remote([remove('a')])
  await new Promise((resolve) => setTimeout(resolve, 5))
  expect(textBar()).toBeNull()
  expect(submitted).toEqual([])
})

test('the menus of the text tools work from the keyboard', async () => {
  open([node('a')])
  fireEvent.doubleClick(shape('Rectangle: a'))
  act(() => tool('Font').focus())
  await userEvent.keyboard('{Enter}')
  await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Geist' })).toHaveFocus())
  await userEvent.keyboard('{Tab}{Enter}')
  expect(editor()).toHaveFocus()
  key('Escape')
  expect(submitted).toEqual([update('a', { label: 'a', format: '0-1:f-arial' })])
})

test('formatted text can be copied within the editor, and nothing the server refuses gets in', () => {
  open([node('a', { label: 'One\nTwo', format: '0:2 0-3:b,c-red,h-blue' })])
  fireEvent.doubleClick(shape(/One\s+Two/))
  const copied = clipboard()
  fireEvent.copy(editor(), copied)
  expect(copied.data.get('text/plain')).toBe('One\nTwo')
  fireEvent.paste(editor(), copied)
  key('Escape')
  expect(submitted).toEqual([])

  fireEvent.doubleClick(shape(/One\s+Two/))
  const html = '<h1 data-heading="9">Any <b>old</b> <span data-style="s-900">text</span></h1><p>here</p>'
  fireEvent.paste(editor(), clipboard({ 'text/html': html, 'text/plain': 'x' }))
  key('Escape')
  expect(saved()).toMatchObject([{ props: { label: 'Any old text\nhere' } }])
  expect(JSON.stringify(saved())).not.toMatch(/900|:9/)
})

test('text stops at 500 characters', async () => {
  open([node('a')])
  fireEvent.doubleClick(shape('Rectangle: a'))
  retype(editor(), 'x'.repeat(499) + '😀')
  expect(editor().textContent).toBe('x'.repeat(499))
  retype(editor(), 'yz\r\nq')
  expect(editor().textContent).toBe('x'.repeat(499) + 'y')
  key('Enter')
  key('Escape')
  expect(saved()).toEqual(update('a', { label: 'x'.repeat(499) + 'y' }))
})

test('shapes with a format that makes no sense are not pasted', () => {
  open([])
  const type = 'application/x-collaborative-diagrams'
  fireEvent.paste(document.body, clipboard({ [type]: JSON.stringify([node('a', { format: 'nonsense' })]) }))
  expect(submitted).toEqual([])
  fireEvent.paste(document.body, clipboard({ [type]: JSON.stringify([node('a', { format: '0-1:b' })]) }))
  expect(created()).toMatchObject([{ format: '0-1:b' }])
})
