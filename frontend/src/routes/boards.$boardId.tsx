import { useCallback, useEffect, useMemo, useState } from 'react'
import { skipToken, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, History, Sparkles } from 'lucide-react'
import { requireUser, useMe } from '@/src/api/auth'
import { boardKeys, boardQuery, useJoinBoard, useUpdateBoard } from '@/src/api/boards'
import { versionQuery } from '@/src/api/history'
import { BoardCanvas } from '@/src/components/canvas/BoardCanvas'
import { DrawingToolbar } from '@/src/components/canvas/DrawingToolbar'
import { SettingsMenu } from '@/src/components/canvas/SettingsMenu'
import { useShortcuts } from '@/src/canvas/shortcuts'
import { useToolbarPosition } from '@/src/canvas/toolbarPosition'
import type { ToolDrag } from '@/src/canvas/toolDrag'
import { SELECT, useToolShortcuts, type Tool } from '@/src/canvas/tools'
import { AccountMenu } from '@/src/components/AccountMenu'
import { BoardTitle } from '@/src/components/BoardTitle'
import { DetailsMenu } from '@/src/components/DetailsMenu'
import { ErrorNote } from '@/src/components/ErrorNote'
import { ExportMenu } from '@/src/components/ExportMenu'
import { HistoryPanel } from '@/src/components/HistoryPanel'
import { PeopleHere } from '@/src/components/PeopleHere'
import { ShareMenu } from '@/src/components/ShareMenu'
import { SoundToggle } from '@/src/components/SoundToggle'
import { Button, buttonVariants } from '@/src/components/ui/button'
import { play } from '@/src/lib/sound'
import { cn } from '@/src/lib/utils'
import { changesBetween } from '@/src/sync/document'
import type { SubmitOptions, SyncState } from '@/src/sync/engine'
import { PresenceStore } from '@/src/sync/presence'
import type { Change } from '@/src/sync/protocol'
import { useBoardSync } from '@/src/sync/useBoardSync'

export const Route = createFileRoute('/boards/$boardId')({
  beforeLoad: ({ context: { queryClient }, location }) => requireUser(queryClient, location.href),
  loader: async ({ context: { queryClient }, params }) => {
    await queryClient.ensureQueryData(boardQuery(params.boardId))
  },
  // The element to show, for links from search.
  validateSearch: ({ at }: Record<string, unknown>): { at?: string } => (typeof at === 'string' ? { at } : {}),
  component: BoardPage
})

/** Nobody is in the past, so old versions show no cursors or drags. */
const NOBODY = new PresenceStore()

function BoardPage() {
  const { boardId } = Route.useParams()
  const { at } = Route.useSearch()
  return <Editor key={boardId} boardId={boardId} at={at} />
}

function Editor({ boardId, at }: { boardId: string; at?: string }) {
  const { data: board } = useSuspenseQuery(boardQuery(boardId))
  const me = useMe()
  const queryClient = useQueryClient()
  const [notice, setNotice] = useState<string | null>(null)
  const { document, status, role, pending, kept, canUndo, canRedo, submit, undo, redo, presence, reporter } =
    useBoardSync(
      boardId,
      me.id,
      (_reason, message) => {
        play('refused')
        setNotice(message)
      },
      () => void queryClient.invalidateQueries({ queryKey: boardKeys.detail(boardId) })
    )
  const editable = (role ?? board.role) !== 'viewer' && status !== 'lost' && status !== 'logged-out'

  const isOwner = board.role === 'owner'
  const rename = useUpdateBoard()
  const { mutate: join } = useJoinBoard()
  useEffect(() => {
    if (!isOwner) join(boardId)
  }, [isOwner, join, boardId])

  const [toolbarPosition, setToolbarPosition] = useToolbarPosition()
  const [chosenTool, chooseTool] = useState<Tool>(SELECT)
  const setTool = useCallback((next: Tool) => {
    // Going back to selecting happens by itself after placing something, which has a sound already.
    if (next.type !== 'select') play('pick')
    chooseTool(next)
  }, [])
  const [drag, setDrag] = useState<ToolDrag | null>(null)

  /** Whose AI the view is following. */
  const [following, setFollowing] = useState<string | null>(null)

  const [historyOpen, setHistoryOpen] = useState(false)
  /** The version on the canvas in place of the live board. */
  const [chosenVersion, setChosenVersion] = useState<number | null>(null)
  const showHistory = editable && historyOpen
  const viewing = showHistory ? chosenVersion : null
  const version = useQuery({
    ...versionQuery(boardId, viewing ?? 0),
    ...(viewing === null && { queryFn: skipToken })
  })
  const drawable = editable && viewing === null
  const tool = drawable ? chosenTool : SELECT
  useToolShortcuts(drawable, setTool)

  const edit = useCallback(
    (changes: Change[], options?: SubmitOptions) => {
      setNotice(null)
      submit(changes, options)
    },
    [submit]
  )

  const history = useMemo(
    () => ({
      canUndo,
      canRedo,
      undo: () => {
        setNotice(null)
        undo()
      },
      redo: () => {
        setNotice(null)
        redo()
      }
    }),
    [canUndo, canRedo, undo, redo]
  )
  useShortcuts(drawable, { 'mod+z': history.undo, 'mod+shift+z': history.redo, 'mod+y': history.redo })

  const closeHistory = () => {
    setHistoryOpen(false)
    setChosenVersion(null)
  }
  const past = viewing === null ? undefined : version.data
  const restore =
    past &&
    (() => {
      // An ordinary edit, so others see it happen and it can be undone.
      edit(changesBetween(document, past))
      closeHistory()
    })

  return (
    <div className="flex h-svh flex-col bg-background">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b bg-card px-4 max-sm:gap-1.5 max-sm:px-2">
        <Link to="/boards" aria-label="Your boards" className="text-muted-foreground hover:text-heading">
          <ArrowLeft className="size-4" />
        </Link>
        <BoardTitle
          title={board.title}
          editable={editable}
          onRename={(title) => rename.mutate({ id: boardId, title })}
        />
        {status !== 'lost' && <DetailsMenu board={board} editable={editable} />}
        <p role="status" className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
          <span
            aria-hidden
            className={cn('size-2 rounded-full transition-colors duration-300', light(status, pending))}
          />
          {describe(status, pending, kept)}
        </p>
        <div className="ml-auto flex shrink-0 items-center gap-2 max-sm:gap-0.5">
          <PeopleHere presence={presence} following={following} onFollow={setFollowing} />
          {editable && (
            <Link
              to="/connect"
              search={{ board: boardId }}
              className={buttonVariants({ variant: 'outline', size: 'sm', className: 'max-sm:hidden' })}
              aria-label="Draw with your AI"
            >
              <Sparkles /> Draw with your AI
            </Link>
          )}
          <SoundToggle />
          {editable && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="History"
              title="History"
              aria-expanded={historyOpen}
              onClick={() => (historyOpen ? closeHistory() : setHistoryOpen(true))}
            >
              <History />
            </Button>
          )}
          {editable && <SettingsMenu toolbarPosition={toolbarPosition} onToolbarPositionChange={setToolbarPosition} />}
          {status !== 'lost' && (
            <ExportMenu boardId={boardId} unavailable={whyNotExport(viewing !== null, pending, document.size)} />
          )}
          {status !== 'lost' && <ShareMenu board={board} />}
          <AccountMenu />
        </div>
      </header>
      {rename.error && (
        <div className="border-b bg-card px-4">
          <ErrorNote error={rename.error} />
        </div>
      )}
      {notice && (
        <p role="alert" className="border-b bg-card px-4 py-2 text-sm text-destructive">
          Your last change was undone. {notice}.
        </p>
      )}
      <div className="flex min-h-0 flex-1">
        <main className="relative min-w-0 flex-1">
          <BoardCanvas
            boardId={boardId}
            document={past ?? document}
            live={viewing === null && role !== null}
            at={at}
            editable={drawable}
            tool={tool}
            setTool={setTool}
            drag={drag}
            onDragEnd={() => setDrag(null)}
            submit={edit}
            presence={past ? NOBODY : presence}
            following={following}
            onStopFollowing={() => setFollowing(null)}
            reporter={reporter}
          />
          {drawable && role && document.size === 0 && tool === SELECT && !drag && <GettingStarted boardId={boardId} />}
          {drawable && (
            <DrawingToolbar
              tool={tool}
              setTool={setTool}
              onDragStart={setDrag}
              position={toolbarPosition}
              history={history}
            />
          )}
        </main>
        {showHistory && (
          <HistoryPanel
            boardId={boardId}
            viewing={viewing}
            onView={setChosenVersion}
            onRestore={restore}
            error={version.error}
            onClose={closeHistory}
          />
        )}
      </div>
    </div>
  )
}

/** What an empty board says. Clicks go through it to the canvas. */
function GettingStarted({ boardId }: { boardId: string }) {
  return (
    <div className="pointer-events-none absolute inset-0 grid animate-appear place-items-center p-16 text-center">
      <div>
        <p className="text-2xl font-semibold tracking-tight text-heading">Double-click anywhere to write</p>
        <p className="mt-2 text-muted-foreground">
          Or pick a shape from the toolbar. You can also{' '}
          <Link
            to="/connect"
            search={{ board: boardId }}
            className="pointer-events-auto font-medium text-brand underline-offset-4 hover:underline"
          >
            have your AI draw something
          </Link>
          .
        </p>
      </div>
    </div>
  )
}

function light(status: SyncState['status'], pending: number): string {
  if (status === 'live') return pending ? 'bg-waiting' : 'bg-good'
  return status === 'connecting' ? 'bg-waiting' : 'bg-destructive'
}

/** The server exports what it has saved, which should be what is on the screen. */
function whyNotExport(viewingPast: boolean, pending: number, size: number): string | null {
  if (viewingPast) return 'Close the history to export the board as it is now.'
  if (pending > 0) return 'Your latest changes are still being saved.'
  if (size === 0) return 'There is nothing on this board yet.'
  return null
}

function describe(status: SyncState['status'], pending: number, kept: boolean): string {
  const changes = pending === 1 ? 'change' : 'changes'
  const waiting = kept ? `${pending} ${changes} kept on this device` : `${pending} unsaved ${changes}`
  switch (status) {
    case 'connecting':
      return 'Connecting'
    case 'live':
      return pending ? 'Saving' : 'Saved'
    case 'offline':
    case 'stopped':
      return pending ? `Offline, ${waiting}` : 'Offline'
    case 'logged-out':
      return `You were logged out. Log in again in another tab to ${pending ? `${kept ? 'send' : 'save'} ${waiting}` : 'continue'}`
    case 'lost':
      return 'This board was deleted, or you no longer have access'
  }
}
