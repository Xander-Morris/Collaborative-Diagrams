import { useState } from 'react'
import { useQuery, useSuspenseInfiniteQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { LogOut, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react'
import { requireUser, useMe } from '@/src/api/auth'
import {
  boardListQuery,
  useCreateBoard,
  useDeleteBoard,
  useRemoveMember,
  useUpdateBoard,
  type Board
} from '@/src/api/boards'
import { AccountMenu } from '@/src/components/AccountMenu'
import { BoardIcon } from '@/src/components/BoardIcon'
import { ErrorNote } from '@/src/components/ErrorNote'
import { SearchResults } from '@/src/components/SearchResults'
import { TitleInput } from '@/src/components/TitleInput'
import { Button, buttonVariants } from '@/src/components/ui/button'
import { Input } from '@/src/components/ui/input'
import { formatTime } from '@/src/lib/utils'
import { boardsWithUnsent } from '@/src/sync/unsent'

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
  const { data: unsent } = useQuery({
    queryKey: ['unsent', me.id],
    queryFn: () => boardsWithUnsent(me.id),
    staleTime: 0,
    // Asks this browser, not the server, and matters most without a connection.
    networkMode: 'always'
  })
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
          <h1 className="text-3xl font-semibold tracking-tight">Your boards</h1>
          <p className="mt-1 text-sm text-muted-foreground">Signed in as {me.displayName}</p>
        </div>
        <div className="flex items-center gap-2">
          <AccountMenu />
          <Link to="/connect" className={buttonVariants({ variant: 'outline' })} aria-label="Connect an AI">
            <Sparkles /> <span className="hidden sm:inline">Connect an AI</span>
          </Link>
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
        <div className="rounded-xl border-2 border-dashed bg-card px-6 py-12 text-center">
          <p className="text-lg font-semibold text-heading">No boards yet</p>
          <p className="mt-1 text-muted-foreground">
            Create one to start drawing, or connect an AI and ask it to draw the first one.
          </p>
        </div>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {boards.map((board) => (
            <BoardRow key={board.id} board={board} userId={me.id} unsent={unsent?.includes(board.id)} />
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

function BoardRow({ board, userId, unsent }: { board: Board; userId: string; unsent?: boolean }) {
  const [renaming, setRenaming] = useState(false)
  const update = useUpdateBoard()
  const remove = useDeleteBoard()
  const leave = useRemoveMember(board.id)

  return (
    <li className="group px-4 py-3 transition-colors hover:bg-brand/5">
      <div className="flex min-h-9 items-center gap-2">
        <BoardIcon id={board.id} />
        {renaming ? (
          <TitleInput
            title={board.title}
            onSave={(title) => update.mutate({ id: board.id, title })}
            onClose={() => setRenaming(false)}
          />
        ) : (
          <div className="min-w-0 flex-1">
            <Link
              to="/boards/$boardId"
              params={{ boardId: board.id }}
              className="block truncate font-medium text-heading hover:underline"
            >
              {board.title}
            </Link>
            {board.description && <p className="truncate text-sm text-muted-foreground">{board.description}</p>}
          </div>
        )}
        {unsent && (
          <span title="Open the board to send them" className="shrink-0 text-sm text-muted-foreground">
            Unsent changes
          </span>
        )}
        <time dateTime={board.updatedAt} className="hidden text-sm text-muted-foreground tabular-nums sm:block">
          {formatTime(board.updatedAt)}
        </time>
        {board.role !== 'viewer' && (
          <Button variant="ghost" size="icon" aria-label={`Rename ${board.title}`} onClick={() => setRenaming(true)}>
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
      <ErrorNote error={update.error ?? leave.error} />
    </li>
  )
}
