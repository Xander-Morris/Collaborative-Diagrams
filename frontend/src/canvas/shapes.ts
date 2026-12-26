import type { NodeShape } from '@/src/sync/protocol'

type Point = readonly [x: number, y: number]

type ShapeInfo = {
  name: string
  /** Size when first placed. */
  w: number
  h: number
  /** Colour when first placed. */
  color?: string
  /** Corners as fractions of the size. Convex, so a line from the centre crosses the outline once. */
  corners: readonly Point[]
  /** SVG path for shapes that aren't just straight lines between their corners. */
  path?: (w: number, h: number) => string
}

const BOX: readonly Point[] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1]
]

const CIRCLE: readonly Point[] = Array.from({ length: 64 }, (_, i) => {
  const angle = (i / 64) * 2 * Math.PI
  return [0.5 + Math.cos(angle) / 2, 0.5 + Math.sin(angle) / 2]
})

const ROUNDED: ShapeInfo = {
  name: 'Rounded rectangle',
  w: 160,
  h: 80,
  corners: BOX,
  path: (w, h) => {
    const r = Math.min(12, w / 4, h / 4)
    return `M${r} 0H${w - r}Q${w} 0 ${w} ${r}V${h - r}Q${w} ${h} ${w - r} ${h}H${r}Q0 ${h} 0 ${h - r}V${r}Q0 0 ${r} 0Z`
  }
}

/** What the shapes menu offers, in order. */
export const MENU_SHAPES = [
  'rectangle',
  'rounded',
  'ellipse',
  'diamond',
  'triangle',
  'parallelogram',
  'hexagon',
  'database'
] as const satisfies NodeShape[]

export type PlaceableShape = (typeof MENU_SHAPES)[number] | 'text' | 'sticky'

const SHAPES: Record<PlaceableShape | 'image' | 'video', ShapeInfo> = {
  // Their size comes from the file.
  image: { name: 'Image', w: 0, h: 0, corners: BOX },
  video: { name: 'Video', w: 0, h: 0, corners: BOX },
  text: { name: 'Text box', w: 200, h: 40, corners: BOX },
  sticky: { name: 'Sticky note', w: 160, h: 160, color: 'yellow', corners: BOX },
  rectangle: { name: 'Rectangle', w: 160, h: 80, corners: BOX },
  rounded: ROUNDED,
  ellipse: {
    name: 'Ellipse',
    w: 140,
    h: 100,
    corners: CIRCLE,
    path: (w, h) => `M0 ${h / 2}A${w / 2} ${h / 2} 0 0 1 ${w} ${h / 2}A${w / 2} ${h / 2} 0 0 1 0 ${h / 2}Z`
  },
  diamond: {
    name: 'Diamond',
    w: 150,
    h: 110,
    corners: [
      [0.5, 0],
      [1, 0.5],
      [0.5, 1],
      [0, 0.5]
    ]
  },
  triangle: {
    name: 'Triangle',
    w: 140,
    h: 120,
    corners: [
      [0.5, 0],
      [1, 1],
      [0, 1]
    ]
  },
  parallelogram: {
    name: 'Parallelogram',
    w: 170,
    h: 80,
    corners: [
      [0.2, 0],
      [1, 0],
      [0.8, 1],
      [0, 1]
    ]
  },
  hexagon: {
    name: 'Hexagon',
    w: 160,
    h: 100,
    corners: [
      [0.2, 0],
      [0.8, 0],
      [1, 0.5],
      [0.8, 1],
      [0.2, 1],
      [0, 0.5]
    ]
  },
  database: {
    name: 'Cylinder',
    w: 120,
    h: 110,
    corners: BOX,
    path: (w, h) => {
      const r = Math.min(h / 7, w / 4)
      // The lid's front edge runs clockwise like the body, or the two fills would cancel out.
      const arc = `A${w / 2} ${r} 0 0`
      return `M0 ${r}${arc} 1 ${w} ${r}V${h - r}${arc} 1 0 ${h - r}ZM${w} ${r}${arc} 1 0 ${r}`
    }
  }
}

/** Boards can hold shapes the menu no longer offers, such as "service". Those draw as rounded rectangles. */
export function shapeInfo(shape: NodeShape): ShapeInfo {
  return shape in SHAPES ? SHAPES[shape as keyof typeof SHAPES] : { ...ROUNDED, name: 'Shape' }
}

export function shapePath(shape: NodeShape, w: number, h: number): string {
  const { path, corners } = shapeInfo(shape)
  return path?.(w, h) ?? `M${corners.map(([x, y]) => `${x * w} ${y * h}`).join('L')}Z`
}
