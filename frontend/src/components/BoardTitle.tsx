import { useState } from 'react'
import { cn } from '@/src/lib/utils'
import { TitleInput } from './TitleInput'

type Props = { title: string; editable: boolean; onRename: (title: string) => void }

/** The open board's title. Clicking it edits it. */
export function BoardTitle({ title, editable, onRename }: Props) {
  const [editing, setEditing] = useState(false)
  if (editable && editing) {
    return <TitleInput title={title} className="max-w-96" onSave={onRename} onClose={() => setEditing(false)} />
  }
  return (
    <h1 className={cn('min-w-0 font-medium', editable ? '-mx-2' : 'truncate')}>
      {editable ? (
        <button
          type="button"
          title="Rename"
          className="block max-w-full cursor-text truncate rounded-md px-2 py-1 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
          onClick={() => setEditing(true)}
        >
          {title}
        </button>
      ) : (
        title
      )}
    </h1>
  )
}
