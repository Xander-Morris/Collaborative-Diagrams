import type { Change, ConnectorElement, NodeElement } from '@/src/sync/protocol'

export const node = (id: string, props: Partial<NodeElement> = {}): NodeElement => ({
  id,
  kind: 'node',
  shape: 'rectangle',
  x: 0,
  y: 0,
  w: 160,
  h: 80,
  label: id,
  color: 'slate',
  z: 'a0',
  ...props
})

export const connector = (
  id: string,
  from: string,
  to: string,
  props: Partial<ConnectorElement> = {}
): ConnectorElement => ({ id, kind: 'connector', from, to, label: '', style: 'solid', z: 'a1', ...props })

export const create = (element: NodeElement | ConnectorElement): Change => ({ type: 'create', element })
export const move = (id: string, x: number): Change => ({ type: 'update', id, props: { x } })
export const remove = (id: string): Change => ({ type: 'delete', id })
