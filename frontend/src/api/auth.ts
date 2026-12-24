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

/** Logs in. The server remembers this browser until they log out. */
export const useLogIn = () => useSignIn<LogIn>('/auth/login')

/** Emails a code to the address. The account is created once `useVerifyEmail` sends that code back. */
export const useSignUp = () =>
  useMutation({ mutationFn: (body: SignUp) => api<{ id: string }>('/auth/signup', { method: 'POST', body }) })

/** Finishes the sign up with this id, and logs in. */
export const useVerifyEmail = () => useSignIn<{ id: string; code: string }>('/auth/verify')

/** Emails a code to the address, if it has an account. `useFinishReset` sends that code back. */
export const useStartReset = () =>
  useMutation({
    mutationFn: (body: { email: string }) => api<{ id: string }>('/auth/reset', { method: 'POST', body })
  })

/** Changes the password for the reset with this id, and logs in. Every other browser is logged out. */
export const useFinishReset = () => useSignIn<{ id: string; code: string; password: string }>('/auth/reset/verify')

function useSignIn<Body>(path: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: Body) => api<User>(path, { method: 'POST', body }),
    onSuccess: (user) => {
      // Everything cached was fetched as someone else.
      queryClient.removeQueries()
      queryClient.setQueryData(meQuery.queryKey, user)
    }
  })
}

export const useLogOut = () => useLeave<void>('/auth/logout')

/** Deletes the account and every board this person owns. Asks for the password again. */
export const useDeleteAccount = () => useLeave<{ password: string }>('/me/delete')

function useLeave<Body>(path: string) {
  return useMutation({
    mutationFn: (body: Body) => api<void>(path, { method: 'POST', body }),
    // A full page load drops everything this person could see.
    onSuccess: () => window.location.assign('/')
  })
}
