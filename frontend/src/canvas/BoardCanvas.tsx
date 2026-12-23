import { useMemo, useState } from 'react'
import { Background, Controls, ReactFlow, type Node, type NodeChangeset } from '@xyflow/react'
import '@xyflow/react/dist/base.css'
import type { BoardDocument } from '@/src/sync/document'
import type { Change, NodeElement } from '@/src/sync/protocol'

type BoxNode = Node<{ label: string }>

type Props = {
  document: BoardDocument
  editable: boolean
  submit: (changes: Change[]) => void
}

/** Converts each element once. Unchanged elements keep the same node object, so React Flow skips them. */
const converted = new WeakMap<NodeElement, BoxNode>()

function toNode(element: NodeElement): BoxNode {
  let node = converted.get(element)
  if (!node) {
    node = {
      id: element.id,
      position: { x: element.x, y: element.y },
      width: element.w,
      height: element.h,
      measured: { width: element.w, height: element.h },
      data: { label: element.label },
      className:
        'flex items-center justify-center rounded-lg border bg-card text-sm text-heading [&.selected]:border-brand'
    }
    converted.set(element, node)
  }
  return node
}

function without<T>(map: ReadonlyMap<string, T>, key: string): ReadonlyMap<string, T> {
  const next = new Map(map)
  next.delete(key)
  return next
}

export function BoardCanvas({ document, editable, submit }: Props) {
  // Selection and half-finished drags belong to this viewer, so they stay out of the shared document.
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [dragging, setDragging] = useState<ReadonlyMap<string, { x: number; y: number }>>(new Map())

  const nodes = useMemo(() => {
    const elements = [...document.values()].filter((element) => element.kind === 'node')
    elements.sort((a, b) => (a.z === b.z ? (a.id < b.id ? -1 : 1) : a.z < b.z ? -1 : 1))
    return elements.map((element) => {
      const node = toNode(element)
      const position = dragging.get(element.id)
      if (!position && !selected.has(element.id)) return node
      return { ...node, position: position ?? node.position, selected: selected.has(element.id) }
    })
  }, [document, dragging, selected])

  // React Flow can call this more than once between renders, so state updates build on the previous state.
  const onNodesChange = (changes: NodeChangeset<BoxNode>) => {
    const edits: Change[] = []
    for (const change of changes) {
      if (change.type === 'select') {
        setSelected((previous) => {
          const next = new Set(previous)
          if (change.selected) next.add(change.id)
          else next.delete(change.id)
          return next
        })
      } else if (change.type === 'position' && change.position) {
        const { id, position } = change
        if (change.dragging) {
          setDragging((previous) => new Map(previous).set(id, position))
          continue
        }
        setDragging((previous) => without(previous, id))
        const element = document.get(id)
        // One operation when the drag ends, not one per mouse move.
        if (element?.kind === 'node' && (element.x !== position.x || element.y !== position.y)) {
          edits.push({ type: 'update', id, props: { x: position.x, y: position.y } })
        }
      } else if (change.type === 'remove') {
        setDragging((previous) => without(previous, change.id))
        edits.push({ type: 'delete', id: change.id })
      }
    }
    submit(edits)
  }

  return (
    <ReactFlow
      nodes={nodes}
      onNodesChange={onNodesChange}
      nodesDraggable={editable}
      nodesConnectable={false}
      deleteKeyCode={editable ? ['Backspace', 'Delete'] : null}
      proOptions={{ hideAttribution: false }}
    >
      <Background />
      <Controls showInteractive={false} />
    </ReactFlow>
  )
}
