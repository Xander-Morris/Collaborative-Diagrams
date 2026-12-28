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
  /** Empty when nobody has written one. */
  description: string
  linkAccess: LinkAccess
  role: Role
  createdAt: string
  updatedAt: string
}
export type Member = { userId: string; displayName: string; color: string; role: Role }
export type BoardPage = { items: Board[]; nextCursor: string | null }

export const boardKeys = {
  all: ['boards'] as const,
  list: () => [...boardKeys.all, 'list'] as const,
  detail: (id: string) => [...boardKeys.all, 'detail', id] as const,
  members: (id: string) => [...boardKeys.all, 'members', id] as const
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

type Details = { id: string; title?: string; description?: string }

/** Changes a board's title or description. A new title shows at once, both in the list and on the open board. */
export function useUpdateBoard() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...details }: Details) => api<Board>(`/boards/${id}`, { method: 'PATCH', body: details }),
    onMutate: async ({ id, ...details }) => {
      const detail = boardKeys.detail(id)
      const restoreList = await patchList(queryClient, (boards) =>
        boards.map((board) => (board.id === id ? { ...board, ...details } : board))
      )
      await queryClient.cancelQueries({ queryKey: detail })
      const previous = queryClient.getQueryData<Board>(detail)
      queryClient.setQueryData<Board>(detail, (board) => board && { ...board, ...details })
      return () => {
        restoreList()
        queryClient.setQueryData(detail, previous)
      }
    },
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

export const membersQuery = (boardId: string) =>
  queryOptions({
    queryKey: boardKeys.members(boardId),
    queryFn: ({ signal }) => api<Member[]>(`/boards/${boardId}/members`, { signal }),
    // People join at any time.
    staleTime: 0
  })

/** Saves a board opened through its link to this user's list. Harmless for someone who is already a member. */
export function useJoinBoard() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api<Board>(`/boards/${id}/join`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: boardKeys.list() })
  })
}

export function useSetLinkAccess(boardId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (linkAccess: LinkAccess) => api<Board>(`/boards/${boardId}`, { method: 'PATCH', body: { linkAccess } }),
    onSuccess: (board) => queryClient.setQueryData(boardKeys.detail(boardId), board)
  })
}

export type InviteRole = Exclude<Role, 'owner'>

export function useInvite(boardId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: { email: string; role: InviteRole }) =>
      api<Member>(`/boards/${boardId}/members`, { method: 'POST', body }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: boardKeys.members(boardId) })
  })
}

export function useSetRole(boardId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: InviteRole }) =>
      api<void>(`/boards/${boardId}/members/${userId}`, { method: 'PUT', body: { role } }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: boardKeys.members(boardId) })
  })
}

/** Owners remove others. Anyone else can only remove themselves, which leaves the board. */
export function useRemoveMember(boardId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (userId: string) => api<void>(`/boards/${boardId}/members/${userId}`, { method: 'DELETE' }),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: boardKeys.members(boardId) }),
        queryClient.invalidateQueries({ queryKey: boardKeys.list() })
      ])
  })
}
