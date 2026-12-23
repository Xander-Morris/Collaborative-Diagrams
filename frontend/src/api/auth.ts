import { queryOptions, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api, ApiError } from './client'

export type User = { id: string; displayName: string; color: string; email: string | null; guest: boolean }

/** The signed-in user, or null when signed out. */
export const meQuery = queryOptions({
  queryKey: ['me'],
  queryFn: async ({ signal }): Promise<User | null> => {
    try {
      return await api<User>('/me', { signal })
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null
      throw error
    }
  },
  staleTime: Infinity
})

/** Returns the current user, signing in as a guest first if needed, so nobody hits a login wall. */
export async function ensureUser(queryClient: QueryClient): Promise<User> {
  const current = await queryClient.ensureQueryData(meQuery)
  if (current) return current
  const guest = await api<User>('/auth/guest', { method: 'POST', body: {} })
  queryClient.setQueryData(meQuery.queryKey, guest)
  return guest
}

export type LogIn = { email: string; password: string }
export type SignUp = LogIn & { displayName: string }

/** Logs in, or signs up when there is a name. Boards made as a guest move to the account. */
export function useAuthenticate() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: LogIn | SignUp) =>
      api<User>('displayName' in body ? '/auth/signup' : '/auth/login', { method: 'POST', body }),
    onSuccess: (user) => {
      // Everything cached was fetched as someone else.
      queryClient.removeQueries()
      queryClient.setQueryData(meQuery.queryKey, user)
    }
  })
}

export function useLogOut() {
  return useMutation({
    mutationFn: () => api<void>('/auth/logout', { method: 'POST' }),
    // A full page load drops everything this person could see.
    onSuccess: () => window.location.assign('/')
  })
}
