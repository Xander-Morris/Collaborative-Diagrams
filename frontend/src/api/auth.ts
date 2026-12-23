import { queryOptions, useMutation, useQueryClient, useSuspenseQuery, type QueryClient } from '@tanstack/react-query'
import { redirect } from '@tanstack/react-router'
import { api, ApiError } from './client'

export type User = { id: string; displayName: string; color: string; email: string }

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

/** For pages that need an account: sends signed-out visitors to log in, then back to `href`. */
export async function requireUser(queryClient: QueryClient, href: string) {
  const me = await queryClient.ensureQueryData(meQuery)
  if (!me) throw redirect({ to: '/login', search: { redirect: href } })
}

/** Who is signed in, on pages guarded by `requireUser`. */
export const useMe = (): User => useSuspenseQuery(meQuery).data!

export type LogIn = { email: string; password: string }
export type SignUp = LogIn & { displayName: string }

/** Logs in, or signs up when there is a name. The server remembers this browser until they log out. */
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
