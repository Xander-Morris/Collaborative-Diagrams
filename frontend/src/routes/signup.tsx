import { createFileRoute, redirect } from '@tanstack/react-router'
import { meQuery } from '@/src/api/auth'
import { SignIn } from '@/src/components/SignIn'
import { signInSearch } from '@/src/lib/redirect'

export const Route = createFileRoute('/signup')({
  validateSearch: signInSearch,
  beforeLoad: async ({ context: { queryClient }, search }) => {
    const me = await queryClient.ensureQueryData(meQuery)
    if (me) throw redirect({ href: search.redirect ?? '/boards' })
  },
  component: SignUp
})

function SignUp() {
  const { redirect, error } = Route.useSearch()
  return <SignIn mode="signup" redirect={redirect} error={error} />
}
