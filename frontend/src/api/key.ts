import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from './client'

/** `createdAt` is null for someone without a key, and `usedAt` until an AI gets in with it. */
type KeyStatus = { createdAt: string | null; usedAt: string | null }

/** Whether this person has a key for their AI. The key itself is only ever sent once, when it is made. */
export const keyQuery = queryOptions({
  queryKey: ['key'],
  queryFn: ({ signal }) => api<KeyStatus>('/me/key', { signal })
})

/** Makes a key, which replaces the one there was. */
export function useCreateKey() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => api<{ key: string }>('/me/key', { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keyQuery.queryKey })
  })
}

export function useRemoveKey() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => api<void>('/me/key', { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keyQuery.queryKey })
  })
}
