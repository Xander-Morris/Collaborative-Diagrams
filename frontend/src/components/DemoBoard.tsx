import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { arrowPaths, connectorEnds, type Point } from '../canvas/geometry'
import { shapePath } from '../canvas/shapes'
import type { NodeShape } from '../sync/protocol'
import { play } from '../lib/sound'

type Shape = Point & { id: string; shape: NodeShape; color: string; w: number; h: number; lines: string[]; by: Name }
type Name = 'Ada' | 'Lin' | 'Ada’s AI'

const WIDTH = 640
const HEIGHT = 560

const PEOPLE: { name: Name; color: string; from: Point }[] = [
  { name: 'Ada', color: '#c93a86', from: { x: 40, y: 500 } },
  { name: 'Lin', color: '#148a83', from: { x: 600, y: 60 } },
  { name: 'Ada’s AI', color: '#7c4fd0', from: { x: 560, y: 520 } }
]

const SHAPES: Shape[] = [
  { id: 'lemons', shape: 'ellipse', color: 'yellow', x: 40, y: 40, w: 140, h: 90, lines: ['Buy lemons'], by: 'Ada' },
  {
    id: 'squeeze',
    shape: 'rounded',
    color: 'orange',
    x: 260,
    y: 45,
    w: 150,
    h: 80,
    lines: ['Squeeze', 'them all'],
    by: 'Lin'
  },
  {
    id: 'taste',
    shape: 'diamond',
    color: 'pink',
    x: 235,
    y: 205,
    w: 200,
    h: 130,
    lines: ['Sweet', 'enough?'],
    by: 'Ada’s AI'
  },
  { id: 'sugar', shape: 'database', color: 'teal', x: 500, y: 215, w: 105, h: 110, lines: ['Sugar'], by: 'Ada’s AI' },
  {
    id: 'sell',
    shape: 'hexagon',
    color: 'green',
    x: 255,
    y: 420,
    w: 160,
    h: 100,
    lines: ['Open the', 'stand'],
    by: 'Ada’s AI'
  },
  {
    id: 'note',
    shape: 'sticky',
    color: 'blue',
    x: 40,
    y: 250,
    w: 135,
    h: 135,
    lines: ['Ask Grandma', 'for her recipe!'],
    by: 'Lin'
  }
]

const ARROWS = [
  { from: 'lemons', to: 'squeeze' },
  { from: 'squeeze', to: 'taste' },
  { from: 'taste', to: 'sugar', label: 'no' },
  { from: 'taste', to: 'sell', label: 'yes' },
  { from: 'note', to: 'taste', dashed: true }
]

const STEP_MS = 650

/** A small board that draws itself, whose shapes can be dragged around. */
export function DemoBoard() {
  const svg = useRef<SVGSVGElement>(null)
  const [count, setCount] = useState(() => (matchMedia('(prefers-reduced-motion: reduce)').matches ? SHAPES.length : 0))
  const [moved, setMoved] = useState<Record<string, Point>>({})
  const [held, setHeld] = useState<{ id: string; dx: number; dy: number } | null>(null)

  useEffect(() => {
    if (count === SHAPES.length) return
    const timer = setTimeout(() => setCount(count + 1), STEP_MS)
    return () => clearTimeout(timer)
  }, [count])

  const drawn = SHAPES.slice(0, count).map((shape) => ({ ...shape, ...moved[shape.id] }))
  const byId = new Map(drawn.map((shape) => [shape.id, shape]))

  /** Where the pointer is, in the drawing's own units. */
  const at = ({ clientX, clientY }: PointerEvent): Point => {
    const { left, top, width } = svg.current!.getBoundingClientRect()
    return { x: ((clientX - left) * WIDTH) / width, y: ((clientY - top) * WIDTH) / width }
  }
  const letGo = () => {
    if (held) play('drop')
    setHeld(null)
  }

  return (
    <svg
      ref={svg}
      role="img"
      aria-label="Three people’s pointers drawing a plan for a lemonade stand together. One belongs to an AI."
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="w-full overflow-visible select-none"
      onPointerMove={(event) => {
        if (!held) return
        const { x, y } = at(event)
        setMoved({ ...moved, [held.id]: { x: x - held.dx, y: y - held.dy } })
      }}
      onPointerUp={letGo}
      onPointerLeave={letGo}
    >
      {ARROWS.map(({ from, to, label, dashed }) => {
        const [a, b] = [byId.get(from), byId.get(to)]
        if (!a || !b) return null
        const { start, end } = connectorEnds(a, b)
        const { line, head } = arrowPaths(start, end)
        return (
          <g key={from + to} className="animate-appear text-muted-foreground" style={{ animationDelay: '250ms' }}>
            <path d={line} stroke="currentColor" strokeWidth={2} strokeDasharray={dashed ? '6 5' : undefined} />
            <path d={head} fill="currentColor" />
            {label && (
              <text
                x={(start.x + end.x) / 2}
                y={(start.y + end.y) / 2 + 5}
                textAnchor="middle"
                className="fill-heading stroke-background text-[15px]"
                strokeWidth={8}
                paintOrder="stroke"
              >
                {label}
              </text>
            )}
          </g>
        )
      })}
      {drawn.map(({ id, shape, color, x, y, w, h, lines }) => (
        <g
          key={id}
          data-testid={id}
          transform={`translate(${x} ${y})`}
          className="cursor-grab touch-none active:cursor-grabbing"
          onPointerDown={(event) => {
            const point = at(event)
            setHeld({ id, dx: point.x - x, dy: point.y - y })
            play('pick')
          }}
        >
          <g data-color={color} className="shape-color animate-pop origin-center [transform-box:fill-box]">
            <path
              d={shapePath(shape, w, h)}
              strokeWidth={2}
              strokeLinejoin="round"
              className={
                shape === 'sticky' ? 'fill-(--shape-fill) drop-shadow-md' : 'fill-(--shape-fill) stroke-(--shape-line)'
              }
            />
            {lines.map((line, index) => (
              <text
                key={line}
                x={w / 2}
                y={h / 2 + 6 + (index - (lines.length - 1) / 2) * 21}
                textAnchor="middle"
                className="fill-heading text-[17px] font-medium"
              >
                {line}
              </text>
            ))}
          </g>
        </g>
      ))}
      {PEOPLE.map(({ name, color, from }) => {
        // Waits by the last thing they drew, or heads for the next one.
        const next = SHAPES[count]
        const last = SHAPES.slice(0, count).findLast(({ by }) => by === name)
        const target = next?.by === name ? next : last
        const { x, y } = target ? { x: target.x + target.w - 12, y: target.y + target.h - 8 } : from
        return (
          <g
            key={name}
            className="pointer-events-none transition-transform duration-500 ease-in-out"
            style={{ transform: `translate(${x}px, ${y}px)` }}
          >
            <path d="M0 0L17 7.5L9.5 10.5L7 18Z" fill={color} stroke="white" strokeWidth={1.5} strokeLinejoin="round" />
            <rect x={14} y={18} width={name.length * 8 + 14} height={23} rx={6} fill={color} />
            <text x={21} y={34} className="fill-white text-[14px] font-medium">
              {name}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
