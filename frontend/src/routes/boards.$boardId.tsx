import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { ensureUser } from '@/src/api/auth'
import { boardQuery } from '@/src/api/boards'

export const Route = createFileRoute('/boards/$boardId')({
  loader: async ({ context: { queryClient }, params }) => {
    await ensureUser(queryClient)
    await queryClient.ensureQueryData(boardQuery(params.boardId))
  },
  component: BoardPage
})

function BoardPage() {
  const { boardId } = Route.useParams()
  const { data: board } = useSuspenseQuery(boardQuery(boardId))
  return (
    <>
      <header className="flex h-12 items-center gap-3 border-b bg-card px-4">
        <Link to="/boards" aria-label="Your boards" className="text-muted-foreground hover:text-heading">
          <ArrowLeft className="size-4" />
        </Link>
        <h1 className="truncate font-medium">{board.title}</h1>
      </header>
      <main className="m-auto p-6 text-muted-foreground">The canvas arrives in the next milestone.</main>
    </>
  )
}
