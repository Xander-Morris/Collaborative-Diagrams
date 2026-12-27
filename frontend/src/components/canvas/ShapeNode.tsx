import { memo } from 'react'
import { Handle, NodeResizer, Position, type Node, type NodeProps } from '@xyflow/react'
import { cn } from '@/src/lib/utils'
import type { NodeElement } from '@/src/sync/protocol'
import { useCanvas } from '../../canvas/CanvasContext'
import { MediaView } from './MediaView'
import { FormattedText } from './FormattedText'
import { RichEditor } from './RichEditor'
import { showsMedia } from '../../canvas/media'
import { shapePath } from '../../canvas/shapes'

export type ShapeNodeType = Node<{ element: NodeElement }, 'shape'>

export const ShapeNode = memo(function ShapeNode({
  id,
  data: { element },
  selected,
  isConnectable,
  width = element.w,
  height = element.h
}: NodeProps<ShapeNodeType>) {
  const { editing, resizable, finishEditing, setTyping, resize } = useCanvas()
  const isText = element.shape === 'text'
  const isMedia = showsMedia(element)
  const isSticky = element.shape === 'sticky'
  // Connectors are drawn behind every shape, so a filled group would hide those between the shapes in it.
  const isGroup = element.shape === 'group'
  // The editor and the label share these, so text doesn't jump when typing starts.
  const text = cn(
    'w-full px-3 py-2 text-sm leading-[calc(20/14)] wrap-break-word whitespace-pre-wrap',
    !isText && 'text-center'
  )

  return (
    <div
      data-color={element.color}
      className={cn(
        'shape-color flex size-full justify-center text-heading',
        isText || isGroup ? 'items-start' : 'items-center',
        element.shape === 'triangle' && 'items-end',
        isText && 'text-(--shape-text)',
        isText && selected && 'rounded-sm outline outline-brand'
      )}
    >
      {!isText && !isMedia && (
        <svg className="absolute inset-0 size-full overflow-visible" aria-hidden>
          <path
            d={shapePath(element.shape, width, height)}
            className={cn(
              'stroke-[1.5]',
              isGroup ? 'fill-none' : 'fill-(--shape-fill)',
              // Sticky notes look like paper, with a shadow instead of an outline.
              isSticky && 'drop-shadow-md',
              selected ? 'stroke-brand' : isSticky ? 'stroke-none' : 'stroke-(--shape-line)'
            )}
            strokeLinejoin="round"
          />
        </svg>
      )}
      {isMedia ? (
        <MediaView element={element} selected={selected} />
      ) : editing === id ? (
        <RichEditor
          label={element.label}
          format={element.format}
          className={text}
          onTools={setTyping}
          onFinish={(typed, textHeight) => finishEditing(element, typed, textHeight)}
        />
      ) : (
        <FormattedText label={element.label} format={element.format} className={cn('relative', text)} />
      )}
      <Handle type="source" position={Position.Top} isConnectable={isConnectable} className="shape-handle" />
      {selected && resizable && (
        <NodeResizer
          color="var(--brand)"
          minWidth={30}
          minHeight={30}
          keepAspectRatio={isMedia}
          maxWidth={20_000}
          maxHeight={20_000}
          onResizeEnd={(_event, frame) => resize(id, frame)}
        />
      )}
    </div>
  )
})
