import { COLORS } from '../canvas/colors'
import { MENU_SHAPES, shapeInfo, shapePath } from '../canvas/shapes'

/** A shape and colour of its own for each board, so that they are easy to tell apart. It isn't what is on the board. */
export function BoardIcon({ id }: { id: string }) {
  const sum = [...id].reduce((total, letter) => (total * 31 + letter.charCodeAt(0)) >>> 0, 7)
  const shape = MENU_SHAPES[sum % MENU_SHAPES.length]
  // Without the first, which is plain.
  const { color } = COLORS[1 + (Math.floor(sum / MENU_SHAPES.length) % (COLORS.length - 1))]
  const { w, h } = shapeInfo(shape)
  return (
    <svg
      aria-hidden
      data-color={color}
      viewBox={`${w / 2 - 95} ${h / 2 - 70} 190 140`}
      className="shape-color h-8 w-11 shrink-0 transition-transform duration-200 ease-out group-hover:scale-115 group-hover:-rotate-6"
    >
      <path
        d={shapePath(shape, w, h)}
        className="fill-(--shape-fill) stroke-(--shape-line)"
        strokeWidth={7}
        strokeLinejoin="round"
      />
    </svg>
  )
}
