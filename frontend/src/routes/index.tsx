import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link, Navigate } from '@tanstack/react-router'
import { meQuery } from '@/src/api/auth'
import { DemoBoard } from '@/src/components/DemoBoard'
import { buttonVariants } from '@/src/components/ui/button'

export const Route = createFileRoute('/')({ component: Landing })

function Landing() {
  // Checked after showing the page, so a slow server doesn't leave new visitors with a blank screen.
  const { data: me } = useQuery(meQuery)
  if (me) return <Navigate to="/boards" replace />
  return (
    <main className="m-auto grid w-full max-w-6xl items-center gap-12 overflow-hidden px-6 py-12 lg:grid-cols-[5fr_6fr]">
      <div>
        <h1 className="text-5xl font-semibold tracking-tighter sm:text-6xl">Draw your ideas together</h1>
        <p className="mt-5 max-w-prose text-lg text-muted-foreground">
          Combine text, shapes, and arrows on a shared canvas, with everyone's changes appearing as they happen. Connect
          the AI app you already use, and it draws with you.
        </p>
        <Link to="/signup" className={buttonVariants({ size: 'lg', className: 'mt-8' })}>
          Sign up
        </Link>
        <p className="mt-6 text-sm">
          Already have an account?{' '}
          <Link to="/login" className="text-brand hover:underline">
            Log in
          </Link>
        </p>
      </div>
      <DemoBoard />
    </main>
  )
}
