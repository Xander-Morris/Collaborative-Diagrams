import { applyChanges, type BoardDocument } from '@/src/sync/document'
import type { Socket } from '@/src/sync/engine'
import type { ClientMessage, Operation, ServerMessage } from '@/src/sync/protocol'

/** An in-memory server. Messages move only when a test says so, which makes any interleaving reproducible. */
export class FakeServer {
  document: BoardDocument = new Map()
  log: Operation[] = []
  links: Link[] = []
  /** Sent before a connection dropped, but not yet processed. The client can be back before these are. */
  late: { link: Link; message: ClientMessage }[] = []

  connect = async (): Promise<{ socket: Socket; ticket: string }> => {
    const link = new Link(this)
    this.links.push(link)
    return { socket: link, ticket: 'ticket' }
  }

  /** Delivers everything in flight, and everything that causes. */
  flush() {
    while (this.links.some((link) => link.deliverUp() || link.deliverDown()) || this.deliverLate());
  }

  deliverLate(): boolean {
    const next = this.late.shift()
    if (next) this.handle(next.link, next.message)
    return next !== undefined
  }

  handle(link: Link, message: ClientMessage) {
    if (message.type === 'ping') {
      link.reply({ type: 'pong' })
    } else if (message.type === 'hello') {
      link.joined = true
      const { lastSeq } = message
      link.reply(
        lastSeq === undefined
          ? {
              type: 'welcome',
              role: 'editor',
              snapshot: { seq: this.log.length, elements: [...this.document.values()] }
            }
          : { type: 'welcome', role: 'editor', ops: this.log.slice(lastSeq) }
      )
    } else if (message.type === 'submit') {
      const { opId, changes } = message
      const original = this.log.find((operation) => operation.opId === opId)
      if (original) {
        link.reply({ type: 'committed', ...original })
        return
      }
      const next = applyChanges(this.document, changes)
      if (JSON.stringify([...next]) === JSON.stringify([...this.document])) {
        link.reply({ type: 'rejected', opId, reason: 'conflict', message: 'No effect' })
        return
      }
      this.document = next
      const operation = { seq: this.log.length + 1, opId, actor: 'someone', changes }
      this.log.push(operation)
      for (const other of this.links) if (other.joined) other.reply({ type: 'committed', ...operation })
    }
  }
}

export class Link implements Socket {
  onmessage: Socket['onmessage'] = null
  onclose: Socket['onclose'] = null
  joined = false
  open = true
  up: ClientMessage[] = []
  private down: ServerMessage[] = []
  private readonly server: FakeServer

  constructor(server: FakeServer) {
    this.server = server
  }

  send(data: string) {
    if (this.open) this.up.push(JSON.parse(data))
  }

  reply(message: ServerMessage) {
    this.down.push(message)
  }

  /** Breaks the ordering promise a real connection makes. */
  loseNext() {
    this.down.shift()
  }

  deliverUp(): boolean {
    const message = this.up.shift()
    if (message) this.server.handle(this, message)
    return message !== undefined
  }

  deliverDown(): boolean {
    const message = this.down.shift()
    if (message) this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(message) }))
    return message !== undefined
  }

  close() {
    this.detach()
  }

  /** Loses replies in flight. Messages already sent are lost too, unless `late`. */
  drop({ code = 1006, late = false } = {}) {
    if (late) this.server.late.push(...this.up.map((message) => ({ link: this, message })))
    this.detach()
    this.onclose?.(new CloseEvent('close', { code }))
  }

  private detach() {
    this.open = false
    this.up = []
    this.down = []
    this.server.links = this.server.links.filter((link) => link !== this)
  }
}
