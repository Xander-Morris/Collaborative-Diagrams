import { changedProps, changesBetween, type BoardDocument } from './document'
import type { Change, Element } from './protocol'

/** One thing this person did: each element it touched, as it was before and after. Missing means it didn't exist. */
export type Step = {
  opIds: string[]
  edits: ReadonlyMap<string, { before?: Element; after?: Element }>
}

const MAX_STEPS = 100

/**
 * What this person can undo and redo. Steps are compared with the board as it is now, so undoing never takes back
 * what someone else has done since.
 */
export class History {
  private past: Step[] = []
  private future: Step[] = []

  get canUndo() {
    return this.past.length > 0
  }

  get canRedo() {
    return this.future.length > 0
  }

  /** Remembers a new edit. With `amend`, it becomes part of the one before, and both are undone together. */
  record(step: Step, amend: boolean) {
    this.future = []
    const last = amend ? this.past.pop() : undefined
    push(this.past, last ? merge(last, step) : step)
  }

  /** What to do to undo the last step that still can be, or null when there is none. */
  undo = (document: BoardDocument) => take(this.past, document)
  redo = (document: BoardDocument) => take(this.future, document)

  /** Undoing is an edit too, and undoing that is what redo does. */
  undone(step: Step) {
    push(this.future, step)
  }

  redone(step: Step) {
    push(this.past, step)
  }

  /** The server refused this operation, so there is nothing to undo. */
  forget(opId: string) {
    const kept = (step: Step) => !step.opIds.includes(opId)
    this.past = this.past.filter(kept)
    this.future = this.future.filter(kept)
  }
}

export function stepBetween(before: BoardDocument, after: BoardDocument, opIds: string[]): Step {
  const edits = new Map<string, { before?: Element; after?: Element }>()
  for (const [id, element] of before) {
    if (after.get(id) !== element) edits.set(id, { before: element, after: after.get(id) })
  }
  for (const [id, element] of after) if (!before.has(id)) edits.set(id, { after: element })
  return { opIds, edits }
}

function merge(first: Step, second: Step): Step {
  const edits = new Map(first.edits)
  for (const [id, { before, after }] of second.edits) {
    const earlier = edits.get(id)
    edits.set(id, { before: earlier ? earlier.before : before, after })
    // Made and then removed, so nothing happened.
    if (earlier && !earlier.before && !after) edits.delete(id)
  }
  return { opIds: [...first.opIds, ...second.opIds], edits }
}

function push(steps: Step[], step: Step) {
  if (step.edits.size === 0) return
  steps.push(step)
  if (steps.length > MAX_STEPS) steps.shift()
}

function take(steps: Step[], document: BoardDocument): Change[] | null {
  for (let step = steps.pop(); step; step = steps.pop()) {
    const changes = changesBetween(document, without(document, step))
    // Nothing is left of a step when others have since changed or deleted everything in it.
    if (changes.length > 0) return changes
  }
  return null
}

/** The board as if a step had never happened, apart from what others changed since. */
function without(document: BoardDocument, { edits }: Step): BoardDocument {
  const result = new Map(document)
  for (const [id, { before, after }] of edits) {
    const current = result.get(id)
    if (!before) {
      result.delete(id)
    } else if (!after) {
      if (!current) result.set(id, before)
    } else if (current) {
      const now = new Map<string, unknown>(Object.entries(current))
      const mine = new Map<string, unknown>(Object.entries(after))
      const restored = Object.entries(changedProps(after, before)).filter(([name]) => now.get(name) === mine.get(name))
      result.set(id, { ...current, ...Object.fromEntries(restored) } as Element)
    }
  }
  // The shapes a connector joins may be gone, whoever deleted them.
  for (const [id, element] of result) {
    if (element.kind === 'connector' && !(result.has(element.from) && result.has(element.to))) result.delete(id)
  }
  return result
}
