import type { Change, Element } from './protocol'

export type BoardDocument = ReadonlyMap<string, Element>

export function toDocument(elements: Iterable<Element>): BoardDocument {
  return new Map(Array.from(elements, (element) => [element.id, element]))
}

/**
 * Returns the document after some changes. Elements they don't touch keep their identity, so views can skip them.
 *
 * Used for confirmed operations and for guessing what a pending one will do. A guess can meet elements that others
 * deleted, so changes that no longer make sense are skipped. The server's answer replaces the guess either way.
 */
export function applyChanges(document: BoardDocument, changes: readonly Change[]): BoardDocument {
  const next = new Map(document)
  for (const change of changes) {
    if (change.type === 'create') {
      const { element } = change
      const connected = element.kind === 'node' || (next.has(element.from) && next.has(element.to))
      if (connected && !next.has(element.id)) next.set(element.id, element)
    } else if (change.type === 'update') {
      const current = next.get(change.id)
      if (current) next.set(change.id, { ...current, ...change.props } as Element)
    } else if (next.delete(change.id)) {
      for (const element of next.values()) {
        if (element.kind === 'connector' && (element.from === change.id || element.to === change.id)) {
          next.delete(element.id)
        }
      }
    }
  }
  return next
}
