import { QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import type { Board } from '@/src/api/boards'
import { createAppRouter, createQueryClient } from '@/src/router'
import { server } from './server'

const user = { id: 'u1', displayName: 'Ada', color: '#3e63dd', guest: true }

function board(id: string, title: string, role: Board['role'] = 'owner'): Board {
  const time = '2026-12-22T12:00:00Z'
  return { id, title, role, linkAccess: 'none', createdAt: time, updatedAt: time, expiresAt: null }
}

const signedIn = http.get('/api/me', () => HttpResponse.json(user))
const list = (...items: Board[]) =>
  http.get('/api/boards', () => HttpResponse.json({ items: [...items], nextCursor: null }))

function open(path: string) {
  const queryClient = createQueryClient()
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [path] }))
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  return router
}

test('a signed-out visitor becomes a guest, echoing the CSRF cookie', async () => {
  document.cookie = 'XSRF-TOKEN=token-1'
  let csrf: string | null = null
  server.use(
    http.get('/api/me', () => new HttpResponse(null, { status: 401 })),
    http.post('/api/auth/guest', ({ request }) => {
      csrf = request.headers.get('X-XSRF-TOKEN')
      return HttpResponse.json(user, { status: 201 })
    }),
    list()
  )
  open('/boards')
  expect(await screen.findByText('Signed in as Ada')).toBeVisible()
  expect(screen.getByText(/No boards yet/)).toBeVisible()
  expect(csrf).toBe('token-1')
})

test('creating a board opens it without fetching it again', async () => {
  // There is no handler for GET /api/boards/b1, so fetching it would fail the page.
  server.use(
    signedIn,
    list(),
    http.post('/api/boards', () => HttpResponse.json(board('b1', 'Untitled board'), { status: 201 }))
  )
  const router = open('/boards')
  await userEvent.click(await screen.findByRole('button', { name: 'New board' }))
  expect(await screen.findByRole('heading', { name: 'Untitled board' })).toBeVisible()
  expect(router.state.location.pathname).toBe('/boards/b1')
})

test('a rename shows immediately and rolls back when the server refuses', async () => {
  let respond = () => {}
  const held = new Promise<void>((resolve) => (respond = resolve))
  server.use(
    signedIn,
    list(board('b1', 'Payments')),
    http.patch('/api/boards/b1', async () => {
      await held
      return HttpResponse.json({ detail: 'This needs the editor role' }, { status: 403 })
    })
  )
  open('/boards')
  await userEvent.click(await screen.findByRole('button', { name: 'Rename Payments' }))
  const input = screen.getByRole('textbox', { name: 'Board title' })
  await userEvent.clear(input)
  await userEvent.type(input, 'Billing{Enter}')

  expect(await screen.findByRole('link', { name: 'Billing' })).toBeVisible()
  respond()
  expect(await screen.findByRole('alert')).toHaveTextContent('This needs the editor role')
  expect(screen.getByRole('link', { name: 'Payments' })).toBeVisible()
})

test('deleting asks first and removes the row', async () => {
  let boards = [board('b1', 'Payments'), board('b2', 'Search')]
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  server.use(
    signedIn,
    http.get('/api/boards', () => HttpResponse.json({ items: boards, nextCursor: null })),
    http.delete('/api/boards/b1', () => {
      boards = boards.slice(1)
      return new HttpResponse(null, { status: 204 })
    })
  )
  open('/boards')
  const button = await screen.findByRole('button', { name: 'Delete Payments' })
  await userEvent.click(button)
  expect(screen.getByRole('link', { name: 'Payments' })).toBeVisible()
  await userEvent.click(button)
  await waitFor(() => expect(screen.queryByRole('link', { name: 'Payments' })).toBeNull())
  expect(screen.getByRole('link', { name: 'Search' })).toBeVisible()
  expect(confirm).toHaveBeenCalledTimes(2)
})

test('viewers can leave, but get no rename or delete controls', async () => {
  server.use(signedIn, list(board('b1', 'Payments', 'viewer')))
  open('/boards')
  expect(await screen.findByRole('link', { name: 'Payments' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Leave Payments' })).toBeVisible()
  expect(screen.queryByRole('button', { name: /(Rename|Delete) Payments/ })).toBeNull()
})

test('more boards load from the next cursor', async () => {
  server.use(
    signedIn,
    http.get('/api/boards', ({ request }) =>
      new URL(request.url).searchParams.get('cursor') === 'c1'
        ? HttpResponse.json({ items: [board('b2', 'Search')], nextCursor: null })
        : HttpResponse.json({ items: [board('b1', 'Payments')], nextCursor: 'c1' })
    )
  )
  open('/boards')
  await userEvent.click(await screen.findByRole('button', { name: 'Show more' }))
  expect(await screen.findByRole('link', { name: 'Search' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'Payments' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
})

test('a missing board explains itself', async () => {
  server.use(
    signedIn,
    http.get('/api/boards/nope', () => HttpResponse.json({ detail: 'Board not found' }, { status: 404 }))
  )
  open('/boards/nope')
  expect(await screen.findByText('Board not found')).toBeVisible()
})
