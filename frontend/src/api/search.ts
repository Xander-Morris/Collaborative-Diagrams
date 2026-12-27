import { keepPreviousData, queryOptions } from '@tanstack/react-query'
import { boardKeys } from './boards'
import { api } from './client'

export type SearchResult = {
  boardId: string
  title: string
  /** Some of the text that matches. Empty when only the title does. */
  texts: { elementId: string; label: string }[]
}

/** How long to wait for the next letter before asking the server. */
const TYPING_PAUSE = 200

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(signal.reason)
    })
  })
}

export const searchQuery = (text: string) =>
  queryOptions({
    queryKey: [...boardKeys.all, 'search', text],
    queryFn: async ({ signal }) => {
      // Another letter makes this a different query, which cancels this one.
      await pause(TYPING_PAUSE, signal)
      return api<{ items: SearchResult[] }>(`/search?q=${encodeURIComponent(text)}`, { signal })
    },
    placeholderData: keepPreviousData,
    // New text can be found a moment after it is written.
    staleTime: 0
  })
