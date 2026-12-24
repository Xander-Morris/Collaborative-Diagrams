import { useState, type FormEvent } from 'react'
import { Link, useRouter } from '@tanstack/react-router'
import { useFinishReset, useStartReset } from '@/src/api/auth'
import { ErrorNote } from './ErrorNote'
import { Field } from './Field'
import { Button } from './ui/button'

/** Replaces a forgotten password, using a code sent to the account's email. */
export function ResetPassword({ redirect }: { redirect: string | undefined }) {
  const router = useRouter()
  const start = useStartReset()
  const finish = useFinishReset()
  /** What was typed last, to correct when starting over. */
  const [email, setEmail] = useState('')

  const sendCode = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const address = String(new FormData(event.currentTarget).get('email'))
    setEmail(address)
    start.mutate({ email: address })
  }

  const changePassword = (event: FormEvent<HTMLFormElement>, id: string) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    finish.mutate(
      { id, code: String(form.get('code')), password: String(form.get('password')) },
      { onSuccess: () => router.history.push(redirect ?? '/boards') }
    )
  }

  const startOver = () => {
    start.reset()
    finish.reset()
  }

  // Keyed, so that what was typed in one step is not left in the boxes of the next.
  if (start.data) {
    const { id } = start.data
    return (
      <main key="code" className="m-auto w-full max-w-sm p-6">
        <h1 className="text-2xl font-semibold tracking-tight">Check your email</h1>
        <p className="mt-2 text-muted-foreground">
          If <strong className="break-words text-heading">{email}</strong> has an account, we sent it an 8-digit code.
          It works for 15 minutes.
        </p>
        <form onSubmit={(event) => changePassword(event, id)} className="mt-6 space-y-4">
          <Field
            label="Code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{8}"
            maxLength={8}
            title="The 8 digits from the email"
            autoFocus
          />
          <Field
            label="New password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={72}
            hint="At least 8 characters. You will be logged out everywhere else."
          />
          <ErrorNote error={finish.error} />
          <Button type="submit" className="w-full" disabled={finish.isPending}>
            Change password
          </Button>
        </form>
        <div className="mt-4 flex justify-center">
          <Button variant="ghost" onClick={startOver} disabled={finish.isPending}>
            Start over
          </Button>
        </div>
      </main>
    )
  }

  return (
    <main key="email" className="m-auto w-full max-w-sm p-6">
      <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
      <p className="mt-2 text-muted-foreground">We will email you a code to set a new one.</p>
      <form onSubmit={sendCode} className="mt-6 space-y-4">
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          maxLength={254}
          defaultValue={email}
          autoFocus
        />
        <ErrorNote error={start.error} />
        <Button type="submit" className="w-full" disabled={start.isPending}>
          Send a code
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted-foreground">
        Remembered it?{' '}
        <Link to="/login" search={{ redirect }} className="text-brand hover:underline">
          Log in
        </Link>
      </p>
    </main>
  )
}
