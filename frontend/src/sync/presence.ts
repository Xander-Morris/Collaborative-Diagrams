import type { Frame, Person, PresenceUpdate, ServerMessage } from './protocol'

export type Cursor = { person: Person; x: number; y: number }

type Point = { x: number; y: number }

/**
 * Who else has the board open, where they are pointing, and what they are dragging. Kept apart from the document,
 * because it changes many times a second and is never saved.
 */
export class PresenceStore {
  private readonly listeners = new Set<() => void>()
  private readonly latest = new Map<string, PresenceUpdate>()
  // Each keeps its identity until it changes, so a moving cursor doesn't redraw the board.
  private people: readonly Person[] = []
  private cursors: readonly Cursor[] = []
  private frames: ReadonlyMap<string, Frame> = new Map()

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getPeople = () => this.people
  getCursors = () => this.cursors
  /** Shapes other people are dragging, by id. */
  getFrames = () => this.frames

  receive(message: Extract<ServerMessage, { type: 'people' | 'presence' }>) {
    if (message.type === 'people') {
      this.people = message.people
      const present = new Set(message.people.map((person) => person.connectionId))
      for (const id of this.latest.keys()) if (!present.has(id)) this.latest.delete(id)
    } else {
      this.latest.set(message.from, { cursor: message.cursor, drag: message.drag })
    }
    this.update()
  }

  clear() {
    if (this.people.length === 0) return
    this.people = []
    this.latest.clear()
    this.update()
  }

  private update() {
    this.cursors = this.people.flatMap((person) => {
      const cursor = this.latest.get(person.connectionId)?.cursor
      return cursor ? [{ person, ...cursor }] : []
    })
    const frames = [...this.latest.values()].flatMap(({ drag }) => drag)
    if (frames.length > 0 || this.frames.size > 0) {
      this.frames = new Map(frames.map((frame) => [frame.id, frame]))
    }
    this.listeners.forEach((listener) => listener())
  }
}

const SEND_EVERY_MS = 50
/** The server ignores any beyond this. */
const MAX_DRAGGED = 200

/** Reports this person's pointer and drags, at most 20 times a second. The last change is always sent. */
export class PresenceReporter {
  private readonly send: (presence: PresenceUpdate) => void
  private presence: PresenceUpdate = { cursor: null, drag: [] }
  private timer: ReturnType<typeof setTimeout> | undefined
  private changed = false

  constructor(send: (presence: PresenceUpdate) => void) {
    this.send = send
  }

  cursor(cursor: Point | null) {
    if (cursor || this.presence.cursor) this.report({ cursor })
  }

  drag(drag: Frame[]) {
    if (drag.length > 0 || this.presence.drag.length > 0) this.report({ drag: drag.slice(0, MAX_DRAGGED) })
  }

  private report(change: Partial<PresenceUpdate>) {
    this.presence = { ...this.presence, ...change }
    this.changed = true
    if (this.timer === undefined) this.flush()
  }

  private flush = () => {
    this.timer = undefined
    if (!this.changed) return
    this.changed = false
    this.send(this.presence)
    this.timer = setTimeout(this.flush, SEND_EVERY_MS)
  }
}
