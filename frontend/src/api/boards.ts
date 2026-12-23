import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
  type InfiniteData,
  type QueryClient
} from '@tanstack/react-query'
import { api } from './client'

export type Role = 'viewer' | 'editor' | 'owner'
export type LinkAccess = 'none' | 'viewer' | 'editor'
export type Board = {
  id: string
  title: string
  linkAccess: LinkAccess
  role: Role
  createdAt: string
  updatedAt: string
  expiresAt: string | null
}
export type BoardPage = { items: Board[]; nextCursor: string | null }

export const boardKeys = {
  all: ['boards'] as const,
  list: () => [...boardKeys.all, 'list'] as const,
  detail: (id: string) => [...boardKeys.all, 'detail', id] as const
}

export const boardListQuery = infiniteQueryOptions({
  queryKey: boardKeys.list(),
  queryFn: ({ pageParam, signal }) =>
    api<BoardPage>(`/boards${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ''}`, { signal }),
  initialPageParam: null as string | null,
  getNextPageParam: (page) => page.nextCursor
})

export const boardQuery = (id: string) =>
  queryOptions({
    queryKey: boardKeys.detail(id),
    queryFn: ({ signal }) => api<Board>(`/boards/${encodeURIComponent(id)}`, { signal })
  })

type BoardList = InfiniteData<BoardPage, string | null>

/** Edits the cached list and returns a function that puts it back. */
async function patchList(queryClient: QueryClient, change: (boards: Board[]) => Board[]) {
  // A refetch already in flight would overwrite the optimistic change.
  await queryClient.cancelQueries({ queryKey: boardKeys.list() })
  const previous = queryClient.getQueryData<BoardList>(boardKeys.list())
  queryClient.setQueryData<BoardList>(
    boardKeys.list(),
    (data) => data && { ...data, pages: data.pages.map((page) => ({ ...page, items: change(page.items) })) }
  )
  return () => queryClient.setQueryData(boardKeys.list(), previous)
}

export function useCreateBoard() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (title: string) => api<Board>('/boards', { method: 'POST', body: { title } }),
    onSuccess: (board) => {
      // The board page can render at once instead of fetching what we already have.
      queryClient.setQueryData(boardKeys.detail(board.id), board)
      return queryClient.invalidateQueries({ queryKey: boardKeys.list() })
    }
  })
}

export function useRenameBoard() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      api<Board>(`/boards/${id}`, { method: 'PATCH', body: { title } }),
    onMutate: ({ id, title }) =>
      patchList(queryClient, (boards) => boards.map((board) => (board.id === id ? { ...board, title } : board))),
    onError: (_error, _variables, rollback) => rollback?.(),
    onSuccess: (board) => queryClient.setQueryData(boardKeys.detail(board.id), board),
    onSettled: () => queryClient.invalidateQueries({ queryKey: boardKeys.list() })
  })
}

export function useDeleteBoard() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api<void>(`/boards/${id}`, { method: 'DELETE' }),
    onMutate: (id) => patchList(queryClient, (boards) => boards.filter((board) => board.id !== id)),
    onError: (_error, _id, rollback) => rollback?.(),
    onSuccess: (_data, id) => queryClient.removeQueries({ queryKey: boardKeys.detail(id) }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: boardKeys.list() })
  })
}
