import { queryOptions, useMutation } from '@tanstack/react-query'
import { boardKeys } from './boards'
import { api } from './client'

export type ExportFormat = 'png' | 'svg' | 'pdf'
export type Export = { id: string; status: 'queued' | 'running' | 'done' | 'failed'; error: string | null }

const exportPath = (boardId: string, id: string) => `/boards/${boardId}/exports/${id}`

/** Asks for a file of the whole board as last saved. The server makes it in the background. */
export function useStartExport(boardId: string) {
  return useMutation({
    mutationFn: (format: ExportFormat) =>
      api<Export>(`/boards/${boardId}/exports`, { method: 'POST', body: { format } })
  })
}

const isOver = (status?: Export['status']) => status === 'done' || status === 'failed'

/** Checks on an export every second until it is over. */
export const exportQuery = (boardId: string, id: string) =>
  queryOptions({
    queryKey: [...boardKeys.all, 'exports', boardId, id],
    queryFn: ({ signal }) => api<Export>(exportPath(boardId, id), { signal }),
    refetchInterval: ({ state }) => (state.status === 'error' || isOver(state.data?.status) ? false : 1000),
    staleTime: Infinity
  })

/** Only works for an hour after the export. */
export const exportFileUrl = (boardId: string, id: string) => `/api${exportPath(boardId, id)}/file`
