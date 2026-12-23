import { useState } from 'react'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, Plus } from 'lucide-react'
import { ensureUser } from '@/src/api/auth'
import { boardQuery } from '@/src/api/boards'
import { BoardCanvas } from '@/src/canvas/BoardCanvas'
import { Button } from '@/src/components/ui/button'
import type { SyncState } from '@/src/sync/engine'
import { useBoardSync } from '@/src/sync/useBoardSync'

export const Route = createFileRoute('/boards/$boardId')({
  loader: async ({ context: { queryClient }, params }) => {
    await ensureUser(queryClient)
    await queryClient.ensureQueryData(boardQuery(params.boardId))
  },
  component: BoardPage
})

function BoardPage() {
  const { boardId } = Route.useParams()
  return <Editor key={boardId} boardId={boardId} />
}

function Editor({ boardId }: { boardId: string }) {
  const { data: board } = useSuspenseQuery(boardQuery(boardId))
  const [notice, setNotice] = useState<string | null>(null)
  const { document, status, role, pending, submit } = useBoardSync(boardId, (_reason, message) => setNotice(message))
  const editable = (role ?? board.role) !== 'viewer' && status !== 'lost'

  const addBox = () => {
    setNotice(null)
    const offset = (document.size % 10) * 30
    submit([
      {
        type: 'create',
        element: {
          id: crypto.randomUUID(),
          kind: 'node',
          shape: 'service',
          x: 80 + offset,
          y: 80 + offset,
          w: 160,
          h: 80,
          label: `Service ${document.size + 1}`,
          color: 'slate',
          z: 'a0'
        }
      }
    ])
  }

  return (
    <div className="flex h-svh flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b bg-card px-4">
        <Link to="/boards" aria-label="Your boards" className="text-muted-foreground hover:text-heading">
          <ArrowLeft className="size-4" />
        </Link>
        <h1 className="truncate font-medium">{board.title}</h1>
        <p role="status" className="text-sm text-muted-foreground">
          {describe(status, pending)}
        </p>
        {editable && (
          <Button size="sm" className="ml-auto" onClick={addBox}>
            <Plus /> Add service
          </Button>
        )}
      </header>
      {notice && (
        <p role="alert" className="border-b bg-card px-4 py-2 text-sm text-destructive">
          Your last change was undone. {notice}.
        </p>
      )}
      <main className="min-h-0 flex-1">
        <BoardCanvas document={document} editable={editable} submit={submit} />
      </main>
    </div>
  )
}

function describe(status: SyncState['status'], pending: number): string {
  const unsaved = pending === 1 ? '1 unsaved change' : `${pending} unsaved changes`
  switch (status) {
    case 'connecting':
      return 'Connecting'
    case 'live':
      return pending ? 'Saving' : 'Saved'
    case 'offline':
    case 'stopped':
      return pending ? `Offline, ${unsaved}` : 'Offline'
    case 'lost':
      return 'This board was deleted, or you no longer have access'
  }
}
