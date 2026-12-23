import type { Role } from '../api/boards'

export type NodeShape =
  | 'service'
  | 'database'
  | 'queue'
  | 'cache'
  | 'client'
  | 'external'
  | 'group'
  | 'text'
  | 'rectangle'
  | 'ellipse'
  | 'diamond'
  | 'rounded'
  | 'triangle'
  | 'parallelogram'
  | 'hexagon'

export type NodeElement = {
  id: string
  kind: 'node'
  shape: NodeShape
  x: number
  y: number
  w: number
  h: number
  label: string
  color: string
  /** Fractional index. Higher strings draw in front. */
  z: string
}

export type ConnectorElement = {
  id: string
  kind: 'connector'
  from: string
  to: string
  label: string
  style: 'solid' | 'dashed'
  z: string
}

export type Element = NodeElement | ConnectorElement
export type ElementProps = Partial<Omit<NodeElement, 'id' | 'kind'> & Omit<ConnectorElement, 'id' | 'kind'>>

export type Change =
  | { type: 'create'; element: Element }
  | { type: 'update'; id: string; props: ElementProps }
  | { type: 'delete'; id: string }

/** A committed operation. `seq` is its place in the board's log, with no gaps. */
export type Operation = { seq: number; opId: string; actor: string; changes: Change[] }

/**
 * - invalid: breaks the protocol, so it is a bug in this client
 * - conflict: clashes with someone else's change
 * - stale: everything it touched is already deleted, so there is nothing to tell the user
 * - forbidden: the user can't edit any more
 */
export type RejectionReason = 'invalid' | 'conflict' | 'stale' | 'forbidden'

export type ClientMessage =
  | { type: 'hello'; ticket: string; lastSeq?: number }
  | { type: 'submit'; opId: string; changes: Change[] }
  | { type: 'ping' }

export type ServerMessage =
  | { type: 'welcome'; role: Role; snapshot: { seq: number; elements: Element[] } }
  | { type: 'welcome'; role: Role; ops: Operation[] }
  | ({ type: 'committed' } & Operation)
  | { type: 'rejected'; opId: string; reason: RejectionReason; message: string }
  | { type: 'pong' }

/** Close code meaning the board doesn't exist for this user, so reconnecting is pointless. */
export const CLOSE_NOT_FOUND = 4404
