import type { ReactNode } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { versionListQuery } from '@/src/api/history'
import { Avatar } from './Avatar'
import { ErrorNote } from './ErrorNote'
import { Button } from './ui/button'

const times = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

type Props = {
  boardId: string
  /** The version on the canvas, or null for the board as it is now. */
  viewing: number | null
  onView: (seq: number | null) => void
  /** Missing until the version has loaded. */
  onRestore?: () => void
  /** Why the version couldn't be loaded. */
  error: Error | null
  onClose: () => void
}

/** Lists earlier versions of the board, next to the canvas that shows the chosen one. */
export function HistoryPanel({ boardId, viewing, onView, onRestore, error, onClose }: Props) {
  const versions = useInfiniteQuery(versionListQuery(boardId))
  const items = versions.data?.pages.flatMap((page) => page.items)

  return (
    <aside aria-label="History" className="flex w-72 max-w-[80vw] shrink-0 flex-col border-l bg-card text-sm">
      <div className="flex h-12 shrink-0 items-center justify-between pr-2 pl-4">
        <h2 className="font-medium">History</h2>
        <Button variant="ghost" size="icon" aria-label="Close history" onClick={onClose}>
          <X />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <Entry current={viewing === null} onClick={() => onView(null)}>
          <span className="font-medium text-heading">Now</span>
        </Entry>
        {items?.map(({ seq, savedAt, edits, people }) => (
          <Entry key={seq} current={viewing === seq} onClick={() => onView(seq)}>
            <time dateTime={savedAt} className="font-medium text-heading tabular-nums">
              {times.format(new Date(savedAt))}
            </time>
            <span className="text-muted-foreground">{edits === 1 ? '1 edit' : `${edits} edits`}</span>
            <span className="mt-1 flex items-center gap-2 text-muted-foreground">
              <span className="flex -space-x-1.5">
                {people.slice(0, 3).map(({ id, displayName, color }) => (
                  <Avatar key={id} name={displayName} color={color} />
                ))}
              </span>
              <span className="truncate">{people.map(({ displayName }) => displayName).join(', ')}</span>
            </span>
          </Entry>
        ))}
        {items?.length === 0 && (
          <p className="px-2 py-3 text-muted-foreground">Edits to this board will appear here.</p>
        )}
        <ErrorNote error={versions.error} />
        {versions.hasNextPage && (
          <Button
            variant="outline"
            className="mt-2 w-full"
            onClick={() => versions.fetchNextPage()}
            disabled={versions.isFetchingNextPage}
          >
            {versions.isFetchingNextPage ? 'Loading' : 'Show more'}
          </Button>
        )}
      </div>
      {viewing !== null && (
        <div className="border-t p-4">
          <ErrorNote error={error} />
          <Button className="w-full" disabled={!onRestore} onClick={onRestore}>
            Restore this version
          </Button>
          <p className="mt-2 text-muted-foreground">Restoring changes the board for everyone. You can undo it.</p>
        </div>
      )}
    </aside>
  )
}

function Entry({ current, ...props }: { current: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-current={current}
      className="flex w-full flex-col rounded-lg px-2 py-2 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 aria-current:bg-secondary"
      {...props}
    />
  )
}
