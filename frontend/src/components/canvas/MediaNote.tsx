import { X } from 'lucide-react'

type Props = { uploads: number; problem: string | null; dismiss: () => void }

/** Says how pasted files are doing. */
export function MediaNote({ uploads, problem, dismiss }: Props) {
  if (uploads === 0 && !problem) return null
  return (
    <div className="absolute bottom-16 left-1/2 z-10 flex max-w-md -translate-x-1/2 items-start gap-2 rounded-xl border bg-card px-3 py-2 text-sm shadow-md">
      {uploads > 0 ? (
        <p aria-live="polite">Uploading…</p>
      ) : (
        <>
          <p role="alert" className="text-destructive">
            {problem}.
          </p>
          <button type="button" aria-label="Dismiss" className="mt-0.5" onClick={dismiss}>
            <X className="size-4" />
          </button>
        </>
      )}
    </div>
  )
}
