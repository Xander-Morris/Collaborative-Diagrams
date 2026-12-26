import { queryOptions, useMutation, useSuspenseQuery, type QueryClient } from '@tanstack/react-query'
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

/** Where the browser goes to log in or sign up. The server sends it to the provider, and in the end to `redirect`. */
export const signInUrl = (provider: 'google' | 'github', redirect?: string) =>
  `/api/auth/start/${provider}${redirect ? `?redirect=${encodeURIComponent(redirect)}` : ''}`

export const useLogOut = () => useLeave('/auth/logout')

/** Deletes the account and every board this person owns. */
export const useDeleteAccount = () => useLeave('/me/delete')

function useLeave(path: string) {
  return useMutation({
    mutationFn: () => api<void>(path, { method: 'POST' }),
    // A full page load drops everything this person could see.
    onSuccess: () => window.location.assign('/')
  })
}
