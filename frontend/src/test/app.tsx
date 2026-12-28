import { QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { meQuery, type User } from '@/src/api/auth'
import type { Board } from '@/src/api/boards'
import { createAppRouter, createQueryClient } from '@/src/router'

export const ada: User = { id: 'u1', displayName: 'Ada', color: '#3e63dd', email: 'ada@example.com' }
export const lin: User = { id: 'u2', displayName: 'Lin', color: '#30a46c', email: 'lin@example.com' }

export function board(id: string, title: string, role: Board['role'] = 'owner'): Board {
  const time = '2026-12-22T12:00:00Z'
  return { id, title, description: '', role, linkAccess: 'none', createdAt: time, updatedAt: time }
}

export const signedIn = http.get('/api/me', () => HttpResponse.json(ada))
export const signedOut = http.get('/api/me', () => new HttpResponse(null, { status: 401 }))
export const boardList = (...items: Board[]) =>
  http.get('/api/boards', () => HttpResponse.json({ items, nextCursor: null }))

/** Opens the whole app at an address, as `user` when given and otherwise as whoever the server says. */
export function openApp(path: string, user?: User) {
  const queryClient = createQueryClient()
  if (user) queryClient.setQueryData(meQuery.queryKey, user)
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [path] }))
  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  return { ...view, router, queryClient }
}
