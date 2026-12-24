import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { redirectSearch } from '@/src/lib/redirect'
import { ada, board, boardList, openApp, signedIn, signedOut } from './app'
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
  server.use(
    signedOut,
    boardList(),
    http.get('/api/boards/b1', () => HttpResponse.json(board('b1', 'Payments'))),
    http.post('/api/auth/login', () => HttpResponse.json(ada))
  )
  const { router } = openApp(path)
  await userEvent.type(await screen.findByLabelText('Email'), 'ada@example.com')
  expect(router.state.location.pathname).toBe('/login')
  await userEvent.type(screen.getByLabelText('Password'), 'correct horse')
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }))
  await waitFor(() => expect(router.state.location.pathname).toBe(path))
})

test('a failed login explains itself, and a good one shows the account', async () => {
  let attempts = 0
  server.use(
    signedOut,
    boardList(),
    http.post('/api/auth/login', () =>
      attempts++ === 0
        ? HttpResponse.json({ detail: 'Wrong email or password' }, { status: 401 })
        : HttpResponse.json(ada)
    )
  )
  const { router } = openApp('/login')
  await userEvent.type(await screen.findByLabelText('Email'), 'ada@example.com')
  await userEvent.type(screen.getByLabelText('Password'), 'correct horse')
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password')

  await userEvent.click(screen.getByRole('button', { name: 'Log in' }))
  expect(await screen.findByText('Signed in as Ada')).toBeVisible()
  expect(router.state.location.pathname).toBe('/boards')
})

test('signing up takes the emailed code, echoing the CSRF cookie', async () => {
  document.cookie = 'XSRF-TOKEN=token-1'
  let csrf: string | null = null
  let sent: unknown
  let verified: unknown
  server.use(
    signedOut,
    boardList(),
    http.post('/api/auth/signup', async ({ request }) => {
      csrf = request.headers.get('X-XSRF-TOKEN')
      sent = await request.json()
      return HttpResponse.json({ id: 's1' }, { status: 202 })
    }),
    http.post('/api/auth/verify', async ({ request }) => {
      verified = await request.json()
      return HttpResponse.json(ada, { status: 201 })
    })
  )
  openApp('/signup')
  await userEvent.type(await screen.findByLabelText('Username'), 'Ada')
  await userEvent.type(screen.getByLabelText('Email'), 'ada@example.com')
  await userEvent.type(screen.getByLabelText('Password'), 'correct horse')
  await userEvent.click(screen.getByRole('button', { name: 'Sign up' }))
  await userEvent.type(await screen.findByLabelText('Code'), '123456')
  expect(screen.getByText('ada@example.com')).toBeVisible()
  expect(csrf).toBe('token-1')
  expect(sent).toEqual({ displayName: 'Ada', email: 'ada@example.com', password: 'correct horse' })
  await userEvent.click(screen.getByRole('button', { name: 'Finish signing up' }))
  expect(await screen.findByText('Signed in as Ada')).toBeVisible()
  expect(verified).toEqual({ id: 's1', code: '123456' })
})

test('a wrong code explains itself, and a new one or another email can be used', async () => {
  let signUps = 0
  const verified: unknown[] = []
  server.use(
    signedOut,
    http.post('/api/auth/signup', () => HttpResponse.json({ id: `s${++signUps}` }, { status: 202 })),
    http.post('/api/auth/verify', async ({ request }) => {
      verified.push(await request.json())
      return HttpResponse.json({ detail: 'That code is wrong' }, { status: 400 })
    })
  )
  openApp('/signup')
  await userEvent.type(await screen.findByLabelText('Username'), 'Ada')
  await userEvent.type(screen.getByLabelText('Email'), 'typo@example.com')
  await userEvent.type(screen.getByLabelText('Password'), 'correct horse')
  await userEvent.click(screen.getByRole('button', { name: 'Sign up' }))
  await userEvent.type(await screen.findByLabelText('Code'), '000000')
  await userEvent.click(screen.getByRole('button', { name: 'Finish signing up' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('That code is wrong')

  await userEvent.click(screen.getByRole('button', { name: 'Send a new code' }))
  expect(await screen.findByRole('status')).toHaveTextContent('We sent a new code')
  expect(screen.queryByRole('alert')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Finish signing up' }))
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(verified).toEqual([
    { id: 's1', code: '000000' },
    { id: 's2', code: '000000' }
  ])

  await userEvent.click(screen.getByRole('button', { name: 'Change email' }))
  expect(screen.getByLabelText('Username')).toHaveValue('Ada')
  expect(screen.getByLabelText('Email')).toHaveValue('typo@example.com')
  expect(screen.getByLabelText('Password')).toHaveValue('')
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

test('redirects stay on this site', () => {
  expect(redirectSearch({ redirect: '/boards/b1' })).toEqual({ redirect: '/boards/b1' })
  for (const redirect of ['//evil.com', '/\\evil.com', '/\t/evil.com', 'https://evil.com', 'javascript:alert(1)', 5]) {
    expect(redirectSearch({ redirect })).toEqual({})
  }
})
