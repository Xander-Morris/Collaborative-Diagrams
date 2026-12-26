import { cn } from '@/src/lib/utils'

type Props = {
  label: string
  name: string
  className?: string
  onFinish: (label: string, height: number) => void
}

/** Clicking away or pressing Escape saves. The server allows 500 characters. */
export function LabelEditor({ label, name, className, onFinish }: Props) {
  return (
    <textarea
      autoFocus
      rows={1}
      maxLength={500}
      aria-label={name}
      placeholder="Type something"
      defaultValue={label}
      // The class names stop React Flow from dragging, panning, or zooming in response.
      className={cn(
        'nodrag nopan nowheel field-sizing-content resize-none bg-transparent outline-none select-text placeholder:text-muted-foreground',
        className
      )}
      onFocus={(event) => event.currentTarget.select()}
      onBlur={(event) => onFinish(event.currentTarget.value, event.currentTarget.scrollHeight)}
      onKeyDown={(event) => event.key === 'Escape' && event.currentTarget.blur()}
    />
  )
}
