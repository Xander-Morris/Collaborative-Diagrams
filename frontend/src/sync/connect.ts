import { api, ApiError } from '../api/client'
import { AccessLostError, LoggedOutError, type Socket } from './engine'

/** The API is same-origin, but the WebSocket can live on another host. See the design doc. */
function socketUrl() {
  return import.meta.env.VITE_WS_URL ?? `${location.origin.replace(/^http/, 'ws')}/ws`
}

export async function connectToBoard(boardId: string): Promise<{ socket: Socket; ticket: string }> {
  let ticket: string
  try {
    ;({ ticket } = await api<{ ticket: string }>(`/boards/${boardId}/ticket`, { method: 'POST' }))
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) throw new AccessLostError(error.message)
    if (error instanceof ApiError && error.status === 401) throw new LoggedOutError(error.message)
    throw error
  }
  const socket = new WebSocket(socketUrl())
  await new Promise<void>((resolve, reject) => {
    socket.onopen = () => resolve()
    socket.onclose = () => reject(new Error('Could not connect'))
  })
  return { socket, ticket }
}
