import type { Role } from '../api/boards'
import { applyChanges, toDocument, type BoardDocument } from './document'
import { History, stepBetween, type Step } from './history'
import { PresenceStore } from './presence'
import {
  CLOSE_NOT_FOUND,
  type Change,
  type ClientMessage,
  type Operation,
  type PresenceUpdate,
  type RejectionReason,
  type ServerMessage
} from './protocol'

/** The part of a WebSocket the engine uses. */
export type Socket = {
  send(data: string): void
  close(): void
  onmessage: ((event: MessageEvent<string>) => void) | null
  onclose: ((event: CloseEvent) => void) | null
}

/** Thrown by `connect` when retrying can't help, such as when the board doesn't exist. */
export class AccessLostError extends Error {}

/** Thrown by `connect` when the person has to log in first. They can do that in another tab, so it is retried. */
export class LoggedOutError extends Error {}

export type SyncStatus =
  /** Opening the first connection. */
  | 'connecting'
  | 'live'
  /** Lost the connection. Edits queue until it returns. */
  | 'offline'
  /** Disconnected on purpose by `stop`. */
  | 'stopped'
  /** Has to log in again. Edits queue, and it keeps trying in case that happens in another tab. */
  | 'logged-out'
  /** The board was deleted, or this user can't see it any more. */
  | 'lost'

export type SyncState = {
  /** What to draw: everything confirmed, with this client's unconfirmed edits on top. */
  document: BoardDocument
  status: SyncStatus
  role: Role | null
  /** How many edits the server hasn't confirmed. */
  pending: number
  /** Whether all of those are stored in this browser, so that closing the tab doesn't lose them. */
  kept: boolean
  canUndo: boolean
  canRedo: boolean
}

/** An edit that the server hasn't answered. */
export type Pending = { opId: string; changes: Change[] }

/** Keeps unsent edits somewhere that outlives the engine. */
export type UnsentStore = {
  /** What was left from before, oldest first. */
  load(): Promise<Pending[]>
  add(operations: Pending[]): Promise<void>
  remove(opId: string): Promise<void>
}

type Options = {
  /** Gets a ticket and opens a socket, resolving once it can send. */
  connect: () => Promise<{ socket: Socket; ticket: string }>
  onRejected?: (reason: RejectionReason, message: string) => void
  /** The board's title, description, or sharing changed, or may have while this was disconnected. */
  onDetails?: () => void
  /** Without this, or when it fails, unsent edits last only as long as the engine. */
  unsent?: UnsentStore
  random?: () => number
}

export type SubmitOptions = {
  /** Makes this part of the last edit, so that both are undone together. */
  amend?: boolean
}

const RETRY_BASE_MS = 500
const RETRY_MAX_MS = 15_000
const PING_EVERY_MS = 25_000
const PONG_WITHIN_MS = 10_000
/** Keeps operations below the server's limits on changes and message size. */
const MAX_CHANGES = 400

/**
 * Keeps one board in sync. Knows nothing about React or the DOM.
 *
 * `confirmed` is the board after operation `seq` of the server's log. Local edits show at once and wait in `pending`.
 * When any operation is confirmed, pending edits are replayed on top of it, so everyone ends with the server's order.
 */
export class SyncEngine {
  /** What other people are doing right now. */
  readonly presence = new PresenceStore()
  private readonly options: Options
  private readonly listeners = new Set<() => void>()
  private confirmed: BoardDocument = new Map()
  /** Null until the first welcome. */
  private seq: number | null = null
  private pending: Pending[] = []
  /** Which of `pending` are in `options.unsent`. */
  private readonly stored = new Set<string>()
  /** Settles once edits from before are in `pending`. */
  private restored: Promise<void> | undefined
  private readonly history = new History()
  private state: SyncState = {
    document: this.confirmed,
    status: 'stopped',
    role: null,
    pending: 0,
    kept: true,
    canUndo: false,
    canRedo: false
  }

  private socket: Socket | null = null
  /** Goes up whenever a connection starts or ends, so late events from an old one can be ignored. */
  private attempt = 0
  private failures = 0
  private retryTimer: ReturnType<typeof setTimeout> | undefined
  private pingTimer: ReturnType<typeof setTimeout> | undefined

  constructor(options: Options) {
    this.options = options
  }

  getState = (): SyncState => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Connects, or reconnects straight away if waiting to retry. */
  start() {
    const { status } = this.state
    if (status === 'live' || status === 'connecting' || status === 'lost') return
    if (status === 'stopped') this.update({ status: this.seq === null ? 'connecting' : 'offline' })
    this.failures = 0
    void this.open()
  }

  /** Disconnects but keeps the document and any unsent edits, so `start` can pick up again. */
  stop() {
    this.disconnect()
    if (this.state.status !== 'lost') this.update({ status: 'stopped' })
  }

  /** Applies an edit locally at once and sends it when connected. */
  submit(changes: Change[], { amend = false }: SubmitOptions = {}) {
    if (changes.length > 0) this.edit(changes, (step) => this.history.record(step, amend))
  }

  /** Takes back this person's last edit, except where others have changed the same things since. */
  undo() {
    const changes = this.history.undo(this.state.document)
    if (changes) this.edit(changes, (step) => this.history.undone(step))
    else this.update({})
  }

  redo() {
    const changes = this.history.redo(this.state.document)
    if (changes) this.edit(changes, (step) => this.history.redone(step))
    else this.update({})
  }

  private edit(changes: Change[], remember: (step: Step) => void) {
    const operations: Pending[] = []
    for (let start = 0; start < changes.length; start += MAX_CHANGES) {
      operations.push({ opId: crypto.randomUUID(), changes: changes.slice(start, start + MAX_CHANGES) })
    }
    this.pending.push(...operations)
    const document = applyChanges(this.state.document, changes)
    remember(
      stepBetween(
        this.state.document,
        document,
        operations.map(({ opId }) => opId)
      )
    )
    this.update({ document, pending: this.pending.length })
    void this.store(operations)
    if (this.state.status === 'live') {
      for (const operation of operations) this.send({ type: 'submit', ...operation })
    }
  }

  private async store(operations: Pending[]) {
    if (!this.options.unsent) return
    try {
      await this.options.unsent.add(operations)
    } catch {
      // Such as a full disk. They are still sent if the tab stays open, and `kept` says that it has to.
      return
    }
    for (const { opId } of operations) this.stored.add(opId)
    this.update({})
  }

  /** Puts edits from before in front of any made since. They are sent like all others, once connected. */
  private async restore(unsent: UnsentStore) {
    // If they can't be read, the board should still open.
    const operations = await unsent.load().catch((): Pending[] => [])
    for (const { opId } of operations) this.stored.add(opId)
    const made = new Set(this.pending.map(({ opId }) => opId))
    this.pending.unshift(...operations.filter(({ opId }) => !made.has(opId)))
    this.rebase()
  }

  /** The server committed or refused this edit. */
  private answered(opId: string) {
    const count = this.pending.length
    this.pending = this.pending.filter((operation) => operation.opId !== opId)
    // Most edits are someone else's.
    if (this.pending.length === count) return
    this.stored.delete(opId)
    // If this fails, it is only sent again next time, and the server knows that it had it.
    this.options.unsent?.remove(opId).catch(() => {})
  }

  /** Tells others what this person is doing. Skipped while offline, since it would be out of date by the time it arrived. */
  sendPresence(presence: PresenceUpdate) {
    if (this.state.status === 'live') this.send({ type: 'presence', ...presence })
  }

  private async open() {
    this.disconnect()
    const attempt = this.attempt
    if (this.options.unsent) {
      await (this.restored ??= this.restore(this.options.unsent))
      if (attempt !== this.attempt) return
    }
    try {
      const { socket, ticket } = await this.options.connect()
      if (attempt !== this.attempt) {
        socket.close()
        return
      }
      this.socket = socket
      socket.onmessage = (event) => {
        if (attempt === this.attempt) this.receive(JSON.parse(event.data) as ServerMessage)
      }
      socket.onclose = (event) => {
        if (attempt === this.attempt) this.connectionLost(event.code === CLOSE_NOT_FOUND)
      }
      this.send({ type: 'hello', ticket, lastSeq: this.seq ?? undefined })
      // Covers a server that accepts the socket but never says welcome.
      this.expectReply()
    } catch (error) {
      if (attempt !== this.attempt) return
      if (error instanceof LoggedOutError) this.update({ status: 'logged-out' })
      this.connectionLost(error instanceof AccessLostError)
    }
  }

  private disconnect() {
    this.attempt++
    clearTimeout(this.retryTimer)
    clearTimeout(this.pingTimer)
    this.socket?.close()
    this.socket = null
    this.presence.clear()
  }

  private connectionLost(permanently: boolean) {
    this.disconnect()
    if (permanently) {
      this.update({ status: 'lost' })
      return
    }
    if (this.state.status === 'live') this.update({ status: 'offline' })
    // Random delays stop every client returning at the same moment after a server restart.
    const ceiling = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** this.failures++)
    const random = this.options.random ?? Math.random
    this.retryTimer = setTimeout(() => void this.open(), ceiling * (0.5 + random() / 2))
  }

  private receive(message: ServerMessage) {
    this.scheduleHeartbeat()
    switch (message.type) {
      case 'welcome':
        this.welcome(message)
        break
      case 'committed':
        this.committed([message])
        break
      case 'rejected':
        this.answered(message.opId)
        this.history.forget(message.opId)
        this.rebase()
        if (message.reason !== 'stale') this.options.onRejected?.(message.reason, message.message)
        break
      case 'people':
      case 'presence':
        this.presence.receive(message)
        break
      case 'details':
        this.options.onDetails?.()
        break
      case 'pong':
        break
    }
  }

  private welcome(message: Extract<ServerMessage, { type: 'welcome' }>) {
    this.failures = 0
    if (this.seq !== null) this.options.onDetails?.()
    this.state = { ...this.state, status: 'live', role: message.role }
    if ('snapshot' in message) {
      this.confirmed = toDocument(message.snapshot.elements)
      this.seq = message.snapshot.seq
      this.rebase()
    } else {
      this.committed(message.ops)
    }
    // The server may have committed some of these before the connection dropped. It recognises their ids.
    for (const operation of this.pending) this.send({ type: 'submit', ...operation })
  }

  private committed(operations: Operation[]) {
    for (const { seq, opId, changes } of operations) {
      this.answered(opId)
      const expected = (this.seq ?? 0) + 1
      if (seq > expected) {
        // Never expected on one connection. Reconnecting fetches whatever is missing.
        this.connectionLost(false)
        return
      }
      // Anything older is the answer to an edit sent twice, and is already included.
      if (seq === expected) {
        this.confirmed = applyChanges(this.confirmed, changes)
        this.seq = seq
      }
    }
    this.rebase()
  }

  private rebase() {
    this.update({
      document: this.pending.reduce((document, { changes }) => applyChanges(document, changes), this.confirmed),
      pending: this.pending.length
    })
  }

  private send(message: ClientMessage) {
    this.socket?.send(JSON.stringify(message))
  }

  /** Any message proves the connection works, so this only pings after a quiet spell. */
  private scheduleHeartbeat() {
    clearTimeout(this.pingTimer)
    this.pingTimer = setTimeout(() => {
      this.send({ type: 'ping' })
      this.expectReply()
    }, PING_EVERY_MS)
  }

  private expectReply() {
    clearTimeout(this.pingTimer)
    this.pingTimer = setTimeout(() => this.connectionLost(false), PONG_WITHIN_MS)
  }

  private update(change: Partial<SyncState>) {
    const { canUndo, canRedo } = this.history
    const kept = this.pending.every(({ opId }) => this.stored.has(opId))
    this.state = { ...this.state, ...change, kept, canUndo, canRedo }
    this.listeners.forEach((listener) => listener())
  }
}
