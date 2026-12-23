import { queryOptions, type QueryClient } from '@tanstack/react-query'
import { api, ApiError } from './client'

export type User = { id: string; displayName: string; color: string; guest: boolean }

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
