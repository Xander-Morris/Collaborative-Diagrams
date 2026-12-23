import { QueryClient } from '@tanstack/react-query'
import { createRouter, type RouterHistory } from '@tanstack/react-router'
import { ApiError } from '@/src/api/client'
import { routeTree } from './routeTree.gen'

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // A 4xx will fail the same way again. Anything else may be the server waking up.
        retry: (failures, error) => !(error instanceof ApiError && error.status < 500) && failures < 3
      }
    }
  })
}

export function createAppRouter(queryClient: QueryClient, history?: RouterHistory) {
  return createRouter({
    routeTree,
    history,
    context: { queryClient },
    // Loaders prefetch on hover. Preload staleness is left to TanStack Query.
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0
  })
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>
  }
}
