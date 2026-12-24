import { useState } from 'react'
import { Popover } from '@base-ui/react/popover'
import { Toolbar } from '@base-ui/react/toolbar'
import { useViewport } from '@xyflow/react'
import { BringToFront, CopyPlus, Minus, SendToBack, Trash2 } from 'lucide-react'
import { cn } from '@/src/lib/utils'
import type { BoardDocument } from '@/src/sync/document'
import type { Change, Element, NodeElement } from '@/src/sync/protocol'
import { COLORS } from './colors'
import { ToolButton } from './DrawingToolbar'
import { connectorEnds } from './geometry'

/** Space between the bar and the selection, which leaves the resize handles free. */
const GAP = 16
/** Nearer the top than this, there is no room above. */
const ROOM_ABOVE = 64

type Props = {
  /** What is selected. Never empty. */
  elements: Element[]
  document: BoardDocument
  submit: (changes: Change[]) => void
  onFront: () => void
  onBack: () => void
  onDuplicate: () => void
  onDelete: () => void
}

/** Floats by the selection with what can be done to it. */
export function SelectionBar({ elements, document, submit, onFront, onBack, onDuplicate, onDelete }: Props) {
  const { x, y, zoom } = useViewport()
  const nodes = elements.filter((element) => element.kind === 'node')
  const connectors = elements.filter((element) => element.kind === 'connector')

  const { left, right, top, bottom } = boundsOf(elements, document)
  const above = top * zoom + y - GAP
  const below = bottom * zoom + y + GAP
  const isAbove = above >= ROOM_ABOVE

  const setStyle = (style: 'solid' | 'dashed') => {
    const others = connectors.filter((connector) => connector.style !== style)
    if (others.length > 0) submit(others.map(({ id }) => ({ type: 'update', id, props: { style } })))
  }

  return (
    <Toolbar.Root
      aria-label="Selection"
      className={cn(
        'absolute z-10 flex -translate-x-1/2 gap-1 rounded-xl border bg-card p-1 shadow-md',
        isAbove && '-translate-y-full'
      )}
      style={{
        // Stays on the screen when the selection is partly off it.
        left: `clamp(8.5rem, ${((left + right) / 2) * zoom + x}px, 100% - 8.5rem)`,
        top: isAbove ? `min(${above}px, 100% - 1rem)` : `clamp(1rem, ${below}px, 100% - 4rem)`
      }}
    >
      {nodes.length > 0 && <ColorPicker nodes={nodes} submit={submit} />}
      {connectors.length > 0 &&
        (['solid', 'dashed'] as const).map((style) => (
          <ToolButton
            key={style}
            label={style === 'solid' ? 'Solid line' : 'Dashed line'}
            active={connectors.every((connector) => connector.style === style)}
            onClick={() => setStyle(style)}
          >
            <Minus strokeDasharray={style === 'dashed' ? '3 4' : undefined} />
          </ToolButton>
        ))}
      {nodes.length > 0 && (
        <>
          <ToolButton label="Bring to front" shortcut="]" onClick={onFront}>
            <BringToFront />
          </ToolButton>
          <ToolButton label="Send to back" shortcut="[" onClick={onBack}>
            <SendToBack />
          </ToolButton>
          <ToolButton label="Duplicate" shortcut="Ctrl+D" onClick={onDuplicate}>
            <CopyPlus />
          </ToolButton>
        </>
      )}
      <ToolButton label="Delete" shortcut="Delete" onClick={onDelete}>
        <Trash2 />
      </ToolButton>
    </Toolbar.Root>
  )
}

function ColorPicker({ nodes, submit }: { nodes: NodeElement[]; submit: (changes: Change[]) => void }) {
  const [open, setOpen] = useState(false)
  const shared = nodes.every(({ color }) => color === nodes[0].color) ? nodes[0].color : null

  const pick = (color: string) => {
    setOpen(false)
    const others = nodes.filter((node) => node.color !== color)
    if (others.length > 0) submit(others.map(({ id }) => ({ type: 'update', id, props: { color } })))
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <ToolButton label="Color" render={<Popover.Trigger />}>
        <Swatch color={shared} />
      </ToolButton>
      <Popover.Portal>
        <Popover.Positioner side="top" sideOffset={10} className="z-20">
          <Popover.Popup
            aria-label="Color"
            className="grid grid-cols-3 gap-1 rounded-xl border bg-popover p-1.5 shadow-md outline-none"
          >
            {COLORS.map(({ color, name }) => (
              <button
                key={color}
                type="button"
                aria-label={name}
                aria-pressed={color === shared}
                title={name}
                className="grid size-8 place-items-center rounded-lg outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-secondary"
                onClick={() => pick(color)}
              >
                <Swatch color={color} />
              </button>
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

/** Null means the selected shapes don't share a colour. */
function Swatch({ color }: { color: string | null }) {
  return (
    <span
      data-color={color}
      className={cn(
        'shape-color size-5 rounded-full border-[1.5px] border-(--shape-line) bg-(--shape-fill)',
        color === null && 'border-dashed'
      )}
    />
  )
}

function boundsOf(elements: Element[], document: BoardDocument) {
  const boxes = elements.map((element) => {
    if (element.kind === 'node') {
      return { left: element.x, right: element.x + element.w, top: element.y, bottom: element.y + element.h }
    }
    // A connector's shapes are always on the board with it. The bar goes by its middle, where its label is.
    const { start, end } = connectorEnds(
      document.get(element.from) as NodeElement,
      document.get(element.to) as NodeElement
    )
    const x = (start.x + end.x) / 2
    const y = (start.y + end.y) / 2
    return { left: x, right: x, top: y, bottom: y }
  })
  return {
    left: Math.min(...boxes.map(({ left }) => left)),
    right: Math.max(...boxes.map(({ right }) => right)),
    top: Math.min(...boxes.map(({ top }) => top)),
    bottom: Math.max(...boxes.map(({ bottom }) => bottom))
  }
}
