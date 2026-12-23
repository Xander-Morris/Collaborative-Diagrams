import { useQuery, type QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext, Link, Outlet, useLocation, type ErrorComponentProps } from '@tanstack/react-router'
import { meQuery } from '@/src/api/auth'
import { ApiError } from '@/src/api/client'
import { buttonVariants } from '@/src/components/ui/button'
import { errorMessage } from '@/src/lib/utils'

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Outlet,
  notFoundComponent: () => <Notice title="Page not found" detail="Check the address, or go back to your boards." />,
  errorComponent: ({ error }: ErrorComponentProps) => (
    <>
      <Notice title="This page didn't load" detail={errorMessage(error) ?? 'Try again in a moment.'} />
      {error instanceof ApiError && error.status === 404 && <LogInHint />}
    </>
  )
})

function Notice({ title, detail }: { title: string; detail: string }) {
  return (
    <main className="m-auto max-w-sm p-6 text-center">
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="mt-2 mb-5 text-muted-foreground">{detail}</p>
      <Link to="/boards" className={buttonVariants({ variant: 'outline' })}>
        Your boards
      </Link>
    </main>
  )
}

/** Someone invited by email who follows a link while logged out sees "Board not found". */
function LogInHint() {
  const { data: me } = useQuery({ ...meQuery, enabled: false })
  const { pathname } = useLocation()
  if (me && !me.guest) return null
  return (
    <p className="m-auto p-6 text-sm text-muted-foreground">
      Was it shared with your account?{' '}
      <Link to="/login" search={{ redirect: pathname }} className="text-brand hover:underline">
        Log in
      </Link>
    </p>
  )
}
