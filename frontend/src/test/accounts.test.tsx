import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { redirectSearch } from '@/src/lib/redirect'
import { boardsWithUnsent, unsentEdits } from '@/src/sync/unsent'
import { board, boardList, openApp, signedIn, signedOut } from './app'
import { create, node } from './elements'
import { server } from './server'

test('a signed-out visitor is asked to sign up or log in', async () => {
  server.use(signedOut)
  openApp('/')
  expect(await screen.findByRole('link', { name: 'Sign up' })).toHaveAttribute('href', '/signup')
  expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/login')
  expect(screen.queryByText(/guest/i)).toBeNull()
})

test('someone who is remembered goes straight to their boards', async () => {
  server.use(signedIn, boardList())
  const { router } = openApp('/')
  expect(await screen.findByText('Signed in as Ada')).toBeVisible()
  expect(router.state.location.pathname).toBe('/boards')
})

test.each(['/boards', '/boards/b1'])('%s asks a signed-out visitor to log in, then returns there', async (path) => {
  server.use(signedOut)
  const { router } = openApp(path)
  const back = `?redirect=${encodeURIComponent(path)}`
  expect(await screen.findByRole('link', { name: 'Log in with Google' })).toHaveAttribute(
    'href',
    `/api/auth/start/google${back}`
  )
  expect(screen.getByRole('link', { name: 'Log in with GitHub' })).toHaveAttribute(
    'href',
    `/api/auth/start/github${back}`
  )
  expect(router.state.location.pathname).toBe('/login')

  // Someone new still gets there.
  await userEvent.click(screen.getByRole('link', { name: 'Sign up' }))
  expect(await screen.findByRole('link', { name: 'Sign up with Google' })).toHaveAttribute(
    'href',
    `/api/auth/start/google${back}`
  )
})

test('people can sign up with Google or GitHub', async () => {
  server.use(signedOut)
  openApp('/signup')
  const google = await screen.findByRole('link', { name: 'Sign up with Google' })
  expect(google).toHaveAttribute('href', '/api/auth/start/google')
  expect(screen.getByRole('link', { name: 'Sign up with GitHub' })).toHaveAttribute('href', '/api/auth/start/github')
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByRole('link', { name: 'Log in' })).toBeVisible()
})

test.each([
  ['access_denied', /cancelled/],
  ['email_unverified', /isn't verified/],
  ['email_taken', /different login/],
  ['constructor', /didn't work/]
])('coming back with %s explains itself', async (error, message) => {
  server.use(signedOut)
  openApp(`/login?redirect=/boards/b1&error=${error}`)
  expect(await screen.findByRole('alert')).toHaveTextContent(message)
  // Trying again still goes to the same place.
  expect(screen.getByRole('link', { name: 'Log in with Google' })).toHaveAttribute(
    'href',
    '/api/auth/start/google?redirect=%2Fboards%2Fb1'
  )
})

test.each(['/login', '/signup'])('someone who is logged in skips %s', async (path) => {
  server.use(
    signedIn,
    boardList(),
    http.get('/api/boards/b1', () => HttpResponse.json(board('b1', 'Payments')))
  )
  openApp(path)
  expect(await screen.findByText('Signed in as Ada')).toBeVisible()
  const { router } = openApp(`${path}?redirect=/boards/b1`)
  await waitFor(() => expect(router.state.location.pathname).toBe('/boards/b1'))
})

test('logging out reloads the site, so nothing private stays in memory', async () => {
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, origin: window.location.origin, assign })
  server.use(
    signedIn,
    boardList(),
    http.post('/api/auth/logout', () => new HttpResponse(null, { status: 204 }))
  )
  openApp('/boards')
  await userEvent.click(await screen.findByRole('button', { name: 'Account' }))
  expect(await screen.findByText('ada@example.com')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Log out' }))
  await waitFor(() => expect(assign).toHaveBeenCalledWith('/'))
})

test('logging out asks before it drops unsent edits', async () => {
  await unsentEdits('u1', 'b1').add([{ opId: 'a', changes: [create(node('n'))] }])
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, origin: window.location.origin, assign })
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  server.use(
    signedIn,
    boardList(),
    http.post('/api/auth/logout', () => new HttpResponse(null, { status: 204 }))
  )
  openApp('/boards')
  await userEvent.click(await screen.findByRole('button', { name: 'Account' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Log out' }))
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1))
  expect(await boardsWithUnsent('u1')).toEqual(['b1'])
  expect(assign).not.toHaveBeenCalled()

  await userEvent.click(screen.getByRole('button', { name: 'Log out' }))
  await waitFor(() => expect(assign).toHaveBeenCalledWith('/'))
  expect(await boardsWithUnsent('u1')).toEqual([])
})

test('people can log out of a browser that stores nothing', async () => {
  vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => {
    throw new Error('Refused')
  })
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, origin: window.location.origin, assign })
  server.use(
    signedIn,
    boardList(),
    http.post('/api/auth/logout', () => new HttpResponse(null, { status: 204 }))
  )
  openApp('/boards')
  await userEvent.click(await screen.findByRole('button', { name: 'Account' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Log out' }))
  await waitFor(() => expect(assign).toHaveBeenCalledWith('/'))
})

test('deleting an account asks first, then reloads the site', async () => {
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, origin: window.location.origin, assign })
  document.cookie = 'XSRF-TOKEN=token-1'
  const csrf: unknown[] = []
  server.use(
    signedIn,
    boardList(),
    http.post('/api/me/delete', ({ request }) => {
      csrf.push(request.headers.get('X-XSRF-TOKEN'))
      return csrf.length === 1
        ? HttpResponse.json({ detail: 'Try again later' }, { status: 503 })
        : new HttpResponse(null, { status: 204 })
    })
  )
  openApp('/boards')
  await userEvent.click(await screen.findByRole('button', { name: 'Account' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Delete account' }))
  expect(screen.getByText(/every board you own/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByText(/every board you own/)).toBeNull()
  expect(csrf).toEqual([])

  await userEvent.click(screen.getByRole('button', { name: 'Delete account' }))
  await userEvent.click(screen.getByRole('button', { name: 'Delete my account' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Try again later')
  expect(assign).not.toHaveBeenCalled()

  await userEvent.click(screen.getByRole('button', { name: 'Delete my account' }))
  await waitFor(() => expect(assign).toHaveBeenCalledWith('/'))
  expect(csrf).toEqual(['token-1', 'token-1'])
})

test('someone gives their AI a key, and takes it back', async () => {
  let createdAt: string | null = null
  let failing = true
  server.use(
    signedIn,
    boardList(),
    http.get('/api/me/key', () => HttpResponse.json({ createdAt })),
    http.post('/api/me/key', () => {
      if (failing) return HttpResponse.json({ detail: 'Try again later' }, { status: 503 })
      createdAt = '2026-12-27T12:00:00Z'
      return HttpResponse.json({ key: 'diagrams_secret' }, { status: 201 })
    }),
    http.delete('/api/me/key', () => {
      createdAt = null
      return new HttpResponse(null, { status: 204 })
    })
  )
  openApp('/boards')
  const openAi = async () => {
    await userEvent.click(await screen.findByRole('button', { name: 'Account' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Connect an AI' }))
  }
  await openAi()
  await userEvent.click(await screen.findByRole('button', { name: 'Make a key' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Try again later')
  failing = false
  await userEvent.click(screen.getByRole('button', { name: 'Make a key' }))

  const command = await screen.findByLabelText<HTMLInputElement>('Command for Claude Code')
  expect(command.value).toBe(
    `claude mcp add --transport http diagrams ${window.location.origin}/mcp --header "Authorization: Bearer diagrams_secret"`
  )
  fireEvent.focus(command)
  expect(command.selectionEnd).toBe(command.value.length)
  const writeText = vi.fn(async () => {})
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  vi.useFakeTimers()
  const copy = screen.getByRole('button', { name: 'Copy key, for other apps' })
  await act(async () => fireEvent.click(copy))
  expect(writeText).toHaveBeenCalledWith('diagrams_secret')
  expect(copy).toHaveTextContent('Copied')
  act(() => vi.advanceTimersByTime(2000))
  expect(copy).toHaveTextContent('Copy')
  vi.useRealTimers()

  // Coming back, the key can't be seen again, only replaced or removed.
  await userEvent.click(screen.getByRole('button', { name: 'Back' }))
  await userEvent.click(screen.getByRole('button', { name: 'Connect an AI' }))
  expect(await screen.findByText(/You made a key on/)).toBeInTheDocument()
  expect(screen.queryByLabelText('Command for Claude Code')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Replace key' }))
  await screen.findByLabelText('Command for Claude Code')
  await userEvent.click(screen.getByRole('button', { name: 'Remove key' }))
  expect(await screen.findByRole('button', { name: 'Make a key' })).toBeInTheDocument()
  expect(screen.queryByLabelText('Command for Claude Code')).toBeNull()
})

test('redirects stay on this site', () => {
  expect(redirectSearch({ redirect: '/boards/b1' })).toEqual({ redirect: '/boards/b1' })
  for (const redirect of ['//evil.com', '/\\evil.com', '/\t/evil.com', 'https://evil.com', 'javascript:alert(1)', 5]) {
    expect(redirectSearch({ redirect })).toEqual({})
  }
})
