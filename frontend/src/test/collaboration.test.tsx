import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { User } from '@/src/api/auth'
import { boardKeys, type Board, type Role } from '@/src/api/boards'
import { ada, board, lin, openApp } from './app'
import { drag, letGo, startDrag } from './canvas/mouse'
import { connector, create, node, remove } from './elements'
import { server as api } from './server'
import { FakeServer, Link } from './sync/fake-server'
import { retype } from './typing'

// Whole apps side by side, each logged in as someone else, on one in-memory server. Nothing crosses between them until
// `sync`, so tests decide exactly who has seen what when they act.

let board1: FakeServer
/** Who the next connection belongs to. */
let connecting: User
const joined = vi.fn()
/** What the API says about the board. */
let details: Board
/** Why the API won't change it, if it won't. */
let refusal: string | null
/** Whether new connections fail. A dropped one is otherwise retried within half a second, however far the test has got. */
let networkDown: boolean

beforeEach(() => {
  board1 = new FakeServer()
  joined.mockReset()
  details = board('b1', 'Plan', 'editor')
  refusal = null
  networkDown = false
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1000, 800))
  vi.stubGlobal(
    'WebSocket',
    class {
      constructor() {
        const link = new Link(board1)
        board1.links.push(link)
        queueMicrotask(() => link.onopen?.())
        return link
      }
    }
  )
  api.use(
    http.post('/api/boards/b1/ticket', () =>
      networkDown ? HttpResponse.error() : HttpResponse.json({ ticket: connecting.id })
    ),
    http.post('/api/boards/b1/join', () => {
      joined()
      return HttpResponse.json(board('b1', 'Plan'))
    }),
    http.get('/api/boards', () => HttpResponse.json({ items: [], nextCursor: null })),
    http.get('/api/boards/b1', () => HttpResponse.json(details)),
    http.patch('/api/boards/b1', async ({ request }) => {
      if (refusal) return HttpResponse.json({ detail: refusal }, { status: 403 })
      details = { ...details, ...((await request.json()) as Partial<Board>) }
      for (const link of board1.links) link.reply({ type: 'details' })
      return HttpResponse.json(details)
    })
  )
})
afterEach(() => new Promise<void>((resolve) => setTimeout(resolve)))

/** Delivers everything in flight, to everyone. */
const sync = () => act(() => board1.flush())

async function join(user: User, role: Role = 'editor') {
  connecting = user
  board1.members.set(user.id, { userId: user.id, displayName: user.displayName, color: user.color, ai: false, role })
  const app = openApp('/', user)
  app.queryClient.setQueryData(boardKeys.detail('b1'), board('b1', 'Plan', role))
  const connections = board1.links.length
  await act(() => app.router.navigate({ to: '/boards/$boardId', params: { boardId: 'b1' } }))
  await waitFor(() => expect(board1.links[connections]?.up).toHaveLength(1))
  const link = () => board1.links.find((candidate) => candidate.person?.userId === user.id)!
  sync()
  const view = within(app.container)
  const shape = (name: string) => view.getByRole('group', { name })
  return {
    view,
    shape,
    link,
    status: () => view.getByRole('status').textContent,
    shapes: () => view.queryAllByRole('group').map((group) => group.getAttribute('aria-label')),
    at: (name: string) => shape(name).style.transform,
    write(name: string, text: string) {
      fireEvent.doubleClick(shape(name))
      retype(view.getByRole('textbox', { name: 'Text' }), text)
      fireEvent.blur(view.getByRole('textbox', { name: 'Text' }))
    },
    canvas: app.container.querySelector('.react-flow')!
  }
}

/** Something already on the board before anyone opens it. */
const existing = (...elements: Parameters<typeof create>[0][]) => {
  board1.document = new Map(elements.map((element) => [element.id, element]))
}

test('what one person draws appears for the other, and both are told it is saved', async () => {
  const a = await join(ada, 'owner')
  const b = await join(lin)
  expect(a.status()).toBe('Saved')
  fireEvent.click(a.view.getByRole('button', { name: 'Text box' }))
  fireEvent.click(a.canvas.querySelector('.react-flow__pane')!, { clientX: 300, clientY: 200 })
  retype(a.view.getByRole('textbox', { name: 'Text' }), 'Hello')
  fireEvent.blur(a.view.getByRole('textbox', { name: 'Text' }))
  expect(a.status()).toBe('Saving')
  expect(b.shapes()).toEqual([])
  sync()
  expect(a.status()).toBe('Saved')
  expect(b.shapes()).toEqual(['Text box: Hello'])
  // Only people who aren't the owner join through the link.
  await waitFor(() => expect(joined).toHaveBeenCalledTimes(1))
})

test('people see each other arrive, point, drag, and leave', async () => {
  existing(node('Box'))
  const a = await join(ada)
  const b = await join(lin)
  expect(within(a.view.getByRole('list', { name: 'Also here' })).getByText('Lin')).toBeInTheDocument()

  fireEvent.pointerMove(b.canvas, { clientX: 70, clientY: 80 })
  sync()
  expect(a.view.getByTestId('cursor')).toHaveTextContent('Lin')
  expect(a.view.getByTestId('cursor').style.transform).toBe('translate(70px, 80px)')
  expect(b.view.queryByTestId('cursor')).toBeNull()

  // Ada sees the shape move before Lin lets go, and nothing is saved until then.
  startDrag(b.shape('Rectangle: Box'), { x: 100, y: 100 }, { x: 250, y: 200 })
  await act(() => new Promise((resolve) => setTimeout(resolve, 60))) // Reports are spaced out.
  sync()
  expect(a.at('Rectangle: Box')).toBe(b.at('Rectangle: Box'))
  expect(a.at('Rectangle: Box')).not.toBe('translate(0px,0px)')
  expect(board1.log).toHaveLength(0)
  letGo({ x: 250, y: 200 })
  sync()
  expect(board1.log).toHaveLength(1)
  expect(a.at('Rectangle: Box')).toBe(b.at('Rectangle: Box'))

  act(() => b.link().drop())
  sync()
  expect(a.view.queryByRole('list', { name: 'Also here' })).toBeNull()
  expect(a.view.queryByTestId('cursor')).toBeNull()
})

test('someone follows their AI until they move the view themselves', async () => {
  const a = await join(ada)
  const ai = { connectionId: 'ai', userId: ada.id, displayName: "Ada's AI", color: ada.color, ai: true }
  act(() => a.link().reply({ type: 'people', people: [ai] }))
  sync()
  fireEvent.click(a.view.getByRole('button', { name: "Follow Ada's AI" }))
  expect(a.view.getByRole('button', { name: "Follow Ada's AI", pressed: true })).toBeInTheDocument()
  fireEvent.wheel(a.canvas.querySelector('.react-flow__pane')!, { deltaY: 100 })
  expect(a.view.getByRole('button', { name: "Follow Ada's AI", pressed: false })).toBeInTheDocument()
})

test('someone renames the open board, and the others see it', async () => {
  const a = await join(ada)
  const b = await join(lin)
  const title = (view: typeof a.view) => view.getByRole('heading', { level: 1 }).textContent
  fireEvent.click(a.view.getByRole('button', { name: 'Plan' }))
  fireEvent.change(a.view.getByRole('textbox', { name: 'Board title' }), { target: { value: 'Not this' } })
  fireEvent.keyDown(a.view.getByRole('textbox', { name: 'Board title' }), { key: 'Escape' })
  expect(title(a.view)).toBe('Plan')

  fireEvent.click(a.view.getByRole('button', { name: 'Plan' }))
  fireEvent.change(a.view.getByRole('textbox', { name: 'Board title' }), { target: { value: ' Roadmap ' } })
  fireEvent.blur(a.view.getByRole('textbox', { name: 'Board title' }))
  await waitFor(() => expect(title(a.view)).toBe('Roadmap'))
  await waitFor(() => expect(details.title).toBe('Roadmap'))
  sync()
  await waitFor(() => expect(title(b.view)).toBe('Roadmap'))

  refusal = 'This needs the editor role'
  fireEvent.click(a.view.getByRole('button', { name: 'Roadmap' }))
  fireEvent.change(a.view.getByRole('textbox', { name: 'Board title' }), { target: { value: 'Mine' } })
  fireEvent.submit(a.view.getByRole('textbox', { name: 'Board title' }))
  await waitFor(() => expect(a.view.getByRole('alert')).toHaveTextContent('This needs the editor role'))
  expect(title(a.view)).toBe('Roadmap')
})

test('a title changed while someone was offline is right when they are back', async () => {
  const a = await join(ada)
  act(() => a.link().drop())
  details = { ...details, title: 'Roadmap' }
  act(() => void window.dispatchEvent(new Event('online')))
  await waitFor(() => expect(board1.links[0]?.up).toHaveLength(1))
  sync()
  await waitFor(() => expect(a.view.getByRole('heading', { level: 1 })).toHaveTextContent('Roadmap'))
})

test('a board can be described, and a draft survives a stray click', async () => {
  const a = await join(ada)
  const open = () => fireEvent.click(a.view.getByRole('button', { name: 'Board details' }))
  const description = () => screen.findByRole('textbox', { name: 'Description' })
  open()
  fireEvent.change(await description(), { target: { value: 'Never mind' } })
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(await description()).toHaveValue('')
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()

  fireEvent.change(await description(), { target: { value: 'How we ship ' } })
  open()
  await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Description' })).toBeNull())
  open()
  expect(await description()).toHaveValue('How we ship ')
  refusal = 'Try again'
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Try again')
  expect(await description()).toHaveValue('How we ship ')
  refusal = null
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(details.description).toBe('How we ship'))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).toBeNull())
  expect(await description()).toHaveValue('How we ship')
})

test('a viewer reads the details but changes nothing', async () => {
  details = board('b1', 'Plan', 'viewer')
  const a = await join(ada, 'viewer')
  expect(a.view.queryByRole('button', { name: 'Plan' })).toBeNull()
  fireEvent.click(a.view.getByRole('button', { name: 'Board details' }))
  expect(await screen.findByText('No description.')).toBeInTheDocument()
  expect(screen.getByText('Last edited')).toBeInTheDocument()
  expect(screen.queryByRole('textbox', { name: 'Description' })).toBeNull()
  details = { ...details, description: 'How we ship' }
  a.link().reply({ type: 'details' })
  sync()
  expect(await screen.findByText('How we ship')).toBeInTheDocument()
})

test('moving a shape while someone renames it keeps both changes', async () => {
  existing(node('Box'))
  const a = await join(ada)
  const b = await join(lin)
  drag(a.shape('Rectangle: Box'), { x: 100, y: 100 }, { x: 250, y: 200 })
  b.write('Rectangle: Box', 'Renamed')
  const moved = a.at('Rectangle: Box')
  sync()
  for (const person of [a, b]) {
    expect(person.shapes()).toEqual(['Rectangle: Renamed'])
    expect(person.at('Rectangle: Renamed')).toBe(moved)
  }
})

test('when two people rename one shape, both end with the one saved last', async () => {
  existing(node('Box'))
  const a = await join(ada)
  const b = await join(lin)
  a.write('Rectangle: Box', 'From Ada')
  b.write('Rectangle: Box', 'From Lin')
  // Each sees their own until the server decides.
  expect([a.shapes(), b.shapes()]).toEqual([['Rectangle: From Ada'], ['Rectangle: From Lin']])
  act(() => {
    b.link().deliverUp()
    a.link().deliverUp()
  })
  sync()
  expect([a.shapes(), b.shapes()]).toEqual([['Rectangle: From Ada'], ['Rectangle: From Ada']])
})

test('a change that clashes is undone and explained, until the next edit', async () => {
  existing(node('Box'), node('Other', { x: 400 }))
  const a = await join(ada)
  const b = await join(lin)
  fireEvent.click(a.view.getByRole('button', { name: 'Connectors' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Arrow' }))
  const handle = (name: string) => a.shape(name).querySelector('.react-flow__handle')!
  // Lin's deletion reaches the server before Ada's connector.
  act(() => {
    b.link().up.push({ type: 'submit', opId: 'lins', changes: [remove('Other')] })
    b.link().deliverUp()
  })
  fireEvent.click(handle('Rectangle: Box'))
  fireEvent.click(handle('Rectangle: Other'))
  expect(a.canvas.querySelectorAll('.react-flow__edge')).toHaveLength(1)
  sync()
  expect(a.canvas.querySelectorAll('.react-flow__edge')).toHaveLength(0)
  expect(a.view.getByRole('alert')).toHaveTextContent('Your last change was undone')
  expect(b.view.queryByRole('alert')).toBeNull()
  expect(a.shapes()).toEqual(b.shapes())

  fireEvent.click(a.view.getByRole('button', { name: 'Select' }))
  a.write('Rectangle: Box', 'Next')
  expect(a.view.queryByRole('alert')).toBeNull()
})

test('someone offline keeps drawing, and it all merges when they are back', async () => {
  existing(node('Box'), node('Other', { x: 400 }))
  const a = await join(ada)
  const b = await join(lin)
  networkDown = true
  act(() => b.link().drop())
  expect(b.status()).toBe('Offline')
  b.write('Rectangle: Box', 'Offline work')
  expect(b.status()).toBe('Offline, 1 unsaved change')
  await waitFor(() => expect(b.status()).toBe('Offline, 1 change kept on this device'))
  b.write('Rectangle: Offline work', 'More of it')
  await waitFor(() => expect(b.status()).toBe('Offline, 2 changes kept on this device'))
  a.write('Rectangle: Other', 'Meanwhile')
  sync()
  expect(a.shapes()).toEqual(['Rectangle: Box', 'Rectangle: Meanwhile'])

  const connections = board1.links.length
  networkDown = false
  act(() => void window.dispatchEvent(new Event('online')))
  await waitFor(() => expect(board1.links[connections]?.up).toHaveLength(1))
  sync()
  expect(b.status()).toBe('Saved')
  const expected = ['Rectangle: More of it', 'Rectangle: Meanwhile']
  expect([a.shapes(), b.shapes()]).toEqual([expected, expected])
})

test('leaving the board while offline loses nothing', async () => {
  existing(node('Box'))
  const a = await join(ada)
  const b = await join(lin)
  networkDown = true
  act(() => b.link().drop())
  b.write('Rectangle: Box', 'Offline work')
  fireEvent.click(b.view.getByRole('link', { name: 'Your boards' }))
  expect(await b.view.findByRole('heading', { name: 'Your boards' })).toBeInTheDocument()
  sync()
  expect(a.shapes()).toEqual(['Rectangle: Box'])

  networkDown = false
  const again = await join(lin)
  expect(again.status()).toBe('Saved')
  expect([a.shapes(), again.shapes()]).toEqual([['Rectangle: Offline work'], ['Rectangle: Offline work']])
})

test('being logged out without storage says what would be lost', async () => {
  existing(node('Box'))
  vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(() => {
    throw new Error('Storage is full')
  })
  const b = await join(lin)
  b.write('Rectangle: Box', 'Not saved yet')
  api.use(http.post('/api/boards/b1/ticket', () => new HttpResponse(null, { status: 401 })))
  act(() => b.link().drop({ code: 4001 }))
  await waitFor(() => expect(b.status()).toMatch(/in another tab to save 1 unsaved change$/), { timeout: 5000 })
})

test('a viewer sees everything but has no tools', async () => {
  existing(node('Box'), node('Other', { x: 400 }), connector('c', 'Box', 'Other', { label: 'uses' }))
  const a = await join(ada)
  const b = await join(lin, 'viewer')
  expect(b.view.queryByRole('toolbar')).toBeNull()
  expect(b.view.queryByRole('button', { name: 'Settings' })).toBeNull()
  expect(b.view.getByText('uses')).toBeInTheDocument()
  a.write('Rectangle: Box', 'Changed')
  sync()
  expect(b.shapes()).toEqual(['Connector: uses', 'Rectangle: Changed', 'Rectangle: Other'])
})

test('losing access ends the session and says so', async () => {
  const b = await join(lin)
  act(() => b.link().drop({ code: 4404 }))
  expect(b.status()).toMatch(/no longer have access/)
  expect(b.view.queryByRole('toolbar')).toBeNull()
  expect(b.view.queryByRole('button', { name: 'Share' })).toBeNull()
})

test('being logged out from elsewhere says so and pauses editing', async () => {
  existing(node('Box'))
  const a = await join(ada)
  const b = await join(lin)
  b.write('Rectangle: Box', 'Not saved yet')
  api.use(http.post('/api/boards/b1/ticket', () => new HttpResponse(null, { status: 401 })))
  act(() => {
    a.link().drop({ code: 4001 })
    b.link().drop({ code: 4001 })
  })
  const slow = { timeout: 5000 }
  const message = 'You were logged out. Log in again in another tab to'
  await waitFor(() => expect(a.status()).toBe(`${message} continue`), slow)
  await waitFor(() => expect(b.status()).toBe(`${message} send 1 change kept on this device`), slow)
  expect(a.view.queryByRole('toolbar')).toBeNull()
})

test('dragging a tool out of the toolbar adds it for everyone', async () => {
  const a = await join(ada)
  const b = await join(lin)
  const pointer = { clientX: 10, clientY: 10, button: 0, isPrimary: true }
  fireEvent.pointerDown(a.view.getByRole('button', { name: 'Text box' }), pointer)
  fireEvent.pointerMove(window, { clientX: 200, clientY: 200 })
  expect(screen.getByTestId('tool-ghost')).toBeInTheDocument()
  vi.spyOn(document, 'elementFromPoint').mockReturnValueOnce(a.canvas)
  fireEvent.pointerUp(window, { clientX: 300, clientY: 200 })
  expect(screen.queryByTestId('tool-ghost')).toBeNull()
  retype(a.view.getByRole('textbox', { name: 'Text' }), 'Dropped')
  fireEvent.blur(a.view.getByRole('textbox', { name: 'Text' }))
  sync()
  expect(b.shapes()).toEqual(['Text box: Dropped'])
})
