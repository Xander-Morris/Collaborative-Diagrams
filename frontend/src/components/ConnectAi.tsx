import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Copy } from 'lucide-react'
import { keyQuery, useCreateKey, useRemoveKey } from '@/src/api/key'
import { aiApps, NO_KEY, requests } from '@/src/lib/aiApps'
import { play } from '@/src/lib/sound'
import { cn, formatTime } from '@/src/lib/utils'
import { ErrorNote } from './ErrorNote'
import { Button, buttonVariants } from './ui/button'

const CHECK_EVERY_MS = 2500

/** Walks someone through letting their own AI app draw on their boards. `board` is a link to one to draw on. */
export function ConnectAi({ board }: { board?: string }) {
  const status = useQuery({
    ...keyQuery,
    // Until the AI gets in, so that the page can say so the moment it does.
    refetchInterval: ({ state: { data } }) => (data?.createdAt && !data.usedAt ? CHECK_EVERY_MS : false)
  })
  const create = useCreateKey()
  const remove = useRemoveKey()
  const [chosen, setChosen] = useState('claude-code')
  const busy = create.isPending || remove.isPending
  const key = create.data?.key
  const createdAt = status.data?.createdAt
  const usedAt = status.data?.usedAt
  const address = `${window.location.origin}/mcp`
  const apps = aiApps(address, key ?? NO_KEY)
  const app = apps.find(({ id }) => id === chosen)!
  const needsPublicAddress = app.id === 'claude' && window.location.protocol !== 'https:'

  return (
    <ol className="space-y-8">
      <Step number={1} title="Pick the AI app you use">
        <div role="radiogroup" aria-label="AI app" className="flex flex-wrap gap-2">
          {apps.map(({ id, name }) => (
            <label
              key={id}
              className="cursor-pointer rounded-lg border border-input bg-card px-3 py-1.5 text-sm font-medium text-heading transition-colors has-checked:border-brand has-checked:bg-brand/10 has-focus-visible:ring-3 has-focus-visible:ring-ring/50 hover:border-brand"
            >
              <input
                type="radio"
                name="ai-app"
                className="sr-only"
                checked={id === chosen}
                onChange={() => {
                  setChosen(id)
                  play('pick')
                }}
              />
              {name}
            </label>
          ))}
        </div>
      </Step>

      <Step number={2} title="Make a key" done={Boolean(createdAt)}>
        <p>
          The key lets your AI in as you, and is filled in below. Anyone who has it can edit your boards, so keep it to
          yourself.
        </p>
        {key ? (
          <>
            <Copyable label="Your key" value={key} />
            <p className="text-sm text-muted-foreground">It won’t be shown again once you leave this page.</p>
          </>
        ) : (
          createdAt && (
            <p className="text-sm text-muted-foreground">
              You made a key on {new Date(createdAt).toLocaleDateString()}. It can’t be shown again. If you no longer
              have it, replace it, which stops the old one.
            </p>
          )
        )}
        <ErrorNote error={status.error ?? create.error ?? remove.error} />
        <div className="flex gap-2">
          {!key && (
            <Button
              variant={createdAt ? 'outline' : 'default'}
              disabled={busy}
              onClick={() => create.mutate(undefined, { onSuccess: () => play('connect') })}
            >
              {createdAt ? 'Replace key' : 'Make a key'}
            </Button>
          )}
          {createdAt && (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => remove.mutate(undefined, { onSuccess: () => create.reset() })}
            >
              Remove key
            </Button>
          )}
        </div>
      </Step>

      <Step number={3} title={`Add it to ${app.name === 'Another app' ? 'your app' : app.name}`} done={Boolean(usedAt)}>
        {needsPublicAddress && (
          <p className="rounded-lg border border-waiting/50 bg-waiting/10 px-3 py-2 text-sm">
            The Claude app connects from the internet, so it can’t reach {window.location.host}. Use this page on your
            published site, or pick an app that runs on this computer.
          </p>
        )}
        {app.link && key && (
          <a href={app.link} className={buttonVariants()}>
            Add to {app.name}
          </a>
        )}
        <p>{app.how}</p>
        <Copyable label={`Setup for ${app.name}`} value={app.code} />
        {!key && app.code.includes(NO_KEY) && (
          <p className="text-sm text-muted-foreground">
            {createdAt ? `Put your key in place of ${NO_KEY}.` : 'Make a key first, and it is filled in here for you.'}
          </p>
        )}
        <Connection createdAt={createdAt} usedAt={usedAt} check={app.check} />
      </Step>

      <Step number={4} title="Ask it to draw">
        <p>
          Say it in your AI app, in your own words. It replies with a link to the board. Open it to watch the shapes
          appear, and click your AI’s picture at the top to follow along.
        </p>
        {requests(board).map(({ about, text }) => (
          <Copyable key={about} label={about} value={text} plain />
        ))}
      </Step>
    </ol>
  )
}

function Step({
  number,
  title,
  done,
  children
}: {
  number: number
  title: string
  done?: boolean
  children: ReactNode
}) {
  return (
    <li className="flex gap-4">
      <span
        aria-hidden
        className={cn(
          'grid size-8 shrink-0 place-items-center rounded-full border-2 text-sm font-semibold transition-colors',
          done ? 'border-good bg-good text-card' : 'border-brand bg-card text-brand'
        )}
      >
        {done ? <Check className="size-4 animate-pop" strokeWidth={3} /> : number}
      </span>
      <div className="min-w-0 flex-1 space-y-3">
        <h2 className="pt-0.5 text-lg font-semibold">{title}</h2>
        {children}
      </div>
    </li>
  )
}

type ConnectionProps = { createdAt?: string | null; usedAt?: string | null; check: string }

function Connection({ createdAt, usedAt, check }: ConnectionProps) {
  const waited = useRef(false)
  useEffect(() => {
    if (usedAt && waited.current) play('success')
    waited.current = Boolean(createdAt) && !usedAt
  }, [createdAt, usedAt])

  if (!createdAt) return null
  return (
    <div role="status" className="flex items-start gap-3 rounded-lg border bg-card px-3 py-2.5 text-sm">
      <span className="relative mt-1.5 flex size-2.5 shrink-0">
        {!usedAt && <span className="absolute size-full animate-ping rounded-full bg-waiting" />}
        <span className={cn('relative size-full rounded-full', usedAt ? 'animate-pop bg-good' : 'bg-waiting')} />
      </span>
      {usedAt ? (
        <p>
          <strong className="font-semibold text-heading">Your AI is connected.</strong> It last got in at{' '}
          {formatTime(usedAt)}.
        </p>
      ) : (
        <p>
          <strong className="font-semibold text-heading">Waiting for your AI.</strong> This changes by itself when it
          connects. {check}
        </p>
      )}
    </div>
  )
}

function Copyable({ label, value, plain }: { label: string; value: string; plain?: boolean }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    await navigator.clipboard.writeText(value)
    play('pick')
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <figure className="overflow-hidden rounded-lg border bg-card">
      <figcaption className="flex items-center justify-between gap-2 border-b py-1 pr-1 pl-3 text-sm text-muted-foreground">
        {label}
        <Button variant="ghost" size="sm" aria-label={`Copy ${label.toLowerCase()}`} onClick={copy}>
          {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy'}
        </Button>
      </figcaption>
      <pre
        data-testid={label}
        className={cn('px-3 py-2.5 text-sm wrap-anywhere whitespace-pre-wrap text-heading', plain && 'font-sans')}
      >
        {value}
      </pre>
    </figure>
  )
}
