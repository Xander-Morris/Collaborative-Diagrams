import { errorMessage } from '@/src/lib/utils'

export function ErrorNote({ error }: { error: Error | null }) {
  if (!error) return null
  return (
    <p role="alert" className="my-2 text-sm text-destructive">
      {errorMessage(error)}
    </p>
  )
}
