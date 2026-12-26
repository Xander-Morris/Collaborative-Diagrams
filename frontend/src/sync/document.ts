import type { Change, Element, ElementProps } from './protocol'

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

/** The properties of `to` that `from` doesn't share. Both are the same kind of element. */
export function changedProps(from: Element, to: Element): ElementProps {
  const old = new Map<string, unknown>(Object.entries(from))
  const props: ElementProps = Object.fromEntries(Object.entries(to).filter(([name, value]) => old.get(name) !== value))
  // Only text that was formatted has a format, and an update can't take a property away.
  if ('format' in from && from.format && !('format' in to)) props.format = ''
  return props
}

/** The changes that turn one document into another, in an order the server accepts. */
export function changesBetween(from: BoardDocument, to: BoardDocument): Change[] {
  const deletes: Change[] = []
  const nodes: Change[] = []
  const connectors: Change[] = []
  const updates: Change[] = []
  for (const id of from.keys()) if (!to.has(id)) deletes.push({ type: 'delete', id })
  for (const [id, element] of to) {
    const current = from.get(id)
    if (!current) {
      // Connectors can only join shapes that are already there.
      ;(element.kind === 'node' ? nodes : connectors).push({ type: 'create', element })
    } else if (current !== element) {
      const props = changedProps(current, element)
      if (Object.keys(props).length > 0) updates.push({ type: 'update', id, props })
    }
  }
  return [...deletes, ...nodes, ...connectors, ...updates]
}
