import { useState, type ComponentProps, type ReactNode } from 'react'
import { Menu } from '@base-ui/react/menu'
import { Toolbar } from '@base-ui/react/toolbar'
import { MousePointer2, MoveUpRight, Shapes, Type } from 'lucide-react'
import { cn } from '@/src/lib/utils'
import { MENU_SHAPES, shapeInfo, shapePath, type PlaceableShape } from './shapes'
import type { ToolbarPosition } from './toolbarPosition'
import { dragStarter, type ToolDrag } from './toolDrag'
import { SELECT, type DraggableTool, type Tool } from './tools'

const PLACEMENT: Record<ToolbarPosition, string> = {
  left: 'left-3 top-1/2 -translate-y-1/2 flex-col',
  right: 'right-3 top-1/2 -translate-y-1/2 flex-col',
  top: 'top-3 left-1/2 -translate-x-1/2',
  bottom: 'bottom-3 left-1/2 -translate-x-1/2'
}

/** Menus open towards the canvas. */
const MENU_SIDE = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const

const CONNECTORS = [
  { style: 'solid', name: 'Arrow' },
  { style: 'dashed', name: 'Dashed arrow' }
] as const

type Props = {
  tool: Tool
  setTool: (tool: Tool) => void
  /** Called when a tool is dragged out of the toolbar. */
  onDragStart: (drag: ToolDrag) => void
  position: ToolbarPosition
}

export function DrawingToolbar({ tool, setTool, onDragStart, position }: Props) {
  const vertical = position === 'left' || position === 'right'
  const placing = tool.type === 'place' ? tool.shape : null
  const side = MENU_SIDE[position]
  const [openMenu, setOpenMenu] = useState<'shapes' | 'connectors' | null>(null)

  const menu = (name: 'shapes' | 'connectors') => ({
    open: openMenu === name,
    // When one menu replaces the other, the old one closing must not close the new one.
    onOpenChange: (open: boolean) => setOpenMenu((current) => (open ? name : current === name ? null : current))
  })

  /** Click to pick the tool, or drag it straight onto the canvas. */
  const picks = (picked: DraggableTool) => ({
    onClick: () => setTool(picked),
    onPointerDown: dragStarter((start) => {
      setOpenMenu(null)
      onDragStart({ tool: picked, start })
    })
  })

  return (
    <Toolbar.Root
      aria-label="Drawing tools"
      orientation={vertical ? 'vertical' : 'horizontal'}
      className={cn('absolute z-10 flex gap-1 rounded-xl border bg-card p-1 shadow-md', PLACEMENT[position])}
    >
      <ToolButton label="Select" shortcut="V" active={tool.type === 'select'} onClick={() => setTool(SELECT)}>
        <MousePointer2 />
      </ToolButton>
      <ToolButton
        label="Text box"
        shortcut="T"
        active={placing === 'text'}
        {...picks({ type: 'place', shape: 'text' })}
      >
        <Type />
      </ToolButton>

      <Menu.Root {...menu('shapes')}>
        <ToolButton label="Shapes" active={placing !== null && placing !== 'text'} render={<Menu.Trigger />}>
          <Shapes />
        </ToolButton>
        <ToolMenu side={side}>
          {MENU_SHAPES.map((shape) => (
            <ToolMenuItem
              key={shape}
              label={shapeInfo(shape).name}
              shortcut={shape === 'rectangle' ? 'R' : undefined}
              {...picks({ type: 'place', shape })}
            >
              <ShapeIcon shape={shape} />
            </ToolMenuItem>
          ))}
        </ToolMenu>
      </Menu.Root>

      <Menu.Root {...menu('connectors')}>
        <ToolButton label="Connectors" active={tool.type === 'connect'} render={<Menu.Trigger />}>
          <MoveUpRight />
        </ToolButton>
        <ToolMenu side={side}>
          {CONNECTORS.map(({ style, name }) => (
            <ToolMenuItem
              key={style}
              label={name}
              shortcut={style === 'solid' ? 'C' : undefined}
              {...picks({ type: 'connect', style })}
            >
              <MoveUpRight strokeDasharray={style === 'dashed' ? '3 4' : undefined} />
            </ToolMenuItem>
          ))}
        </ToolMenu>
      </Menu.Root>
    </Toolbar.Root>
  )
}

type ToolButtonProps = Pick<
  ComponentProps<typeof Toolbar.Button>,
  'onClick' | 'onPointerDown' | 'render' | 'children'
> & {
  label: string
  shortcut?: string
  active: boolean
}

function ToolButton({ label, shortcut, active, ...props }: ToolButtonProps) {
  return (
    <Toolbar.Button
      aria-label={label}
      aria-pressed={active}
      aria-keyshortcuts={shortcut}
      title={shortcut ? `${label} (${shortcut})` : label}
      className={cn(
        'grid size-9 touch-none place-items-center rounded-lg text-muted-foreground outline-none hover:bg-muted hover:text-heading focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:bg-muted data-popup-open:text-heading [&_svg]:size-4.5',
        active && 'bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground'
      )}
      {...props}
    />
  )
}

function ToolMenu({ side, children }: { side: 'top' | 'right' | 'bottom' | 'left'; children: ReactNode }) {
  return (
    <Menu.Portal>
      <Menu.Positioner side={side} sideOffset={10} className="z-20">
        <Menu.Popup className="min-w-48 rounded-xl border bg-popover p-1 text-sm shadow-md outline-none">
          {children}
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  )
}

type ToolMenuItemProps = Pick<ComponentProps<typeof Menu.Item>, 'onClick' | 'onPointerDown' | 'children'> & {
  label: string
  shortcut?: string
}

function ToolMenuItem({ label, shortcut, children, ...props }: ToolMenuItemProps) {
  return (
    <Menu.Item
      label={label}
      {...props}
      className="flex cursor-default touch-none items-center gap-3 rounded-lg px-2.5 py-1.5 text-heading outline-none data-highlighted:bg-muted [&_svg]:size-4.5 [&_svg]:text-muted-foreground"
    >
      {children}
      {label}
      {shortcut && (
        <kbd className="ml-auto font-sans text-xs text-muted-foreground" aria-hidden>
          {shortcut}
        </kbd>
      )}
    </Menu.Item>
  )
}

function ShapeIcon({ shape }: { shape: PlaceableShape }) {
  const { w, h } = shapeInfo(shape)
  return (
    <svg viewBox={`${-w * 0.05} ${-h * 0.05} ${w * 1.1} ${h * 1.1}`} aria-hidden>
      <path
        d={shapePath(shape, w, h)}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}
