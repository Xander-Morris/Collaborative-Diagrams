import type { ComponentProps } from 'react'
import { Input } from './ui/input'

/** A labelled input that has to be filled in. */
export function Field({ label, hint, ...props }: ComponentProps<'input'> & { label: string; hint?: string }) {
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
