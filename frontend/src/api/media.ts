import { api } from './client'

export const mediaUrl = (boardId: string, id: string) => `/api/boards/${boardId}/media/${id}`

/** Saves a picture or video for a board to show, and answers with its id. */
export async function uploadMedia(boardId: string, file: Blob): Promise<string> {
  const { id } = await api<{ id: string }>(`/boards/${boardId}/media`, { method: 'POST', body: file })
  return id
}

/** Lets a board show a file that is already on another board this person can see. */
export const shareMedia = (boardId: string, id: string) =>
  api<void>(`/boards/${boardId}/media/${id}`, { method: 'PUT' })
