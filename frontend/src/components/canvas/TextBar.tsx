import { useState, type ComponentProps, type FocusEvent, type ReactNode } from 'react'
import { Popover } from '@base-ui/react/popover'
import { Toolbar } from '@base-ui/react/toolbar'
import { Ban, Baseline, Bold, ChevronDown, Highlighter, Italic, Minus, Plus, Underline } from 'lucide-react'
import { cn } from '@/src/lib/utils'
import { COLORS } from '../../canvas/colors'
import { ToolButton } from './DrawingToolbar'
import { FONTS, HEADING_SIZES, MAX_SIZE, MIN_SIZE, sizeOf } from '../../canvas/richText'
import type { TextTools } from '../../canvas/textTools'

const LEVELS = ['Normal text', ...HEADING_SIZES.map((_, index) => `Heading ${index + 1}`)]
const TEXT_COLORS = COLORS.map(({ color, name }) =>
  color === 'slate' ? { color: '', name: 'Automatic' } : { color, name }
)
const HIGHLIGHTS = COLORS.map(({ color, name }) => (color === 'slate' ? { color: '', name: 'None' } : { color, name }))

const clamp = (size: number) => Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(size)))

/** Floats by text like the bar of a word processor. */
export function TextBar({ format, restyle, setHeading, focus, leave }: TextTools) {
  const then = (action: () => void) => () => {
    action()
    focus?.()
  }
  const step = (by: number) => then(() => restyle((part) => ({ size: clamp(sizeOf(part) + by) })))
  const heading = format.heading === null ? 'Mixed' : LEVELS[format.heading]
  const font = FONTS.find((known) => known.font === format.font)?.name ?? 'Mixed'

  return (
    <Toolbar.Root
      aria-label="Text"
      data-text-tool
      className="flex flex-wrap justify-center gap-1 rounded-xl border bg-card p-1 shadow-md"
      onMouseDown={keepFocus}
      onBlur={leave}
    >
      <Picker label="Text style" wide icon={<Words width="w-20">{heading}</Words>}>
        {(close) =>
          LEVELS.map((name, level) => (
            <Option
              key={name}
              pressed={level === format.heading}
              style={{ fontSize: level ? Math.min(24, HEADING_SIZES[level - 1]) : undefined }}
              onClick={close(then(() => setHeading(level)))}
            >
              {name}
            </Option>
          ))
        }
      </Picker>
      <Picker label="Font" wide icon={<Words width="w-32">{font}</Words>}>
        {(close) =>
          FONTS.map(({ font, name, family }) => (
            <Option
              key={name}
              pressed={font === format.font}
              style={{ fontFamily: family }}
              onClick={close(then(() => restyle(() => ({ font }))))}
            >
              {name}
            </Option>
          ))
        }
      </Picker>
      <Divider />
      <ToolButton label="Smaller text" onClick={step(-1)}>
        <Minus />
      </ToolButton>
      <SizeInput size={format.size} onChange={(size) => restyle(() => ({ size }))} onEnter={focus} />
      <ToolButton label="Larger text" onClick={step(1)}>
        <Plus />
      </ToolButton>
      <Divider />
      <ToolButton
        label="Bold"
        shortcut={focus && 'Ctrl+B'}
        active={format.bold}
        onClick={then(() => restyle(() => ({ bold: !format.bold })))}
      >
        <Bold />
      </ToolButton>
      <ToolButton
        label="Italic"
        shortcut={focus && 'Ctrl+I'}
        active={format.italic}
        onClick={then(() => restyle(() => ({ italic: !format.italic })))}
      >
        <Italic />
      </ToolButton>
      <ToolButton
        label="Underline"
        shortcut={focus && 'Ctrl+U'}
        active={format.underline}
        onClick={then(() => restyle(() => ({ underline: !format.underline })))}
      >
        <Underline />
      </ToolButton>
      <Picker
        label="Text color"
        grid
        icon={<Baseline className={format.color ? 'shape-color text-(--shape-text)' : ''} data-color={format.color} />}
      >
        {(close) =>
          TEXT_COLORS.map(({ color, name }) => (
            <Option
              key={name}
              label={name}
              pressed={color === format.color}
              onClick={close(then(() => restyle(() => ({ color }))))}
            >
              <Baseline data-color={color} className="shape-color size-5 text-(--shape-text)" />
            </Option>
          ))
        }
      </Picker>
      <Picker
        label="Highlight"
        grid
        icon={<Highlighter className="shape-color rounded-xs bg-(--shape-highlight)" data-color={format.highlight} />}
      >
        {(close) =>
          HIGHLIGHTS.map(({ color, name }) => (
            <Option
              key={name}
              label={name}
              pressed={color === format.highlight}
              onClick={close(then(() => restyle(() => ({ highlight: color }))))}
            >
              {color ? (
                <span data-color={color} className="shape-color size-5 rounded-full border bg-(--shape-highlight)" />
              ) : (
                <Ban className="size-5 text-muted-foreground" />
              )}
            </Option>
          ))
        }
      </Picker>
    </Toolbar.Root>
  )
}

/** Clicking a button would otherwise take the focus, and the selection with it, out of the text. */
function keepFocus(event: { target: EventTarget; preventDefault: () => void }) {
  if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
}

const Divider = () => <Toolbar.Separator className="my-1 w-px bg-border" />

const Words = ({ width, children }: { width: string; children: ReactNode }) => (
  <>
    <span className={cn('truncate text-left', width)}>{children}</span>
    <ChevronDown className="size-3.5" />
  </>
)

type PickerProps = {
  label: string
  icon: ReactNode
  wide?: boolean
  /** Whether the options are swatches rather than words. */
  grid?: boolean
  children: (close: (action: () => void) => () => void) => ReactNode
}

function Picker({ label, icon, wide, grid, children }: PickerProps) {
  const [open, setOpen] = useState(false)
  // Someone using the mouse stays in the text. Someone using the keyboard needs to get to the options.
  const byKeyboard = (type: string) => type === 'keyboard'
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <ToolButton label={label} wide={wide} render={<Popover.Trigger />}>
        {icon}
      </ToolButton>
      <Popover.Portal>
        <Popover.Positioner side="top" sideOffset={10} className="z-20">
          <Popover.Popup
            aria-label={label}
            data-text-tool
            initialFocus={byKeyboard}
            finalFocus={byKeyboard}
            onMouseDown={keepFocus}
            className={cn(
              'rounded-xl border bg-popover p-1.5 shadow-md outline-none popup',
              grid ? 'grid grid-cols-3 gap-1' : 'flex min-w-40 flex-col'
            )}
          >
            {children((action) => () => {
              setOpen(false)
              action()
            })}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

type OptionProps = Pick<ComponentProps<'button'>, 'onClick' | 'style' | 'children'> & {
  /** For options without words. */
  label?: string
  pressed: boolean
}

const Option = ({ label, pressed, ...props }: OptionProps) => (
  <button
    type="button"
    aria-label={label}
    aria-pressed={pressed}
    title={label}
    className={cn(
      'rounded-lg text-heading outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-secondary',
      label ? 'grid size-8 place-items-center' : 'px-2.5 py-1 text-left text-sm'
    )}
    {...props}
  />
)

type SizeInputProps = { size: number | null; onChange: (size: number) => void; onEnter?: () => void }

function SizeInput({ size, onChange, onEnter }: SizeInputProps) {
  const save = ({ currentTarget }: FocusEvent<HTMLInputElement>) => {
    const typed = Number(currentTarget.value)
    const next = typed ? clamp(typed) : size
    currentTarget.value = String(next ?? '')
    if (next && next !== size) onChange(next)
  }
  return (
    <Toolbar.Input
      // Starts again when the size changes some other way.
      key={size}
      aria-label="Font size"
      inputMode="numeric"
      defaultValue={size ?? ''}
      className="h-9 w-10 rounded-lg border bg-transparent text-center text-sm text-heading outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      onFocus={(event) => event.currentTarget.select()}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key !== 'Enter') return
        event.preventDefault() // Otherwise it types a new line into the text, which has the focus by then.
        event.currentTarget.blur()
        onEnter?.()
      }}
    />
  )
}
