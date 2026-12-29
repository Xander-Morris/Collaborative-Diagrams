import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type MouseEvent
} from 'react'
import { flushSync } from 'react-dom'
import {
  Background,
  ConnectionMode,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type EdgeChangeset,
  type NodeChangeset
} from '@xyflow/react'
import './canvas.css'
import type { BoardDocument } from '@/src/sync/document'
import type { Cursor, PresenceReporter, PresenceStore } from '@/src/sync/presence'
import type { SubmitOptions } from '@/src/sync/engine'
import type { Change, ConnectorElement, Element, NodeElement } from '@/src/sync/protocol'
import { useArrivals } from '../../canvas/arrivals'
import { CanvasContext } from '../../canvas/CanvasContext'
import { centerOfAll, copiesOf, textBoxFor, useClipboard, withConnectors } from '../../canvas/clipboard'
import { MediaNote } from './MediaNote'
import { imageSource, showsMedia, useMediaPaste, type PlacedFile, type YouTubeVideo } from '../../canvas/media'
import { Bursts } from './Bursts'
import { Cursors } from './Cursors'
import { ConnectorEdge, DraftConnector, type ConnectorEdgeType } from './Connector'
import { ShapeNode, type ShapeNodeType } from './ShapeNode'
import type { Point } from '../../canvas/geometry'
import { decode, encode, formatOf, partsOf, restyled, withHeading, type Line } from '../../canvas/richText'
import { Beside, SelectionBar } from './SelectionBar'
import { shapeInfo, type PlaceableShape } from '../../canvas/shapes'
import { isElsewhere, useShortcuts } from '../../canvas/shortcuts'
import { TextBar } from './TextBar'
import type { TextTools } from '../../canvas/textTools'
import { backZ, frontZ, inOrder, nextZ, previousZ } from '../../canvas/stacking'
import type { ToolDrag } from '../../canvas/toolDrag'
import { ToolGhost, type OnDrop } from './ToolGhost'
import { SELECT, type Tool } from '../../canvas/tools'
import { play } from '@/src/lib/sound'

const nodeTypes = { shape: ShapeNode }
const edgeTypes = { connector: ConnectorEdge }

type Props = {
  boardId: string
  document: BoardDocument
  /** Whether changes to `document` are happening now, rather than being what was there already. */
  live: boolean
  /** An element to select and bring into view once the board is there. */
  at?: string
  editable: boolean
  tool: Tool
  setTool: (tool: Tool) => void
  /** A tool being dragged in from the toolbar. */
  drag: ToolDrag | null
  onDragEnd: () => void
  /** Must keep its identity between renders, or every shape redraws on every change. */
  submit: (changes: Change[], options?: SubmitOptions) => void
  /** What other people are doing. */
  presence: PresenceStore
  /** Whose AI to keep in view. */
  following: string | null
  /** This person moved the view themselves. */
  onStopFollowing: () => void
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

const toArrivedNode = cached((element: NodeElement): ShapeNodeType => ({ ...toNode(element), className: 'arrived' }))
const toArrivedEdge = cached((element: ConnectorElement): ConnectorEdgeType => ({
  ...toEdge(element),
  className: 'arrived'
}))

function without<T>(map: ReadonlyMap<string, T>, key: string): ReadonlyMap<string, T> {
  if (!map.has(key)) return map
  const next = new Map(map)
  next.delete(key)
  return next
}

/** The files that some elements show. */
const mediaIn = (elements: Iterable<Element>) =>
  new Set([...elements].flatMap((element) => (element.kind === 'node' && element.media) || []))

export function BoardCanvas(props: Props) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  )
}

function Canvas({
  boardId,
  document,
  live,
  at,
  editable,
  tool,
  setTool,
  drag,
  onDragEnd,
  submit,
  presence,
  following,
  onStopFollowing,
  reporter
}: Props) {
  const flow = useReactFlow()
  const canvas = useRef<HTMLDivElement>(null)
  // These belong to this viewer, so they stay out of the shared document.
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(at ? [at] : []))
  const [editing, setEditing] = useState<string | null>(null)
  /** The tools for the text being typed. */
  const [typing, setTyping] = useState<TextTools | null>(null)
  /** Just placed and still being typed in. Undo treats placing it and typing in it as one step. */
  const fresh = useRef<string | null>(null)
  /** Where the pointer is on the board, if it is over it. */
  const pointer = useRef<Point | null>(null)
  /** Half-finished drags and resizes. */
  const [drafts, setDrafts] = useState<ReadonlyMap<string, Partial<Frame>>>(new Map())

  /** Drags and resizes other people haven't finished. */
  const othersFrames = useSyncExternalStore(presence.subscribe, presence.getFrames)

  const { arrived, bursts } = useArrivals(document, live)

  const selecting = tool.type === 'select'

  const nodes = useMemo(() => {
    const elements = inOrder([...document.values()].filter((element) => element.kind === 'node'))
    return elements.map((element) => {
      const node = arrived.has(element.id) ? toArrivedNode(element) : toNode(element)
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
  }, [document, drafts, othersFrames, selected, arrived])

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
      const edge = arrived.has(element.id) ? toArrivedEdge(element) : toEdge(element)
      return selected.has(element.id) ? { ...edge, selected: true } : edge
    })
  }, [document, selected, arrived])

  const select = (id: string, on: boolean) =>
    setSelected((previous) => {
      const next = new Set(previous)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  /** Set once the board is there, so that later edits don't move the view back. */
  const shown = useRef(false)
  useEffect(() => {
    if (!at || shown.current || document.size === 0) return
    shown.current = true
    const element = document.get(at)
    // Someone may have deleted it since.
    if (!element) return
    const ids = element.kind === 'node' ? [at] : [element.from, element.to]
    void flow.fitView({ nodes: ids.map((id) => ({ id })), maxZoom: 1, padding: 0.5 })
  }, [at, document, flow])

  useEffect(() => {
    if (!following) return
    let last: Cursor | undefined
    const follow = () => {
      const cursor = presence.getCursors().find(({ person }) => person.ai && person.userId === following)
      if (!cursor || (cursor.x === last?.x && cursor.y === last.y)) return
      last = cursor
      void flow.setCenter(cursor.x, cursor.y, { zoom: flow.getZoom(), duration: 300 })
    }
    follow()
    return presence.subscribe(follow)
  }, [following, presence, flow])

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
    if (edits.length > 0) {
      play('drop')
      submit(edits)
    }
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

  /** Puts a new shape on the board, selected. Text boxes and sticky notes are ready to type in. */
  const create = (shape: PlaceableShape, { x, y }: Point) => {
    const { w, h, color = 'slate' } = shapeInfo(shape)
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
      color,
      z: frontZ(document)
    }
    submit([{ type: 'create', element }])
    setSelected(new Set([id]))
    if (shape === 'text' || shape === 'sticky') {
      fresh.current = id
      setEditing(id)
    }
    setTool(SELECT)
  }

  const edited = editing && document.get(editing)
  const chosen = useMemo(() => [...selected].flatMap((id) => document.get(id) ?? []), [document, selected])

  const add = (elements: Element[]) => {
    submit(elements.map((element) => ({ type: 'create', element })))
    setSelected(new Set(elements.map(({ id }) => id)))
    setTool(SELECT)
  }

  const duplicate = () => {
    const copies = copiesOf(withConnectors(document, selected), { x: 24, y: 24 }, document)
    if (copies.length > 0) add(copies)
  }

  const removeChosen = () => submit(chosen.map(({ id }) => ({ type: 'delete', id })))

  /** Restacks the selected shapes, keeping their order among themselves. */
  const restack = (nodes: NodeElement[], first: string, next: (z: string) => string) => {
    let z = first
    submit(
      nodes.map(({ id }) => {
        const change: Change = { type: 'update', id, props: { z } }
        z = next(z)
        return change
      })
    )
  }
  const chosenNodes = () => inOrder(chosen.filter((element) => element.kind === 'node'))
  const toFront = () => restack(chosenNodes(), frontZ(document), nextZ)
  const toBack = () => restack(chosenNodes().reverse(), backZ(document), previousZ)

  const texts = chosen.filter((element) => element.kind === 'node' && element.label.trim() !== '') as NodeElement[]

  /** Changes how all the text in the selection looks. */
  const reformat = (change: (lines: Line[]) => Line[]) => {
    const changes = texts.flatMap(({ id, label, format = '' }): Change[] => {
      const next = encode(change(decode(label, format))).format
      return next === format ? [] : [{ type: 'update', id, props: { format: next } }]
    })
    if (changes.length === 0) return
    // Drawn at once, to see whether the text still fits its box.
    flushSync(() => submit(changes))
    const grown = texts.flatMap(({ id, shape, h }): Change[] => {
      const text = canvas.current!.querySelector(`.react-flow__node[data-id="${id}"] [data-text]`)!
      return shape === 'text' && text.scrollHeight > h ? [{ type: 'update', id, props: { h: text.scrollHeight } }] : []
    })
    if (grown.length > 0) submit(grown, { amend: true })
  }

  const wholeText = (): TextTools => ({
    format: formatOf(texts.flatMap(({ label, format }) => partsOf(decode(label, format)))),
    restyle: (change) => reformat((lines) => restyled(lines, change)),
    setHeading: (heading) => reformat((lines) => withHeading(lines, heading))
  })

  useShortcuts(editable, {
    'mod+a': () => {
      setSelected(new Set(document.keys()))
      setTool(SELECT)
    },
    'mod+d': duplicate,
    ']': toFront,
    '[': toBack
  })

  /** Pasting puts things under the pointer, or in the middle of the screen when it is elsewhere. */
  const pastePoint = (): Point => {
    if (pointer.current) return pointer.current
    const { x, y, width, height } = canvas.current!.getBoundingClientRect()
    return flow.screenToFlowPosition({ x: x + width / 2, y: y + height / 2 })
  }

  const pasteText = (text: string, { x, y }: Point) => {
    const box = textBoxFor(text)
    const place = { id: crypto.randomUUID(), x: x - box.w / 2, y: y - box.h / 2, z: frontZ(document) }
    add([{ kind: 'node', shape: 'text', color: 'slate', ...box, ...place }])
  }

  const latest = useRef(document)
  useEffect(() => {
    latest.current = document
  }, [document])

  const placeMedia = (shown: PlacedFile | YouTubeVideo, { x, y }: Point) => {
    // Others may have changed the board while a file uploaded.
    const place = { id: crypto.randomUUID(), x: x - shown.w / 2, y: y - shown.h / 2, z: frontZ(latest.current) }
    add([{ kind: 'node', label: '', color: 'slate', ...shown, ...place }])
  }
  const media = useMediaPaste(boardId, placeMedia)

  useClipboard(editable, {
    copy: () => withConnectors(document, selected),
    cut: removeChosen,
    paste: (elements) => {
      const from = centerOfAll(elements)
      const to = pastePoint()
      const addCopies = () => add(copiesOf(elements, { x: to.x - from.x, y: to.y - from.y }, latest.current))
      const here = mediaIn(document.values())
      const files = [...mediaIn(elements)].filter((id) => !here.has(id))
      if (files.length > 0) media.share(files, addCopies)
      else addCopies()
    },
    pasteText: (text) => pasteText(text, pastePoint()),
    pasteFiles: (files, source) => media.addFiles(files, pastePoint(), source),
    pasteYouTube: (video) => placeMedia(video, pastePoint()),
    pasteLink: (url) => {
      const point = pastePoint()
      media.addLink(url, point, () => pasteText(url, point))
    }
  })

  const canDrop = (event: DragEvent) => editable && event.dataTransfer.types.includes('Files')
  const dropFiles = (event: DragEvent) => {
    if (!canDrop(event)) return
    event.preventDefault() // Otherwise the browser leaves the board to open the file.
    const point = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
    media.addFiles([...event.dataTransfer.files], point, imageSource(event.dataTransfer.getData('text/html')))
  }

  const createAtClick = (shape: PlaceableShape, event: MouseEvent) => {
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
    if (!target?.closest('.react-flow')) return
    // Focus is still on the toolbar, where Enter would press its button instead of editing the new shape.
    ;(window.document.activeElement as HTMLElement | null)?.blur()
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
  const connect = ({ source, target }: Connection, style: ConnectorElement['style']) => {
    const element: ConnectorElement = {
      id: crypto.randomUUID(),
      kind: 'connector',
      from: source,
      to: target,
      label: '',
      style,
      z: frontZ(document)
    }
    submit([{ type: 'create', element }])
  }

  const actions = useMemo(
    () => ({
      boardId,
      editing,
      resizable: editable && selecting,
      setTyping,
      finishEditing: (element: Element, { label, format }: { label: string; format?: string }, height: number) => {
        setEditing(null)
        const amend = fresh.current === element.id
        fresh.current = null
        const old = (element.kind === 'node' && element.format) || ''
        const changed = label !== element.label || (format ?? '') !== old
        // The format says which letters it is about, so the two are saved together.
        const props = format || old ? { label, format } : { label }
        if (element.kind === 'node' && element.shape === 'text') {
          // An empty text box would be invisible.
          if (!label.trim()) submit([{ type: 'delete', id: element.id }], { amend })
          else if (changed) {
            submit([{ type: 'update', id: element.id, props: { ...props, h: Math.max(element.h, height) } }], { amend })
          }
        } else if (changed) {
          submit([{ type: 'update', id: element.id, props }], { amend })
        }
      },
      resize: (id: string, { x, y, width, height }: { x: number; y: number; width: number; height: number }) =>
        submit([{ type: 'update', id, props: { x, y, w: width, h: height } }])
    }),
    [boardId, editing, editable, selecting, submit]
  )

  const edit = useCallback(
    (id: string) => {
      const element = latest.current.get(id)
      const isMedia = element?.kind === 'node' && showsMedia(element)
      if (editable && selecting && !isMedia) setEditing(id)
    },
    [editable, selecting]
  )

  // Enter edits the selected element, like a double-click.
  const onlySelected = selected.size === 1 ? [...selected][0] : null
  useEffect(() => {
    if (!onlySelected) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter') return
      if (isElsewhere(event)) return
      if (event.target instanceof window.Element && event.target.closest('button, a')) return
      event.preventDefault() // Otherwise it types a new line into the editor it opens.
      edit(onlySelected)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onlySelected, edit])

  return (
    <CanvasContext value={actions}>
      <ReactFlow
        ref={canvas}
        className={tool.type === 'place' ? 'placing' : undefined}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onDelete={onDelete}
        minZoom={0.1} // Large diagrams fit on the screen.
        // Without an event, the view moved because of `setCenter` or a button.
        onMoveStart={(event) => event && onStopFollowing()}
        onPaneClick={(event) => tool.type === 'place' && createAtClick(tool.shape, event)}
        onDoubleClick={onDoubleClick}
        onDragOver={(event) => canDrop(event) && event.preventDefault()}
        onDrop={dropFiles}
        onPointerMove={(event) => {
          pointer.current = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
          reporter.cursor(pointer.current)
        }}
        onPointerLeave={() => {
          pointer.current = null
          reporter.cursor(null)
        }}
        onNodeDoubleClick={(_event, node) => edit(node.id)}
        onEdgeDoubleClick={(_event, edge) => edit(edge.id)}
        nodesDraggable={editable && selecting}
        elementsSelectable={selecting}
        // Otherwise selected shapes jump in front, which hides what stacking them does.
        elevateNodesOnSelect={false}
        nodesConnectable={editable && tool.type === 'connect'}
        connectionMode={ConnectionMode.Loose}
        connectionLineComponent={DraftConnector}
        connectionLineStyle={
          tool.type === 'connect' && tool.style === 'dashed' ? { strokeDasharray: '6 5' } : undefined
        }
        isValidConnection={canConnect}
        onConnect={tool.type === 'connect' ? (connection) => connect(connection, tool.style) : undefined}
        zoomOnDoubleClick={false}
        deleteKeyCode={editable ? ['Backspace', 'Delete'] : null}
        proOptions={{ hideAttribution: false }}
      >
        <Background />
        <Controls showInteractive={false} />
        <Bursts bursts={bursts} />
        <Cursors presence={presence} />
        {editable && selecting && !editing && drafts.size === 0 && chosen.length > 0 && (
          <Beside elements={chosen} document={document} rows={texts.length > 0 ? 2 : 1} wide={texts.length > 0}>
            {texts.length > 0 && <TextBar {...wholeText()} />}
            <SelectionBar
              elements={chosen}
              submit={submit}
              onFront={toFront}
              onBack={toBack}
              onDuplicate={duplicate}
              onDelete={removeChosen}
            />
          </Beside>
        )}
        {typing && edited && (
          <Beside elements={[edited]} document={document} rows={1} wide>
            <TextBar {...typing} />
          </Beside>
        )}
        <MediaNote {...media} />
        {editable && drag && <ToolGhost {...drag} onEnd={drop} />}
      </ReactFlow>
    </CanvasContext>
  )
}
