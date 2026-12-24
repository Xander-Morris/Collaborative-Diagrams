import { useState, type ComponentProps, type FormEvent } from 'react'
import { Link, useRouter } from '@tanstack/react-router'
import { useLogIn, useSignUp, useVerifyEmail, type SignUp } from '@/src/api/auth'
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
  const logIn = useLogIn()
  const signUp = useSignUp()
  /** The sign up waiting for its code. */
  const [signUpId, setSignUpId] = useState<string>()
  const signingUp = mode === 'signup'
  const { error, isPending } = signingUp ? signUp : logIn
  const onSignedIn = () => router.history.push(redirect ?? '/boards')

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const login = { email: String(form.get('email')), password: String(form.get('password')) }
    if (signingUp) {
      const details = { ...login, displayName: String(form.get('displayName')) }
      signUp.mutate(details, { onSuccess: ({ id }) => setSignUpId(id) })
    } else {
      logIn.mutate(login, { onSuccess: onSignedIn })
    }
  }

  if (signUpId && signUp.variables) {
    return (
      <VerifyEmail
        signUpId={signUpId}
        details={signUp.variables}
        onVerified={onSignedIn}
        onBack={() => setSignUpId(undefined)}
      />
    )
  }

  return (
    <main className="m-auto w-full max-w-sm p-6">
      <h1 className="text-2xl font-semibold tracking-tight">{signingUp ? 'Sign up' : 'Log in'}</h1>
      <form onSubmit={onSubmit} className="mt-6 space-y-4">
        {signingUp && (
          <Field
            label="Username"
            name="displayName"
            autoComplete="nickname"
            maxLength={60}
            pattern=".*\S.*"
            defaultValue={signUp.variables?.displayName}
            autoFocus
          />
        )}
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          maxLength={254}
          defaultValue={signUp.variables?.email}
          autoFocus={!signingUp}
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete={signingUp ? 'new-password' : 'current-password'}
          minLength={signingUp ? 8 : undefined}
          maxLength={72}
          hint={signingUp ? 'At least 8 characters.' : undefined}
        />
        <ErrorNote error={error} />
        <Button type="submit" className="w-full" disabled={isPending}>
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

type VerifyProps = {
  signUpId: string
  /** What was signed up with, to ask for another code. */
  details: SignUp
  onVerified: () => void
  onBack: () => void
}

/** Asks for the emailed code, which proves the address is theirs. */
function VerifyEmail({ signUpId, details, onVerified, onBack }: VerifyProps) {
  const verify = useVerifyEmail()
  const resend = useSignUp()
  const [id, setId] = useState(signUpId)
  const busy = verify.isPending || resend.isPending

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const code = String(new FormData(event.currentTarget).get('code'))
    resend.reset()
    verify.mutate({ id, code }, { onSuccess: onVerified })
  }

  const sendAgain = () => {
    verify.reset()
    // Only the newest code works from here on.
    resend.mutate(details, { onSuccess: (started) => setId(started.id) })
  }

  return (
    <main className="m-auto w-full max-w-sm p-6">
      <h1 className="text-2xl font-semibold tracking-tight">Check your email</h1>
      <p className="mt-2 text-muted-foreground">
        We sent a 6-digit code to <strong className="break-words text-heading">{details.email}</strong>. It works for 15
        minutes.
      </p>
      <form onSubmit={onSubmit} className="mt-6 space-y-4">
        <Field
          label="Code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          title="The 6 digits from the email"
          autoFocus
        />
        <ErrorNote error={verify.error ?? resend.error} />
        {resend.isSuccess && (
          <p role="status" className="text-sm text-muted-foreground">
            We sent a new code. Use the one in the latest email.
          </p>
        )}
        <Button type="submit" className="w-full" disabled={busy}>
          Finish signing up
        </Button>
      </form>
      <div className="mt-4 flex justify-center gap-2">
        <Button variant="ghost" onClick={sendAgain} disabled={busy}>
          Send a new code
        </Button>
        <Button variant="ghost" onClick={onBack} disabled={busy}>
          Change email
        </Button>
      </div>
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
