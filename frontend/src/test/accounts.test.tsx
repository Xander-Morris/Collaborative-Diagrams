import { QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { redirectSearch } from '@/src/lib/redirect'
import { createAppRouter, createQueryClient } from '@/src/router'
import { server } from './server'

const guest = { id: 'g1', displayName: 'Guest 1234', color: '#3e63dd', email: null, guest: true }
const ada = { id: 'u1', displayName: 'Ada', color: '#3e63dd', email: 'ada@example.com', guest: false }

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

test('a failed login explains itself, and a good one shows the account', async () => {
  let attempts = 0
  server.use(
    http.get('/api/me', () => HttpResponse.json(guest)),
    http.get('/api/boards', () => HttpResponse.json({ items: [], nextCursor: null })),
    http.post('/api/auth/login', () =>
      attempts++ === 0
        ? HttpResponse.json({ detail: 'Wrong email or password' }, { status: 401 })
        : HttpResponse.json(ada)
    )
  )
  const router = open('/login')
  await userEvent.type(await screen.findByLabelText('Email'), 'ada@example.com')
  await userEvent.type(screen.getByLabelText('Password'), 'correct horse')
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password')

  await userEvent.click(screen.getByRole('button', { name: 'Log in' }))
  expect(await screen.findByText('Signed in as Ada')).toBeVisible()
  expect(router.state.location.pathname).toBe('/boards')
})

test('someone with an account skips the login page', async () => {
  server.use(
    http.get('/api/me', () => HttpResponse.json(ada)),
    http.get('/api/boards', () => HttpResponse.json({ items: [], nextCursor: null }))
  )
  open('/login')
  expect(await screen.findByText('Signed in as Ada')).toBeVisible()
})

test('redirects stay on this site', () => {
  expect(redirectSearch({ redirect: '/boards/b1' })).toEqual({ redirect: '/boards/b1' })
  for (const redirect of ['//evil.com', '/\\evil.com', '/\t/evil.com', 'https://evil.com', 'javascript:alert(1)', 5]) {
    expect(redirectSearch({ redirect })).toEqual({})
  }
})
