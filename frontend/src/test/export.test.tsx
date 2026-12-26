import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { boardKeys } from '@/src/api/boards'
import type { Export } from '@/src/api/exports'
import { ada, board, openApp } from './app'
import { node } from './elements'
import { server as api } from './server'
import { FakeServer, Link } from './sync/fake-server'
import { retype } from './typing'

let live: FakeServer
/** What the server says each time the browser checks. The last one repeats. */
let answers: Partial<Export>[]
let requested: unknown[]
let downloads: string[]

beforeEach(() => {
  live = new FakeServer()
  live.document = new Map([['a', node('a')]])
  answers = [{ status: 'done' }]
  requested = []
  downloads = []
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
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push(this.getAttribute('href')!)
  })
  api.use(
    http.post('/api/boards/b1/ticket', () => HttpResponse.json({ ticket: 'ticket' })),
    http.post('/api/boards/b1/join', () => HttpResponse.json(board('b1', 'Plan', 'viewer'))),
    http.get('/api/boards/b1/versions', () =>
      HttpResponse.json({
        items: [{ seq: 1, edits: 1, people: [ada], savedAt: '2026-12-20T12:00:00Z' }],
        nextBefore: null
      })
    ),
    http.get('/api/boards/b1/versions/1', () => HttpResponse.json({ seq: 1, elements: [node('old')] })),
    http.post('/api/boards/b1/exports', async ({ request }) => {
      requested.push(await request.json())
      return HttpResponse.json({ id: `e${requested.length}`, status: 'queued', error: null }, { status: 202 })
    }),
    http.get('/api/boards/b1/exports/:id', ({ params }) =>
      HttpResponse.json({ id: params.id, error: null, ...(answers.length > 1 ? answers.shift() : answers[0]) })
    )
  )
})

afterEach(() => void vi.restoreAllMocks())

const sync = () => act(() => live.flush())
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

async function open(role: 'owner' | 'viewer' = 'owner') {
  const app = openApp('/', ada)
  app.queryClient.setQueryData(boardKeys.detail('b1'), board('b1', 'Plan', role))
  await act(() => app.router.navigate({ to: '/boards/$boardId', params: { boardId: 'b1' } }))
  await waitFor(() => expect(live.links[0]?.up).toHaveLength(1))
  sync()
  click('Export')
  await screen.findByRole('button', { name: 'PNG' })
}

test('a viewer exports the board, which downloads by itself once it is ready', async () => {
  answers = [{ status: 'running' }, { status: 'done' }]
  await open('viewer')
  click('PNG')
  expect(await screen.findByText('Preparing your PNG…')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'PDF' })).toBeDisabled()
  expect(downloads).toEqual([])

  const again = await screen.findByRole('link', { name: 'Download again' }, { timeout: 3000 })
  expect(again).toHaveAttribute('href', '/api/boards/b1/exports/e1/file')
  expect(screen.getByText(/Your PNG is ready/)).toBeInTheDocument()
  expect(downloads).toEqual(['/api/boards/b1/exports/e1/file'])

  // Closing and opening the menu isn't another export.
  click('Export')
  click('Export')
  expect(downloads).toHaveLength(1)
  click('SVG')
  await waitFor(() => expect(downloads).toEqual([downloads[0], '/api/boards/b1/exports/e2/file']))
  expect(requested).toEqual([{ format: 'png' }, { format: 'svg' }])
})

test('a failed export says why and can be tried again', async () => {
  answers = [{ status: 'failed', error: 'This board is too large to export' }]
  await open()
  click('PDF')
  expect(await screen.findByRole('alert')).toHaveTextContent('This board is too large to export')
  expect(downloads).toEqual([])
  answers = [{ status: 'done' }]
  click('PDF')
  await waitFor(() => expect(downloads).toHaveLength(1))
  expect(screen.queryByRole('alert')).toBeNull()
})

test('being refused, or losing access while waiting, is shown', async () => {
  await open()
  api.use(
    http.post('/api/boards/b1/exports', () => HttpResponse.json({ detail: 'Try again later' }, { status: 429 }), {
      once: true
    }),
    http.get('/api/boards/b1/exports/:id', () => HttpResponse.json({ detail: 'Board not found' }, { status: 404 }))
  )
  click('PNG')
  expect(await screen.findByRole('alert')).toHaveTextContent('Try again later')
  click('PNG')
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Board not found'))
  expect(screen.getByRole('button', { name: 'PNG' })).toBeEnabled()
})

test('an empty board cannot be exported', async () => {
  live.document = new Map()
  await open()
  expect(screen.getByText('There is nothing on this board yet.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'PNG' })).toBeDisabled()
})

test('changes have to be saved first', async () => {
  await open()
  click('Export')
  fireEvent.doubleClick(screen.getByRole('group', { name: 'Rectangle: a' }))
  retype(screen.getByRole('textbox', { name: 'Text' }), 'New name')
  fireEvent.blur(screen.getByRole('textbox', { name: 'Text' }))
  click('Export')
  expect(await screen.findByText('Your latest changes are still being saved.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'PNG' })).toBeDisabled()
  sync()
  expect(screen.queryByText('Your latest changes are still being saved.')).toBeNull()
  expect(screen.getByRole('button', { name: 'PNG' })).toBeEnabled()
})

test('an old version cannot be exported', async () => {
  await open()
  click('History')
  fireEvent.click(await screen.findByRole('button', { name: /1 edit/ }))
  click('Export')
  expect(await screen.findByText('Close the history to export the board as it is now.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'SVG' })).toBeDisabled()
})
