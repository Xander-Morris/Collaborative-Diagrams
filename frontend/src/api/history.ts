import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query'
import { toDocument } from '@/src/sync/document'
import type { Element } from '@/src/sync/protocol'
import { boardKeys } from './boards'
import { api } from './client'

/** The board as it was at the end of a stretch of editing. */
export type Version = {
  /** The last operation it includes. */
  seq: number
  savedAt: string
  edits: number
  people: { id: string; displayName: string; color: string }[]
}
export type VersionPage = { items: Version[]; nextBefore: number | null }

const versionsKey = (boardId: string) => [...boardKeys.all, 'versions', boardId] as const

export const versionListQuery = (boardId: string) =>
  infiniteQueryOptions({
    queryKey: [...versionsKey(boardId), 'list'],
    queryFn: ({ pageParam, signal }) =>
      api<VersionPage>(`/boards/${boardId}/versions${pageParam ? `?before=${pageParam}` : ''}`, { signal }),
    initialPageParam: null as number | null,
    getNextPageParam: (page) => page.nextBefore,
    // Someone may have edited since it was last open.
    staleTime: 0
  })

export const versionQuery = (boardId: string, seq: number) =>
  queryOptions({
    queryKey: [...versionsKey(boardId), seq],
    queryFn: async ({ signal }) => {
      const { elements } = await api<{ elements: Element[] }>(`/boards/${boardId}/versions/${seq}`, { signal })
      return toDocument(elements)
    },
    // The past doesn't change.
    staleTime: Infinity
  })
