import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { requireUser } from '@/src/api/auth'
import { AccountMenu } from '@/src/components/AccountMenu'
import { ConnectAi } from '@/src/components/ConnectAi'
import { SoundToggle } from '@/src/components/SoundToggle'

export const Route = createFileRoute('/connect')({
  beforeLoad: ({ context: { queryClient }, location }) => requireUser(queryClient, location.href),
  // The board it was opened from, to go back to and to draw on.
  validateSearch: ({ board }: Record<string, unknown>): { board?: string } =>
    typeof board === 'string' ? { board } : {},
  component: Connect
})

function Connect() {
  const { board } = Route.useSearch()
  const back = 'inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-heading'
  return (
    <main className="mx-auto w-full max-w-2xl px-6 py-10">
      <div className="mb-6 flex items-center justify-between">
        {board ? (
          <Link to="/boards/$boardId" params={{ boardId: board }} className={back}>
            <ArrowLeft className="size-4" /> Back to the board
          </Link>
        ) : (
          <Link to="/boards" className={back}>
            <ArrowLeft className="size-4" /> Your boards
          </Link>
        )}
        <div className="flex items-center gap-2">
          <SoundToggle />
          <AccountMenu />
        </div>
      </div>
      <h1 className="text-3xl font-semibold tracking-tight">Let your AI draw with you</h1>
      <p className="mt-3 mb-10 text-lg text-muted-foreground">
        Give the AI app you already use a way in. Then ask for a diagram, and watch it draw on your board one shape at a
        time, next to everyone else.
      </p>
      <ConnectAi board={board && `${window.location.origin}/boards/${board}`} />
      <section className="mt-12 border-t pt-6 text-sm">
        <h2 className="font-semibold">What it can and can’t do</h2>
        <p className="mt-2">
          It can see the boards you can, make new ones, and add, change, or delete shapes. It can’t delete a board,
          share it, or invite people. If it draws something you don’t want, the board’s history brings back an earlier
          version.
        </p>
      </section>
    </main>
  )
}
