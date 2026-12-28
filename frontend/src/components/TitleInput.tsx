import { useState } from 'react'
import { cn } from '@/src/lib/utils'
import { Input } from './ui/input'

type Props = {
  title: string
  className?: string
  onSave: (title: string) => void
  /** Editing is over, whether or not anything was saved. */
  onClose: () => void
}

/** Saves on Enter or when the person clicks elsewhere. Escape leaves the title as it was. */
export function TitleInput({ title, className, onSave, onClose }: Props) {
  const [draft, setDraft] = useState(title)

  const save = () => {
    const next = draft.trim()
    onClose()
    if (next && next !== title) onSave(next)
  }

  return (
    <form
      className={cn('min-w-0 flex-1', className)}
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
    >
      <Input
        autoFocus
        aria-label="Board title"
        maxLength={120}
        value={draft}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => event.key === 'Escape' && onClose()}
      />
    </form>
  )
}
