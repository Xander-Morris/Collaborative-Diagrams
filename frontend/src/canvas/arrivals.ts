import { useEffect, useState } from 'react'
import type { BoardDocument } from '@/src/sync/document'
import type { NodeElement } from '@/src/sync/protocol'
import { play } from '@/src/lib/sound'

/** A shape that was just added or deleted, and the effect to show there. */
export type Burst = { key: number; added: boolean; element: NodeElement }

type Seen = {
  document: BoardDocument
  live: boolean
  /** Everything that appeared while watching. Kept, because taking the mark off would cut its animation short. */
  arrived: ReadonlySet<string>
  bursts: readonly Burst[]
  /** What the last change did. */
  added: number
  connected: number
  removed: number
}

/** Few enough to stay quick when a lot changes at once. */
const MAX_BURSTS = 8
/** Notes for shapes that appear together, such as when pasting. */
const MAX_NOTES = 3
const NOTE_EVERY_MS = 70

const start = (document: BoardDocument, live: boolean): Seen => ({
  document,
  live,
  arrived: new Set(),
  bursts: [],
  added: 0,
  connected: 0,
  removed: 0
})

export function look(seen: Seen, document: BoardDocument, live: boolean): Seen {
  // Opening a board, or looking at an old version, isn't something happening on it.
  if (!live || !seen.live) return start(document, live)
  const created = [...document.values()].filter(({ id }) => !seen.document.has(id))
  const deleted = [...seen.document.values()].filter(({ id }) => !document.has(id))
  if (created.length === 0 && deleted.length === 0) return { ...seen, document, added: 0, connected: 0, removed: 0 }

  const changed = [
    ...created.map((element) => ({ element, added: true })),
    ...deleted.map((element) => ({ element, added: false }))
  ]
  const next = (seen.bursts.at(-1)?.key ?? 0) + 1
  const bursts = changed.flatMap(({ element, added }, index): Burst[] =>
    element.kind === 'node' ? [{ key: next + index, added, element }] : []
  )
  const added = created.filter(({ kind }) => kind === 'node').length
  return {
    document,
    live,
    arrived: new Set([...seen.arrived, ...created.map(({ id }) => id)]),
    bursts: [...seen.bursts, ...bursts].slice(-MAX_BURSTS),
    added,
    connected: created.length - added,
    removed: deleted.length
  }
}

/** Notices what appears on and disappears from a board while it is open, and plays its sounds. */
export function useArrivals(document: BoardDocument, live: boolean) {
  const [seen, setSeen] = useState(() => start(document, live))
  // While rendering rather than after it, so that nothing shows for a moment before it pops in.
  if (seen.document !== document || seen.live !== live) setSeen(look(seen, document, live))

  useEffect(() => {
    if (seen.added > 0) {
      play('add')
      for (let note = 1; note < Math.min(seen.added, MAX_NOTES); note++)
        setTimeout(() => play('add'), note * NOTE_EVERY_MS)
    } else if (seen.connected > 0) play('connect')
    else if (seen.removed > 0) play('remove')
  }, [seen])

  return seen
}
