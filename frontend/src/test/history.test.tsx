import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, expect, test, vi } from 'vitest'
import { boardKeys, type Role } from '@/src/api/boards'
import type { Version } from '@/src/api/history'
import { ada, board, lin, openApp } from './app'
import { connector, node } from './elements'
import { server as api } from './server'
import { FakeServer, Link } from './sync/fake-server'

let live: FakeServer

const version = (seq: number, edits: number, ...people: Version['people']): Version => ({
  seq,
  edits,
  people,
  savedAt: '2026-12-20T12:00:00Z'
})

beforeEach(() => {
  live = new FakeServer()
  live.document = new Map([node('kept', { label: 'New name' }), node('added')].map((element) => [element.id, element]))
  vi.stubGlobal(
    'WebSocket',
    class {
      constructor() {
        const link = new Link(live)
        live.links.push(link)
        queueMicrotask(() => link.onopen?.())
        return link
      }
    }
  )
  api.use(
    http.post('/api/boards/b1/ticket', () => HttpResponse.json({ ticket: 'ticket' })),
    http.post('/api/boards/b1/join', () => HttpResponse.json(board('b1', 'Plan', 'editor'))),
    http.get('/api/boards/b1/versions', ({ request }) =>
      HttpResponse.json(
        new URL(request.url).searchParams.get('before') === '7'
          ? { items: [version(3, 1, ada)], nextBefore: null }
          : { items: [version(9, 4, ada, lin), version(7, 2, lin)], nextBefore: 7 }
      )
    ),
    http.get('/api/boards/b1/versions/3', () =>
      HttpResponse.json({
        seq: 3,
        elements: [node('kept'), node('gone', { x: 400 }), connector('line', 'kept', 'gone')]
      })
    )
  )
})

const sync = () => act(() => live.flush())
const shapes = () =>
  screen
    .queryAllByRole('group')
    .map((group) => group.getAttribute('aria-label'))
    .sort()

async function open(role: Role = 'owner') {
  const app = openApp('/', ada)
  app.queryClient.setQueryData(boardKeys.detail('b1'), board('b1', 'Plan', role))
  await act(() => app.router.navigate({ to: '/boards/$boardId', params: { boardId: 'b1' } }))
  await waitFor(() => expect(live.links[0]?.up).toHaveLength(1))
  sync()
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const past = ['Connector', 'Rectangle: gone', 'Rectangle: kept']
const present = ['Rectangle: New name', 'Rectangle: added']

async function openOldest() {
  click('History')
  const panel = within(screen.getByRole('complementary', { name: 'History' }))
  expect(await panel.findByRole('button', { name: /4 edits/ })).toHaveTextContent('Ada, Lin')
  click('Show more')
  fireEvent.click(await panel.findByRole('button', { name: /1 edit/ }))
}

test('an old version can be looked at without changing anything', async () => {
  await open()
  await openOldest()
  await waitFor(() => expect(shapes()).toEqual(past))
  expect(screen.queryByRole('toolbar')).toBeNull()
  fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })

  click('Now')
  expect(shapes()).toEqual(present)
  expect(screen.getByRole('toolbar', { name: 'Drawing tools' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Restore this version' })).toBeNull()
  sync()
  expect(live.log).toEqual([])
  click('Close history')
  expect(screen.queryByRole('complementary')).toBeNull()
})

test('restoring is one edit for everyone, and can be undone and redone', async () => {
  await open()
  await openOldest()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Restore this version' })).toBeEnabled())
  click('Restore this version')
  expect(screen.queryByRole('complementary')).toBeNull()
  sync()
  expect(live.log).toHaveLength(1)
  expect([...live.document.values()].map(({ id }) => id).sort()).toEqual(['gone', 'kept', 'line'])
  expect(live.document.get('kept')).toEqual(node('kept'))
  expect(shapes()).toEqual(past)

  click('Undo')
  sync()
  expect(shapes()).toEqual(present)
  click('Redo')
  sync()
  expect(shapes()).toEqual(past)
  fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
  sync()
  expect(shapes()).toEqual(present)
  fireEvent.keyDown(document.body, { key: 'Z', ctrlKey: true, shiftKey: true })
  sync()
  expect(shapes()).toEqual(past)
})

test('a board with no edits says so, and the button closes the panel again', async () => {
  api.use(http.get('/api/boards/b1/versions', () => HttpResponse.json({ items: [], nextBefore: null })))
  await open()
  click('History')
  expect(await screen.findByText('Edits to this board will appear here.')).toBeInTheDocument()
  click('History')
  expect(screen.queryByRole('complementary')).toBeNull()
})

test('a version that cannot be loaded says why and cannot be restored', async () => {
  api.use(
    http.get('/api/boards/b1/versions/9', () => HttpResponse.json({ detail: 'Version not found' }, { status: 404 }))
  )
  await open()
  click('History')
  fireEvent.click(await screen.findByRole('button', { name: /4 edits/ }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Version not found')
  expect(screen.getByRole('button', { name: 'Restore this version' })).toBeDisabled()
})

test('viewers have no history', async () => {
  await open('viewer')
  live.members.set('ticket', { userId: ada.id, displayName: 'Ada', color: ada.color, ai: false, role: 'viewer' })
  act(() => live.links[0].drop())
  act(() => void window.dispatchEvent(new Event('online')))
  await waitFor(() => expect(live.links[0]?.up).toHaveLength(1))
  sync()
  expect(screen.queryByRole('button', { name: 'History' })).toBeNull()
})

test('older versions load on request', async () => {
  let answer = () => {}
  await open()
  click('History')
  await screen.findByRole('button', { name: 'Show more' })
  api.use(
    http.get('/api/boards/b1/versions', async () => {
      await new Promise<void>((resolve) => (answer = resolve))
      return HttpResponse.json({ items: [version(3, 1, ada)], nextBefore: null })
    })
  )
  click('Show more')
  expect(await screen.findByRole('button', { name: 'Loading' })).toBeDisabled()
  await waitFor(() => {
    answer()
    expect(screen.queryByRole('button', { name: 'Loading' })).toBeNull()
  })
  expect(screen.getByRole('button', { name: /1 edit$|1 editA/ })).toBeInTheDocument()
})
