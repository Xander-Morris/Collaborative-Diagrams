import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { keyQuery, useCreateKey, useRemoveKey } from '@/src/api/key'
import { ErrorNote } from './ErrorNote'
import { Button } from './ui/button'
import { Input } from './ui/input'

/** Gives someone's own AI app a way in, so that it can draw on their boards. */
export function ConnectAi({ onBack }: { onBack: () => void }) {
  const status = useQuery(keyQuery)
  const create = useCreateKey()
  const remove = useRemoveKey()
  const busy = create.isPending || remove.isPending
  const key = create.data?.key
  const address = `${window.location.origin}/mcp`
  const createdAt = status.data?.createdAt

  return (
    <div className="mt-3 space-y-3 border-t pt-3">
      <p>
        Your AI app can draw on your boards while you watch. Give it a link to an article, for example, and ask it to
        map out what it means.
      </p>
      {key ? (
        <>
          <p>Copy this now, because the key won't be shown again. Anyone who has it can edit your boards.</p>
          <Copyable
            label="Command for Claude Code"
            value={`claude mcp add --transport http diagrams ${address} --header "Authorization: Bearer ${key}"`}
          />
          <Copyable label="Address, for other apps" value={address} />
          <Copyable label="Key, for other apps" value={key} />
        </>
      ) : (
        createdAt && (
          <p className="text-muted-foreground">
            You made a key on {new Date(createdAt).toLocaleDateString()}. A new one replaces it.
          </p>
        )
      )}
      <ErrorNote error={status.error ?? create.error ?? remove.error} />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onBack}>
          Back
        </Button>
        {createdAt && (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => remove.mutate(undefined, { onSuccess: () => create.reset() })}
          >
            Remove key
          </Button>
        )}
        {!key && (
          <Button size="sm" disabled={busy} onClick={() => create.mutate()}>
            {createdAt ? 'Replace key' : 'Make a key'}
          </Button>
        )}
      </div>
    </div>
  )
}

function Copyable({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    await navigator.clipboard.writeText(value)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <div>
      <p className="mb-1 text-xs text-muted-foreground">{label}</p>
      <div className="flex gap-2">
        <Input readOnly aria-label={label} value={value} onFocus={(event) => event.target.select()} />
        <Button variant="outline" aria-label={`Copy ${label.toLowerCase()}`} onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </div>
  )
}
