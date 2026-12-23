import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type MouseEvent } from 'react'
import {
  Background,
  ConnectionMode,
  Controls,
  ReactFlow,
  type Connection,
  type EdgeChangeset,
  type NodeChangeset,
  type ReactFlowInstance
} from '@xyflow/react'
import './canvas.css'
import type { BoardDocument } from '@/src/sync/document'
import type { PresenceReporter, PresenceStore } from '@/src/sync/presence'
import type { Change, ConnectorElement, Element, NodeElement } from '@/src/sync/protocol'
import { CanvasContext } from './CanvasContext'
import { Cursors } from './Cursors'
import { ConnectorEdge, DraftConnector, type ConnectorEdgeType } from './Connector'
import { ShapeNode, type ShapeNodeType } from './ShapeNode'
import type { Point } from './geometry'
import { shapeInfo, type PlaceableShape } from './shapes'
import { frontZ } from './stacking'
import type { ToolDrag } from './toolDrag'
import { ToolGhost, type OnDrop } from './ToolGhost'
import { SELECT, type Tool } from './tools'

const nodeTypes = { shape: ShapeNode }
const edgeTypes = { connector: ConnectorEdge }

type Props = {
  document: BoardDocument
  editable: boolean
  tool: Tool
  setTool: (tool: Tool) => void
  /** A tool being dragged in from the toolbar. */
  drag: ToolDrag | null
  onDragEnd: () => void
  /** Must keep its identity between renders, or every shape redraws on every change. */
  submit: (changes: Change[]) => void
  /** What other people are doing. */
  presence: PresenceStore
  /** Tells them what this person is doing. */
  reporter: PresenceReporter
}

type Frame = Pick<NodeElement, 'x' | 'y' | 'w' | 'h'>

/** Converts each element once. Unchanged elements keep the same object, so React Flow skips them. */
function cached<E extends Element, T>(convert: (element: E) => T): (element: E) => T {
  const converted = new WeakMap<E, T>()
  return (element) => {
    let result = converted.get(element)
    if (!result) {
      result = convert(element)
      converted.set(element, result)
    }
    return result
  }
}

const toNode = cached((element: NodeElement): ShapeNodeType => {
  const { name } = shapeInfo(element.shape)
  return {
    id: element.id,
    type: 'shape',
    position: { x: element.x, y: element.y },
    width: element.w,
    height: element.h,
    measured: { width: element.w, height: element.h },
    data: { element },
    ariaLabel: element.label ? `${name}: ${element.label}` : name
  }
})

const toEdge = cached((element: ConnectorElement): ConnectorEdgeType => ({
  id: element.id,
  type: 'connector',
  source: element.from,
  target: element.to,
  data: { element },
  ariaLabel: element.label ? `Connector: ${element.label}` : 'Connector'
}))

function inOrder<E extends Element>(elements: E[]): E[] {
  return elements.sort((a, b) => (a.z === b.z ? (a.id < b.id ? -1 : 1) : a.z < b.z ? -1 : 1))
}

function without<T>(map: ReadonlyMap<string, T>, key: string): ReadonlyMap<string, T> {
  if (!map.has(key)) return map
  const next = new Map(map)
  next.delete(key)
  return next
}

export function BoardCanvas({ document, editable, tool, setTool, drag, onDragEnd, submit, presence, reporter }: Props) {
  const [flow, setFlow] = useState<ReactFlowInstance<ShapeNodeType, ConnectorEdgeType> | null>(null)
  // These belong to this viewer, so they stay out of the shared document.
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [editing, setEditing] = useState<string | null>(null)
  /** Half-finished drags and resizes. */
  const [drafts, setDrafts] = useState<ReadonlyMap<string, Partial<Frame>>>(new Map())

  /** Drags and resizes other people haven't finished. */
  const othersFrames = useSyncExternalStore(presence.subscribe, presence.getFrames)

  const selecting = tool.type === 'select'

  const nodes = useMemo(() => {
    const elements = inOrder([...document.values()].filter((element) => element.kind === 'node'))
    return elements.map((element) => {
      const node = toNode(element)
      const draft = drafts.get(element.id) ?? othersFrames.get(element.id)
      if (!draft && !selected.has(element.id)) return node
      const { x, y, w, h } = { ...element, ...draft }
      return {
        ...node,
        position: { x, y },
        width: w,
        height: h,
        measured: { width: w, height: h },
        selected: selected.has(element.id)
      }
    })
  }, [document, drafts, othersFrames, selected])

  useEffect(() => {
    reporter.drag(
      [...drafts].flatMap(([id, draft]) => {
        const element = document.get(id)
        if (element?.kind !== 'node') return []
        const { x, y, w, h } = { ...element, ...draft }
        return [{ id, x, y, w, h }]
      })
    )
  }, [reporter, document, drafts])

  const edges = useMemo(() => {
    const elements = inOrder([...document.values()].filter((element) => element.kind === 'connector'))
    return elements.map((element) => {
      const edge = toEdge(element)
      return selected.has(element.id) ? { ...edge, selected: true } : edge
    })
  }, [document, selected])

  const select = (id: string, on: boolean) =>
    setSelected((previous) => {
      const next = new Set(previous)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  // React Flow can call this more than once between renders, so state updates build on the previous state.
  const onNodesChange = (changes: NodeChangeset<ShapeNodeType>) => {
    const edits: Change[] = []
    const draft = (id: string, frame: Partial<Frame>) =>
      setDrafts((previous) => new Map(previous).set(id, { ...previous.get(id), ...frame }))

    for (const change of changes) {
      if (change.type === 'select') {
        select(change.id, change.selected)
      } else if (change.type === 'position' && change.position) {
        const { id, position } = change
        // Resizing from the top or left also moves the shape. Those changes leave `dragging` undefined.
        if (change.dragging !== false) {
          draft(id, position)
          continue
        }
        setDrafts((previous) => without(previous, id))
        const element = document.get(id)
        // One operation when the drag ends, not one per mouse move.
        if (element?.kind === 'node' && (element.x !== position.x || element.y !== position.y)) {
          edits.push({ type: 'update', id, props: { x: position.x, y: position.y } })
        }
      } else if (change.type === 'dimensions' && change.resizing !== undefined) {
        // Without `resizing`, this only reports a measurement.
        if (change.resizing && change.dimensions) {
          draft(change.id, { w: change.dimensions.width, h: change.dimensions.height })
        } else {
          setDrafts((previous) => without(previous, change.id))
        }
      }
    }
    if (edits.length > 0) submit(edits)
  }

  const onEdgesChange = (changes: EdgeChangeset<ConnectorEdgeType>) => {
    for (const change of changes) if (change.type === 'select') select(change.id, change.selected)
  }

  const onDelete = (deleted: { nodes: ShapeNodeType[]; edges: ConnectorEdgeType[] }) => {
    const ids = new Set(deleted.nodes.map((node) => node.id))
    // Deleting a shape already takes its connectors with it.
    const connectors = deleted.edges.filter((edge) => !ids.has(edge.source) && !ids.has(edge.target))
    submit([...ids, ...connectors.map((edge) => edge.id)].map((id) => ({ type: 'delete', id })))
  }

  /** Puts a new shape on the board, selected. Text boxes are ready to type in. */
  const create = (shape: PlaceableShape, { x, y }: Point) => {
    const { w, h } = shapeInfo(shape)
    const id = crypto.randomUUID()
    const element: NodeElement = {
      id,
      kind: 'node',
      shape,
      x,
      y,
      w,
      h,
      label: '',
      color: 'slate',
      z: frontZ(document)
    }
    submit([{ type: 'create', element }])
    setSelected(new Set([id]))
    if (shape === 'text') setEditing(id)
    setTool(SELECT)
  }

  const createAtClick = (shape: PlaceableShape, event: MouseEvent) => {
    if (!flow) return
    const { w, h } = shapeInfo(shape)
    const { x, y } = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
    // Shapes are centred on the click. Text starts there, like a cursor.
    create(shape, { x: shape === 'text' ? x : x - w / 2, y: y - h / 2 })
  }

  const onDoubleClick = (event: MouseEvent) => {
    // Shapes and connectors handle their own double-clicks. This is for empty canvas.
    const onPane = event.target instanceof window.Element && event.target.matches('.react-flow__pane')
    if (editable && onPane) createAtClick('text', event)
  }

  const drop: OnDrop = (dropped, target, point, startConnector) => {
    onDragEnd()
    if (!flow || !target?.closest('.react-flow')) return
    // Focus is still on the toolbar, where Enter would press its button instead of editing the new shape.
    if (window.document.activeElement instanceof HTMLElement) window.document.activeElement.blur()
    if (dropped.type === 'place') {
      const { w, h } = shapeInfo(dropped.shape)
      const { x, y } = flow.screenToFlowPosition(point)
      create(dropped.shape, { x: x - w / 2, y: y - h / 2 })
    } else {
      setTool(dropped)
      // Dropped on a shape, the connector starts there and the next shape clicked is its end.
      const nodeId = target.closest<HTMLElement>('.react-flow__node')?.dataset.id
      startConnector(nodeId ? { nodeId, type: 'source', id: null } : null)
    }
  }

  const canConnect = ({ source, target }: { source: string; target: string }) =>
    source !== target &&
    ![...document.values()].some(
      (element) => element.kind === 'connector' && element.from === source && element.to === target
    )

  // The tool stays on, so several connectors can be drawn in a row.
  const connect = ({ source, target }: Connection) => {
    if (tool.type !== 'connect' || !canConnect({ source, target })) return
    const element: ConnectorElement = {
      id: crypto.randomUUID(),
      kind: 'connector',
      from: source,
      to: target,
      label: '',
      style: tool.style,
      z: frontZ(document)
    }
    submit([{ type: 'create', element }])
  }

  const actions = useMemo(
    () => ({
      editing,
      resizable: editable && selecting,
      finishEditing: (element: Element, label: string, height: number) => {
        setEditing((current) => (current === element.id ? null : current))
        if (element.kind === 'node' && element.shape === 'text') {
          // An empty text box would be invisible.
          if (!label.trim()) submit([{ type: 'delete', id: element.id }])
          else if (label !== element.label) {
            submit([{ type: 'update', id: element.id, props: { label, h: Math.max(element.h, height) } }])
          }
        } else if (label !== element.label) {
          submit([{ type: 'update', id: element.id, props: { label } }])
        }
      },
      resize: (id: string, { x, y, width, height }: { x: number; y: number; width: number; height: number }) =>
        submit([{ type: 'update', id, props: { x, y, w: width, h: height } }])
    }),
    [editing, editable, selecting, submit]
  )

  const edit = useCallback(
    (id: string) => {
      if (editable && selecting) setEditing(id)
    },
    [editable, selecting]
  )

  // Enter edits the selected element, like a double-click.
  const onlySelected = selected.size === 1 ? [...selected][0] : null
  useEffect(() => {
    if (!onlySelected) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || event.defaultPrevented) return
      if (event.target instanceof window.Element && event.target.closest('input, textarea, button, a, [role=menu]')) {
        return
      }
      event.preventDefault() // Otherwise it types a new line into the editor it opens.
      edit(onlySelected)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onlySelected, edit])

  return (
    <CanvasContext value={actions}>
      <ReactFlow
        className={tool.type === 'place' ? 'placing' : undefined}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        nodes={nodes}
        edges={edges}
        onInit={setFlow}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onDelete={onDelete}
        onPaneClick={(event) => tool.type === 'place' && createAtClick(tool.shape, event)}
        onDoubleClick={onDoubleClick}
        onPointerMove={(event) =>
          flow && reporter.cursor(flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }))
        }
        onPointerLeave={() => reporter.cursor(null)}
        onNodeDoubleClick={(_event, node) => edit(node.id)}
        onEdgeDoubleClick={(_event, edge) => edit(edge.id)}
        nodesDraggable={editable && selecting}
        elementsSelectable={selecting}
        nodesConnectable={editable && tool.type === 'connect'}
        connectionMode={ConnectionMode.Loose}
        connectionLineComponent={DraftConnector}
        connectionLineStyle={
          tool.type === 'connect' && tool.style === 'dashed' ? { strokeDasharray: '6 5' } : undefined
        }
        isValidConnection={canConnect}
        onConnect={connect}
        zoomOnDoubleClick={false}
        deleteKeyCode={editable ? ['Backspace', 'Delete'] : null}
        proOptions={{ hideAttribution: false }}
      >
        <Background />
        <Controls showInteractive={false} />
        <Cursors presence={presence} />
        {editable && drag && <ToolGhost {...drag} onEnd={drop} />}
      </ReactFlow>
    </CanvasContext>
  )
}
