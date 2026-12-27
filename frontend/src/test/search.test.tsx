import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { beforeEach, expect, test, vi } from 'vitest'
import { boardKeys } from '@/src/api/boards'
import type { SearchResult } from '@/src/api/search'
import { ada, board, boardList, openApp, signedIn } from './app'
import { node } from './elements'
import { server } from './server'
import { FakeServer, Link } from './sync/fake-server'

let asked: (string | null)[]

beforeEach(() => {
  asked = []
  server.use(signedIn, boardList(board('b1', 'Payments')))
})

const answer = (items: SearchResult[]) =>
  http.get('/api/search', ({ request }) => {
    asked.push(new URL(request.url).searchParams.get('q'))
    return HttpResponse.json({ items })
  })

const box = () => screen.findByRole('searchbox', { name: 'Search your boards' })

test('results lead to the board and to the text on it', async () => {
  server.use(
    answer([
      { boardId: 'b2', title: 'Checkout', texts: [{ elementId: 'e1', label: 'Payment retries' }] },
      { boardId: 'b3', title: 'Pay day', texts: [] }
    ])
  )
  openApp('/boards')
  await userEvent.type(await box(), ' pay & go ')
  const results = await screen.findByRole('list', { name: 'Search results' })
  expect(within(results).getByRole('link', { name: 'Checkout' })).toHaveAttribute('href', '/boards/b2')
  expect(within(results).getByRole('link', { name: 'Payment retries' })).toHaveAttribute('href', '/boards/b2?at=e1')
  expect(within(results).getAllByRole('link')).toHaveLength(3)
  expect(screen.queryByRole('link', { name: 'Payments' })).toBeNull()
  // Only once typing paused.
  expect(asked).toEqual(['pay & go'])

  await userEvent.clear(await box())
  expect(screen.getByRole('link', { name: 'Payments' })).toBeVisible()
})

test('says when it is searching and when there is nothing', async () => {
  server.use(answer([]))
  openApp('/boards')
  await userEvent.type(await box(), 'zebra')
  expect(screen.getByText('Searching')).toBeVisible()
  expect(await screen.findByText('Nothing found.')).toBeVisible()
})

test('says why a search failed', async () => {
  server.use(http.get('/api/search', () => HttpResponse.json({ detail: 'Too long' }, { status: 400 })))
  openApp('/boards')
  await userEvent.type(await box(), 'a')
  expect(await screen.findByRole('alert')).toHaveTextContent('Too long')
})

/** Opens the board with two shapes on it, at this address. */
async function openBoard(address: string) {
  const live = new FakeServer()
  live.document = new Map([node('e1', { label: 'Payment retries' }), node('e2')].map((shape) => [shape.id, shape]))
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
  server.use(http.post('/api/boards/b1/ticket', () => HttpResponse.json({ ticket: 'ticket' })))
  const { router, queryClient } = openApp('/', ada)
  queryClient.setQueryData(boardKeys.detail('b1'), board('b1', 'Payments'))
  await act(() => router.navigate({ href: address }))
  await waitFor(() => expect(live.links[0]?.up).toHaveLength(1))
  act(() => live.flush())
}

test('the text that was clicked is selected on the board', async () => {
  await openBoard('/boards/b1?at=e1')
  expect(screen.getByRole('group', { name: 'Rectangle: Payment retries' })).toHaveClass('selected')
  expect(screen.getByRole('group', { name: 'Rectangle: e2' })).not.toHaveClass('selected')
})

test('an address with something else in place of an element just opens the board', async () => {
  await openBoard('/boards/b1?at=5')
  expect(screen.getByRole('group', { name: 'Rectangle: Payment retries' })).not.toHaveClass('selected')
})
