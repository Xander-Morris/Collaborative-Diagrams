import { queryOptions, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api } from './client'

/** `createdAt` is null for someone without a key, and `usedAt` until an AI gets in with it. */
type KeyStatus = { createdAt: string | null; usedAt: string | null }

/** Whether this person has a key for their AI. The key itself is only ever sent once, when it is made. */
export const keyQuery = queryOptions({
  queryKey: ['key'],
  queryFn: ({ signal }) => api<KeyStatus>('/me/key', { signal })
})

/** A check that is still on its way may have the old answer, and a first one would be waited for instead of repeated. */
async function checkAgain(queryClient: QueryClient) {
  await queryClient.cancelQueries({ queryKey: keyQuery.queryKey })
  await queryClient.invalidateQueries({ queryKey: keyQuery.queryKey })
}

/** Makes a key, which replaces the one there was. */
export function useCreateKey() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => api<{ key: string }>('/me/key', { method: 'POST' }),
    onSuccess: () => checkAgain(queryClient)
  })
}

export function useRemoveKey() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => api<void>('/me/key', { method: 'DELETE' }),
    onSuccess: () => checkAgain(queryClient)
  })
}
