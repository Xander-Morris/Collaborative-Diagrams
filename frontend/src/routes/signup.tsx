import { createFileRoute, redirect } from '@tanstack/react-router'
import { meQuery } from '@/src/api/auth'
import { AuthForm } from '@/src/components/AuthForm'
import { redirectSearch } from '@/src/lib/redirect'

export const Route = createFileRoute('/signup')({
  validateSearch: redirectSearch,
  beforeLoad: async ({ context: { queryClient }, search }) => {
    const me = await queryClient.ensureQueryData(meQuery)
    if (me && !me.guest) throw redirect({ href: search.redirect ?? '/boards' })
  },
  component: SignUp
})

function SignUp() {
  return <AuthForm mode="signup" redirect={Route.useSearch().redirect} />
}
