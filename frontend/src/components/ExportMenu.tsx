import { useEffect, useRef } from 'react'
import { Popover } from '@base-ui/react/popover'
import { skipToken, useQuery } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { exportFileUrl, exportQuery, useStartExport, type ExportFormat } from '@/src/api/exports'
import { ErrorNote } from './ErrorNote'
import { Button } from './ui/button'

const FORMATS: { format: ExportFormat; name: string; about: string }[] = [
  { format: 'png', name: 'PNG', about: 'An image, for chats and documents' },
  { format: 'svg', name: 'SVG', about: 'Stays sharp at any size, and can be edited' },
  { format: 'pdf', name: 'PDF', about: 'One page, for printing and sending' }
]

type Props = {
  boardId: string
  /** Why the board can't be exported at the moment, if it can't. */
  unavailable: string | null
}

export function ExportMenu({ boardId, unavailable }: Props) {
  const start = useStartExport(boardId)
  const id = start.data?.id
  const progress = useQuery({
    ...exportQuery(boardId, id ?? ''),
    ...(id === undefined && { queryFn: skipToken })
  })
  const url = progress.data?.status === 'done' ? exportFileUrl(boardId, progress.data.id) : null
  const failure = progress.data?.error
  const error = start.error ?? progress.error ?? (failure ? new Error(failure) : null)
  const preparing = start.isPending || (id !== undefined && !url && !error)
  const name = FORMATS.find(({ format }) => format === start.variables)?.name

  // Downloads by itself, even with the menu closed. Once for each file, however often this renders.
  const downloaded = useRef<string | null>(null)
  useEffect(() => {
    if (!url || url === downloaded.current) return
    downloaded.current = url
    download(url)
  }, [url])

  return (
    <Popover.Root>
      <Popover.Trigger render={<Button variant="outline" size="sm" />}>
        <Download /> <span className="max-sm:sr-only">Export</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={8} className="z-20">
          <Popover.Popup className="w-80 max-w-[calc(100vw-1rem)] rounded-xl border bg-popover p-4 text-sm shadow-md outline-none popup">
            <Popover.Title className="font-medium text-heading">Export this board</Popover.Title>
            <div className="mt-3 space-y-1">
              {FORMATS.map(({ format, name, about }) => (
                <button
                  key={format}
                  type="button"
                  aria-label={name}
                  disabled={preparing || unavailable !== null}
                  onClick={() => start.mutate(format)}
                  className="flex w-full items-baseline gap-3 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
                >
                  <span className="w-8 font-medium text-heading">{name}</span>
                  <span className="text-muted-foreground">{about}</span>
                </button>
              ))}
            </div>
            <div aria-live="polite" className="text-muted-foreground">
              {unavailable && <p className="mt-3">{unavailable}</p>}
              {preparing && <p className="mt-3">Preparing your {name}…</p>}
              {url && (
                <p className="mt-3">
                  Your {name} is ready.{' '}
                  <a href={url} download className="text-heading underline underline-offset-4">
                    Download again
                  </a>
                </p>
              )}
            </div>
            <ErrorNote error={error} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

function download(url: string) {
  const link = document.createElement('a')
  link.href = url
  link.download = ''
  link.click()
}
