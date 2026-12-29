import { useState, type FormEvent } from 'react'
import { Popover } from '@base-ui/react/popover'
import { useQueryClient } from '@tanstack/react-query'
import { Info } from 'lucide-react'
import { boardKeys, useUpdateBoard, type Board } from '@/src/api/boards'
import { formatTime } from '@/src/lib/utils'
import { ErrorNote } from './ErrorNote'
import { Button } from './ui/button'

/** What a board is about, and when it was made and edited. */
export function DetailsMenu({ board, editable }: { board: Board; editable: boolean }) {
  const queryClient = useQueryClient()
  const update = useUpdateBoard()
  /** Null until something is typed. Kept while the menu is closed, so that a stray click loses nothing. */
  const [draft, setDraft] = useState<string | null>(null)

  const save = (event: FormEvent) => {
    event.preventDefault()
    update.mutate({ id: board.id, description: draft!.trim() }, { onSuccess: () => setDraft(null) })
  }

  // Drawing changes when it was last edited, which nobody is told about.
  const refresh = (open: boolean) => open && queryClient.invalidateQueries({ queryKey: boardKeys.detail(board.id) })

  return (
    <Popover.Root onOpenChange={refresh}>
      <Popover.Trigger render={<Button variant="ghost" size="icon" aria-label="Board details" title="Board details" />}>
        <Info />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={8} className="z-20">
          <Popover.Popup className="w-80 max-w-[calc(100vw-1rem)] space-y-3 rounded-xl border bg-popover p-4 text-sm shadow-md outline-none popup">
            <Popover.Title className="font-medium text-heading">Board details</Popover.Title>
            {editable ? (
              <form onSubmit={save}>
                <label className="block">
                  <span className="mb-1.5 block text-muted-foreground">Description</span>
                  <textarea
                    rows={4}
                    maxLength={1000}
                    placeholder="What this board is about"
                    className="block w-full resize-y rounded-lg border border-input bg-card px-3 py-2 text-heading outline-none placeholder:text-muted-foreground/70 focus-visible:border-primary/60 focus-visible:ring-3 focus-visible:ring-primary/15"
                    value={draft ?? board.description}
                    onChange={(event) => setDraft(event.target.value)}
                  />
                </label>
                <ErrorNote error={update.error} />
                {draft !== null && draft.trim() !== board.description && (
                  <div className="mt-2 flex justify-end gap-2">
                    <Button type="button" variant="ghost" size="sm" onClick={() => setDraft(null)}>
                      Cancel
                    </Button>
                    <Button type="submit" size="sm" disabled={update.isPending}>
                      Save
                    </Button>
                  </div>
                )}
              </form>
            ) : (
              <p className="whitespace-pre-wrap break-words">{board.description || 'No description.'}</p>
            )}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-t pt-3">
              <dt className="text-muted-foreground">Created</dt>
              <dd>{formatTime(board.createdAt)}</dd>
              <dt className="text-muted-foreground">Last edited</dt>
              <dd>{formatTime(board.updatedAt)}</dd>
            </dl>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
