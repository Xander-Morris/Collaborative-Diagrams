import { createFileRoute, Link } from '@tanstack/react-router'
import { buttonVariants } from '@/src/components/ui/button'

export const Route = createFileRoute('/')({ component: Landing })

function Landing() {
  return (
    <main className="m-auto w-full max-w-2xl px-6 py-16">
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Draw your ideas together</h1>
      <p className="mt-4 max-w-prose text-lg text-muted-foreground">
        Combine text, shapes, and arrows on a shared canvas, with everyone's changes appearing as they happen.
      </p>
      {/* Opening boards creates a guest, so a hover must not trigger it. */}
      <Link to="/boards" preload={false} className={buttonVariants({ size: 'lg', className: 'mt-8' })}>
        Start a board
      </Link>
      <p className="mt-3 text-sm text-muted-foreground">No account needed. Guest boards last 24 hours.</p>
      <p className="mt-6 text-sm">
        <Link to="/login" className="text-brand hover:underline">
          Log in
        </Link>
        {' or '}
        <Link to="/signup" className="text-brand hover:underline">
          sign up
        </Link>{' '}
        to keep your boards.
      </p>
    </main>
  )
}
