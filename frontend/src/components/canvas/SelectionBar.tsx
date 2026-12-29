import { useState, type ReactNode } from 'react'
import { Popover } from '@base-ui/react/popover'
import { Toolbar } from '@base-ui/react/toolbar'
import { useViewport } from '@xyflow/react'
import { BringToFront, CopyPlus, Minus, SendToBack, Trash2 } from 'lucide-react'
import { cn } from '@/src/lib/utils'
import type { BoardDocument } from '@/src/sync/document'
import type { Change, Element, NodeElement } from '@/src/sync/protocol'
import { COLORS } from '../../canvas/colors'
import { ToolButton } from './DrawingToolbar'
import { showsMedia } from '../../canvas/media'
import { connectorEnds } from '../../canvas/geometry'

/** Space between the bar and the selection, which leaves the resize handles free. */
const GAP = 16
/** Nearer the top than this, there is no room above, and each more row needs more. */
const ROOM_ABOVE = 64
const ROW = 52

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

type BesideProps = Pick<Props, 'elements' | 'document'> & {
  /** How many bars there are, one above the other. */
  rows: number
  /** Whether one of them is the bar for text, which needs more room. */
  wide: boolean
  children: ReactNode
}

/** Floats by some elements, above them when there is room. */
export function Beside({ elements, document, rows, wide, children }: BesideProps) {
  const { x, y, zoom } = useViewport()
  const { left, right, top, bottom } = boundsOf(elements, document)
  const above = top * zoom + y - GAP
  const below = bottom * zoom + y + GAP
  const half = wide ? 'min(20.5rem, 50%)' : '8.5rem'
  const extra = (rows - 1) * ROW
  const isAbove = above >= ROOM_ABOVE + extra

  return (
    <div
      className={cn(
        'pointer-events-none absolute z-10 flex w-max max-w-full -translate-x-1/2 flex-col items-center gap-1.5 *:pointer-events-auto',
        isAbove && '-translate-y-full'
      )}
      style={{
        // Stays on the screen when the elements are partly off it.
        left: `clamp(${half}, ${((left + right) / 2) * zoom + x}px, 100% - ${half})`,
        top: isAbove ? `min(${above}px, 100% - 1rem)` : `clamp(1rem, ${below}px, 100% - 4rem - ${extra}px)`
      }}
    >
      {children}
    </div>
  )
}

/** What can be done to the selection. */
export function SelectionBar({ elements, submit, onFront, onBack, onDuplicate, onDelete }: Omit<Props, 'document'>) {
  const nodes = elements.filter((element) => element.kind === 'node')
  const colorable = nodes.filter((node) => !showsMedia(node))
  const connectors = elements.filter((element) => element.kind === 'connector')

  const setStyle = (style: 'solid' | 'dashed') => {
    const others = connectors.filter((connector) => connector.style !== style)
    if (others.length > 0) submit(others.map(({ id }) => ({ type: 'update', id, props: { style } })))
  }

  return (
    <Toolbar.Root aria-label="Selection" className="flex gap-1 rounded-xl border bg-card p-1 shadow-md">
      {colorable.length > 0 && <ColorPicker nodes={colorable} submit={submit} />}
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
            className="grid grid-cols-3 gap-1 rounded-xl border bg-popover p-1.5 shadow-md outline-none popup"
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
