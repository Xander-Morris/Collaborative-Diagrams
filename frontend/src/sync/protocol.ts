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
  | 'sticky'
  | 'image'
  | 'video'

export type NodeElement = {
  id: string
  kind: 'node'
  shape: NodeShape
  x: number
  y: number
  w: number
  h: number
  label: string
  /** How the label looks, as `richText.ts` describes. Missing or empty when it is all plain. */
  format?: string
  color: string
  /** The uploaded file that an image or video shows. */
  media?: string
  /** The id of a YouTube video, for a video that isn't an uploaded file. */
  youtube?: string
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

/** Where a shape is while someone drags or resizes it. */
export type Frame = { id: string; x: number; y: number; w: number; h: number }

/** What someone is doing at this moment. Each one replaces the last, and none are saved. */
export type PresenceUpdate = { cursor: { x: number; y: number } | null; drag: Frame[] }

/** Someone else with the board open. Two tabs count as two connections, and so does an AI acting for its owner. */
export type Person = { connectionId: string; userId: string; displayName: string; color: string; ai: boolean }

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
  | ({ type: 'presence' } & PresenceUpdate)
  | { type: 'ping' }

export type ServerMessage =
  | { type: 'welcome'; role: Role; snapshot: { seq: number; elements: Element[] } }
  | { type: 'welcome'; role: Role; ops: Operation[] }
  | ({ type: 'committed' } & Operation)
  | { type: 'rejected'; opId: string; reason: RejectionReason; message: string }
  | { type: 'people'; people: Person[] }
  | ({ type: 'presence'; from: string } & PresenceUpdate)
  /** The board's title, description, or sharing changed. The API has what they are now. */
  | { type: 'details' }
  | { type: 'pong' }

/** Close code meaning the board doesn't exist for this user, so reconnecting is pointless. */
export const CLOSE_NOT_FOUND = 4404
