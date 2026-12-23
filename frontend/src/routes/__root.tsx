import type { QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext, Link, Outlet, type ErrorComponentProps } from '@tanstack/react-router'
import { buttonVariants } from '@/src/components/ui/button'
import { errorMessage } from '@/src/lib/utils'

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Outlet,
  notFoundComponent: () => <Notice title="Page not found" detail="Check the address, or go back to your boards." />,
  errorComponent: ({ error }: ErrorComponentProps) => (
    <Notice title="This page didn't load" detail={errorMessage(error) ?? 'Try again in a moment.'} />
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
