import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { unsentEdits } from '@/src/sync/unsent'
import { board, boardList, openApp, signedIn } from './app'
import { create, node } from './elements'
import { server } from './server'

test('creating a board opens it without fetching it again', async () => {
  // There is no handler for GET /api/boards/b1, so fetching it would fail the page.
  server.use(
    signedIn,
    boardList(),
    http.post('/api/boards', () => HttpResponse.json(board('b1', 'Untitled board'), { status: 201 }))
  )
  const { router } = openApp('/boards')
  await userEvent.click(await screen.findByRole('button', { name: 'New board' }))
  expect(await screen.findByRole('heading', { name: 'Untitled board' })).toBeVisible()
  expect(router.state.location.pathname).toBe('/boards/b1')
})

test('a rename shows immediately and rolls back when the server refuses', async () => {
  let respond = () => {}
  const held = new Promise<void>((resolve) => (respond = resolve))
  server.use(
    signedIn,
    boardList(board('b1', 'Payments')),
    http.patch('/api/boards/b1', async () => {
      await held
      return HttpResponse.json({ detail: 'This needs the editor role' }, { status: 403 })
    })
  )
  openApp('/boards')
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
  openApp('/boards')
  const button = await screen.findByRole('button', { name: 'Delete Payments' })
  await userEvent.click(button)
  expect(screen.getByRole('link', { name: 'Payments' })).toBeVisible()
  await userEvent.click(button)
  await waitFor(() => expect(screen.queryByRole('link', { name: 'Payments' })).toBeNull())
  expect(screen.getByRole('link', { name: 'Search' })).toBeVisible()
  expect(confirm).toHaveBeenCalledTimes(2)
})

test('boards with edits that others have yet to get are marked', async () => {
  await unsentEdits('u1', 'b2').add([{ opId: 'a', changes: [create(node('n'))] }])
  await unsentEdits('u2', 'b1').add([{ opId: 'b', changes: [create(node('n'))] }])
  server.use(signedIn, boardList(board('b1', 'Payments'), board('b2', 'Search')))
  openApp('/boards')
  const mark = await screen.findByText('Unsent changes')
  expect(mark.closest('li')).toHaveTextContent('Search')
})

test('viewers can leave, but get no rename or delete controls', async () => {
  server.use(signedIn, boardList(board('b1', 'Payments', 'viewer')))
  openApp('/boards')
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
  openApp('/boards')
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
  openApp('/boards/nope')
  expect(await screen.findByText('Board not found')).toBeVisible()
})

test('leaving a board asks first, and says why when it fails', async () => {
  vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true)
  let boards = [board('b1', 'Payments', 'editor')]
  let attempts = 0
  server.use(
    signedIn,
    http.get('/api/boards', () => HttpResponse.json({ items: boards, nextCursor: null })),
    http.delete('/api/boards/b1/members/u1', () => {
      if (attempts++ === 0) return HttpResponse.json({ detail: 'Try again' }, { status: 400 })
      boards = []
      return new HttpResponse(null, { status: 204 })
    })
  )
  openApp('/boards')
  const button = await screen.findByRole('button', { name: 'Leave Payments' })
  await userEvent.click(button)
  expect(attempts).toBe(0)
  await userEvent.click(button)
  expect(await screen.findByRole('alert')).toHaveTextContent('Try again')
  await userEvent.click(button)
  expect(await screen.findByText(/No boards yet/)).toBeVisible()
})

test('a board that could not be deleted comes back', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  let respond = () => {}
  const held = new Promise<void>((resolve) => (respond = resolve))
  server.use(
    signedIn,
    boardList(board('b1', 'Payments')),
    http.delete('/api/boards/b1', async () => {
      await held
      return new HttpResponse(null, { status: 403 })
    })
  )
  openApp('/boards')
  await userEvent.click(await screen.findByRole('button', { name: 'Delete Payments' }))
  await waitFor(() => expect(screen.queryByRole('link', { name: 'Payments' })).toBeNull())
  respond()
  expect(await screen.findByRole('link', { name: 'Payments' })).toBeVisible()
})

test('a rename that changes nothing is not sent', async () => {
  const renamed = vi.fn()
  server.use(
    signedIn,
    boardList(board('b1', 'Payments')),
    http.patch('/api/boards/b1', () => {
      renamed()
      return HttpResponse.json(board('b1', 'Payments'))
    })
  )
  openApp('/boards')
  for (const typed of ['Billing{Escape}', '  {Enter}', 'Payments{Enter}']) {
    await userEvent.click(await screen.findByRole('button', { name: 'Rename Payments' }))
    await userEvent.clear(screen.getByRole('textbox', { name: 'Board title' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Board title' }), typed)
    expect(await screen.findByRole('link', { name: 'Payments' })).toBeVisible()
  }
  expect(renamed).not.toHaveBeenCalled()
})

test('a successful rename keeps the new title', async () => {
  let boards = [board('b1', 'Payments'), board('b2', 'Search')]
  server.use(
    signedIn,
    http.get('/api/boards', () => HttpResponse.json({ items: boards, nextCursor: null })),
    http.patch('/api/boards/b1', () => {
      boards = [{ ...board('b1', 'Billing'), description: 'What we charge' }, boards[1]]
      return HttpResponse.json(boards[0])
    })
  )
  openApp('/boards')
  await userEvent.click(await screen.findByRole('button', { name: 'Rename Payments' }))
  await userEvent.clear(screen.getByRole('textbox', { name: 'Board title' }))
  await userEvent.type(screen.getByRole('textbox', { name: 'Board title' }), 'Billing{Enter}')
  expect(await screen.findByRole('link', { name: 'Billing' })).toBeVisible()
  expect(await screen.findByText('What we charge')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Search' })).toBeVisible()
})

test('the button says when more boards are on their way', async () => {
  let respond = () => {}
  const held = new Promise<void>((resolve) => (respond = resolve))
  server.use(
    signedIn,
    http.get('/api/boards', async ({ request }) => {
      if (!new URL(request.url).searchParams.has('cursor')) {
        return HttpResponse.json({ items: [board('b1', 'Payments')], nextCursor: 'c1' })
      }
      await held
      return HttpResponse.json({ items: [], nextCursor: null })
    })
  )
  openApp('/boards')
  await userEvent.click(await screen.findByRole('button', { name: 'Show more' }))
  expect(await screen.findByRole('button', { name: 'Loading' })).toBeDisabled()
  respond()
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Loading' })).toBeNull())
})

test('an unknown address says so', async () => {
  openApp('/nowhere')
  expect(await screen.findByText('Page not found')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Your boards' })).toHaveAttribute('href', '/boards')
})
