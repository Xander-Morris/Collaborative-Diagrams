import { memo } from 'react'
import {
  EdgeLabelRenderer,
  useInternalNode,
  type ConnectionLineComponentProps,
  type Edge,
  type EdgeProps,
  type InternalNode
} from '@xyflow/react'
import { cn } from '@/src/lib/utils'
import type { ConnectorElement } from '@/src/sync/protocol'
import { useCanvas } from '../../canvas/CanvasContext'
import { arrowPaths, borderPoint, connectorEnds, type Box, type Point } from '../../canvas/geometry'
import { LabelEditor } from './LabelEditor'
import type { ShapeNodeType } from './ShapeNode'

export type ConnectorEdgeType = Edge<{ element: ConnectorElement }, 'connector'>

/** Reads the live node, not the document, so connectors follow a shape while it is dragged. */
function boxOf(node: InternalNode<ShapeNodeType>): Box {
  const { element } = node.data
  const { x, y } = node.internals.positionAbsolute
  return { x, y, w: node.measured.width ?? element.w, h: node.measured.height ?? element.h, shape: element.shape }
}

function Arrow({ start, end, dashed }: { start: Point; end: Point; dashed: boolean }) {
  const { line, head } = arrowPaths(start, end)
  return (
    <>
      <path
        d={line}
        // Lets the line be drawn in from one end, however long it is. Dashes need its real length.
        pathLength={dashed ? undefined : 1}
        className={dashed ? 'connector-line-dashed' : 'connector-line'}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeDasharray={dashed ? '6 5' : undefined}
      />
      <path d={head} className="connector-head" fill="currentColor" />
    </>
  )
}

export const ConnectorEdge = memo(function ConnectorEdge({
  id,
  source,
  target,
  data,
  selected
}: EdgeProps<ConnectorEdgeType>) {
  const { editing, finishEditing } = useCanvas()
  const from = useInternalNode<ShapeNodeType>(source)
  const to = useInternalNode<ShapeNodeType>(target)
  if (!from || !to || !data) return null

  const { element } = data
  const { start, end } = connectorEnds(boxOf(from), boxOf(to))
  const isEditing = editing === id

  return (
    <g className={selected ? 'text-brand' : 'text-muted-foreground'}>
      <Arrow start={start} end={end} dashed={element.style === 'dashed'} />
      {/* A wide invisible line, so thin connectors are easy to click. */}
      <path d={`M${start.x} ${start.y}L${end.x} ${end.y}`} stroke="transparent" strokeWidth={20} />
      {(isEditing || element.label) && (
        <EdgeLabelRenderer>
          <div
            className={cn(
              'absolute rounded-sm bg-background text-center text-xs text-heading',
              isEditing ? 'pointer-events-auto z-10 outline outline-brand' : 'pointer-events-none'
            )}
            style={{
              transform: `translate(-50%, -50%) translate(${(start.x + end.x) / 2}px, ${(start.y + end.y) / 2}px)`
            }}
          >
            {isEditing ? (
              <LabelEditor
                label={element.label}
                name="Connector label"
                className="block max-w-48 px-1.5 py-0.5"
                onFinish={(label, height) => finishEditing(element, { label }, height)}
              />
            ) : (
              <p className="max-w-48 px-1.5 py-0.5 wrap-break-word whitespace-pre-wrap">{element.label}</p>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </g>
  )
})

/** Drawn while dragging out a new connector. */
export function DraftConnector({ fromNode, toNode, toX, toY, connectionLineStyle }: DraftProps) {
  const from = boxOf(fromNode)
  const { start, end } =
    toNode && toNode.id !== fromNode.id
      ? connectorEnds(from, boxOf(toNode))
      : { start: borderPoint(from, { x: toX, y: toY }), end: { x: toX, y: toY } }
  return (
    <g className="text-brand">
      <Arrow start={start} end={end} dashed={connectionLineStyle?.strokeDasharray !== undefined} />
    </g>
  )
}

type DraftProps = ConnectionLineComponentProps<ShapeNodeType>
