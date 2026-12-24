import { useCallback, useEffect, useState } from 'react'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { requireUser } from '@/src/api/auth'
import { boardQuery, useJoinBoard } from '@/src/api/boards'
import { BoardCanvas } from '@/src/canvas/BoardCanvas'
import { DrawingToolbar } from '@/src/canvas/DrawingToolbar'
import { SettingsMenu } from '@/src/canvas/SettingsMenu'
import { useToolbarPosition } from '@/src/canvas/toolbarPosition'
import type { ToolDrag } from '@/src/canvas/toolDrag'
import { SELECT, useToolShortcuts, type Tool } from '@/src/canvas/tools'
import { AccountMenu } from '@/src/components/AccountMenu'
import { PeopleHere } from '@/src/components/PeopleHere'
import { ShareMenu } from '@/src/components/ShareMenu'
import type { SyncState } from '@/src/sync/engine'
import type { Change } from '@/src/sync/protocol'
import { useBoardSync } from '@/src/sync/useBoardSync'

export const Route = createFileRoute('/boards/$boardId')({
  beforeLoad: ({ context: { queryClient }, location }) => requireUser(queryClient, location.href),
  loader: async ({ context: { queryClient }, params }) => {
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
  const { document, status, role, pending, submit, presence, reporter } = useBoardSync(boardId, (_reason, message) =>
    setNotice(message)
  )
  const editable = (role ?? board.role) !== 'viewer' && status !== 'lost' && status !== 'logged-out'

  const isOwner = board.role === 'owner'
  const { mutate: join } = useJoinBoard()
  useEffect(() => {
    if (!isOwner) join(boardId)
  }, [isOwner, join, boardId])

  const [toolbarPosition, setToolbarPosition] = useToolbarPosition()
  const [chosenTool, setTool] = useState<Tool>(SELECT)
  const [drag, setDrag] = useState<ToolDrag | null>(null)
  const tool = editable ? chosenTool : SELECT
  useToolShortcuts(editable, setTool)

  const edit = useCallback(
    (changes: Change[]) => {
      setNotice(null)
      submit(changes)
    },
    [submit]
  )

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
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <PeopleHere presence={presence} />
          {editable && <SettingsMenu toolbarPosition={toolbarPosition} onToolbarPositionChange={setToolbarPosition} />}
          {status !== 'lost' && <ShareMenu board={board} />}
          <AccountMenu />
        </div>
      </header>
      {notice && (
        <p role="alert" className="border-b bg-card px-4 py-2 text-sm text-destructive">
          Your last change was undone. {notice}.
        </p>
      )}
      <main className="relative min-h-0 flex-1">
        <BoardCanvas
          document={document}
          editable={editable}
          tool={tool}
          setTool={setTool}
          drag={drag}
          onDragEnd={() => setDrag(null)}
          submit={edit}
          presence={presence}
          reporter={reporter}
        />
        {editable && <DrawingToolbar tool={tool} setTool={setTool} onDragStart={setDrag} position={toolbarPosition} />}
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
    case 'logged-out':
      return `You were logged out. Log in again in another tab to ${pending ? `save ${unsaved}` : 'continue'}`
    case 'lost':
      return 'This board was deleted, or you no longer have access'
  }
}
