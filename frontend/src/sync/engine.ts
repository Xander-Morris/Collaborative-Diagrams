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
  canUndo: boolean
  canRedo: boolean
}

type Options = {
  /** Gets a ticket and opens a socket, resolving once it can send. */
  connect: () => Promise<{ socket: Socket; ticket: string }>
  onRejected?: (reason: RejectionReason, message: string) => void
  /** The board's title, description, or sharing changed, or may have while this was disconnected. */
  onDetails?: () => void
  random?: () => number
}

export type SubmitOptions = {
  /** Makes this part of the last edit, so that both are undone together. */
  amend?: boolean
}

type Pending = { opId: string; changes: Change[] }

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
  private readonly history = new History()
  private state: SyncState = {
    document: this.confirmed,
    status: 'stopped',
    role: null,
    pending: 0,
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
    if (this.state.status === 'live') {
      for (const operation of operations) this.send({ type: 'submit', ...operation })
    }
  }

  /** Tells others what this person is doing. Skipped while offline, since it would be out of date by the time it arrived. */
  sendPresence(presence: PresenceUpdate) {
    if (this.state.status === 'live') this.send({ type: 'presence', ...presence })
  }

  private async open() {
    this.disconnect()
    const attempt = this.attempt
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
        this.pending = this.pending.filter((operation) => operation.opId !== message.opId)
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
      this.pending = this.pending.filter((operation) => operation.opId !== opId)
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
    this.state = { ...this.state, ...change, canUndo, canRedo }
    this.listeners.forEach((listener) => listener())
  }
}
