import type { ComponentProps, FormEvent } from 'react'
import { Link, useRouter } from '@tanstack/react-router'
import { useAuthenticate } from '@/src/api/auth'
import { ErrorNote } from './ErrorNote'
import { Button } from './ui/button'
import { Input } from './ui/input'

type Props = {
  mode: 'login' | 'signup'
  /** Where to go afterwards. */
  redirect: string | undefined
}

export function AuthForm({ mode, redirect }: Props) {
  const router = useRouter()
  const authenticate = useAuthenticate()
  const signingUp = mode === 'signup'

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const login = { email: String(form.get('email')), password: String(form.get('password')) }
    authenticate.mutate(signingUp ? { ...login, displayName: String(form.get('displayName')) } : login, {
      onSuccess: () => router.history.push(redirect ?? '/boards')
    })
  }

  return (
    <main className="m-auto w-full max-w-sm p-6">
      <h1 className="text-2xl font-semibold tracking-tight">{signingUp ? 'Sign up' : 'Log in'}</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {signingUp ? 'Boards you made as a guest are kept.' : 'Boards you made as a guest move to your account.'}
      </p>
      <form onSubmit={onSubmit} className="mt-6 space-y-4">
        {signingUp && (
          <Field label="Name" name="displayName" autoComplete="name" maxLength={60} pattern=".*\S.*" autoFocus />
        )}
        <Field label="Email" name="email" type="email" autoComplete="email" maxLength={254} autoFocus={!signingUp} />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete={signingUp ? 'new-password' : 'current-password'}
          minLength={signingUp ? 8 : undefined}
          maxLength={72}
          hint={signingUp ? 'At least 8 characters.' : undefined}
        />
        <ErrorNote error={authenticate.error} />
        <Button type="submit" className="w-full" disabled={authenticate.isPending}>
          {signingUp ? 'Sign up' : 'Log in'}
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted-foreground">
        {signingUp ? 'Already have an account? ' : 'New here? '}
        <Link to={signingUp ? '/login' : '/signup'} search={{ redirect }} className="text-brand hover:underline">
          {signingUp ? 'Log in' : 'Sign up'}
        </Link>
      </p>
    </main>
  )
}

function Field({ label, hint, ...props }: ComponentProps<'input'> & { label: string; hint?: string }) {
  return (
    <div>
      <label className="block text-sm font-medium text-heading">
        {label}
        <Input required className="mt-1.5" {...props} />
      </label>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}
