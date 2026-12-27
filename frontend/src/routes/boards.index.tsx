import { useState } from 'react'
import { useSuspenseInfiniteQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { LogOut, Pencil, Plus, Trash2 } from 'lucide-react'
import { requireUser, useMe } from '@/src/api/auth'
import {
  boardListQuery,
  useCreateBoard,
  useDeleteBoard,
  useRemoveMember,
  useRenameBoard,
  type Board
} from '@/src/api/boards'
import { AccountMenu } from '@/src/components/AccountMenu'
import { ErrorNote } from '@/src/components/ErrorNote'
import { SearchResults } from '@/src/components/SearchResults'
import { Button } from '@/src/components/ui/button'
import { Input } from '@/src/components/ui/input'

export const Route = createFileRoute('/boards/')({
  beforeLoad: ({ context: { queryClient }, location }) => requireUser(queryClient, location.href),
  loader: async ({ context: { queryClient } }) => {
    await queryClient.ensureInfiniteQueryData(boardListQuery)
  },
  component: Boards
})

function Boards() {
  const navigate = useNavigate()
  const me = useMe()
  const { data, hasNextPage, isFetchingNextPage, fetchNextPage } = useSuspenseInfiniteQuery(boardListQuery)
  const create = useCreateBoard()
  const boards = data.pages.flatMap((page) => page.items)
  const [typed, setTyped] = useState('')
  const text = typed.trim()

  const createBoard = () =>
    create.mutate('Untitled board', {
      onSuccess: (board) => navigate({ to: '/boards/$boardId', params: { boardId: board.id } })
    })

  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-10">
      <header className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Your boards</h1>
          <p className="mt-1 text-sm text-muted-foreground">Signed in as {me.displayName}</p>
        </div>
        <div className="flex items-center gap-2">
          <AccountMenu />
          <Button onClick={createBoard} disabled={create.isPending}>
            <Plus /> New board
          </Button>
        </div>
      </header>
      <ErrorNote error={create.error} />
      <Input
        type="search"
        aria-label="Search your boards"
        placeholder="Search titles and text"
        maxLength={100}
        className="mb-4"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
      />
      {text ? (
        <SearchResults text={text} />
      ) : boards.length === 0 ? (
        <p className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">
          No boards yet. Create one to start drawing.
        </p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {boards.map((board) => (
            <BoardRow key={board.id} board={board} userId={me.id} />
          ))}
        </ul>
      )}
      {hasNextPage && !text && (
        <Button variant="outline" className="mt-4" onClick={() => fetchNextPage()} disabled={isFetchingNextPage}>
          {isFetchingNextPage ? 'Loading' : 'Show more'}
        </Button>
      )}
    </main>
  )
}

const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function BoardRow({ board, userId }: { board: Board; userId: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  const rename = useRenameBoard()
  const remove = useDeleteBoard()
  const leave = useRemoveMember(board.id)

  const save = () => {
    const title = draft?.trim()
    setDraft(null)
    if (title && title !== board.title) rename.mutate({ id: board.id, title })
  }

  return (
    <li className="px-4 py-3">
      <div className="flex min-h-9 items-center gap-2">
        {draft === null ? (
          <Link
            to="/boards/$boardId"
            params={{ boardId: board.id }}
            className="min-w-0 flex-1 truncate font-medium text-heading hover:underline"
          >
            {board.title}
          </Link>
        ) : (
          <form
            className="flex-1"
            onSubmit={(event) => {
              event.preventDefault()
              save()
            }}
          >
            <Input
              autoFocus
              aria-label="Board title"
              maxLength={120}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={save}
              onKeyDown={(event) => event.key === 'Escape' && setDraft(null)}
            />
          </form>
        )}
        <time dateTime={board.updatedAt} className="hidden text-sm text-muted-foreground tabular-nums sm:block">
          {dates.format(new Date(board.updatedAt))}
        </time>
        {board.role !== 'viewer' && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Rename ${board.title}`}
            onClick={() => setDraft(board.title)}
          >
            <Pencil />
          </Button>
        )}
        {board.role === 'owner' ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Delete ${board.title}`}
            onClick={() => window.confirm(`Delete "${board.title}"? This can't be undone.`) && remove.mutate(board.id)}
          >
            <Trash2 />
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Leave ${board.title}`}
            title="Leave this board"
            onClick={() => window.confirm(`Leave "${board.title}"?`) && leave.mutate(userId)}
          >
            <LogOut />
          </Button>
        )}
      </div>
      <ErrorNote error={rename.error ?? leave.error} />
    </li>
  )
}
