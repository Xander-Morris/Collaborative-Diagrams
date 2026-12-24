import { createFileRoute, redirect } from '@tanstack/react-router'
import { meQuery } from '@/src/api/auth'
import { ResetPassword } from '@/src/components/ResetPassword'
import { redirectSearch } from '@/src/lib/redirect'

export const Route = createFileRoute('/reset')({
  validateSearch: redirectSearch,
  beforeLoad: async ({ context: { queryClient }, search }) => {
    const me = await queryClient.ensureQueryData(meQuery)
    if (me) throw redirect({ href: search.redirect ?? '/boards' })
  },
  component: Reset
})

function Reset() {
  return <ResetPassword redirect={Route.useSearch().redirect} />
}
