import type { CSSProperties } from 'react'
import { ViewportPortal } from '@xyflow/react'
import type { Burst } from '../../canvas/arrivals'
import { shapePath } from '../../canvas/shapes'

const PIECES = 10

/** A ripple where a shape was added, and pieces flying off where one was deleted. */
export function Bursts({ bursts }: { bursts: readonly Burst[] }) {
  return (
    <ViewportPortal>
      {bursts.map(({ key, added, element: { shape, color, x, y, w, h } }) => (
        <svg
          key={key}
          aria-hidden
          data-testid="burst"
          data-color={color}
          className="burst shape-color"
          width={w}
          height={h}
          style={{ left: x, top: y }}
        >
          {added ? <path d={shapePath(shape, w, h)} /> : pieces(w, h)}
        </svg>
      ))}
    </ViewportPortal>
  )
}

/** They start around the outline, and keep going the way they face. */
const pieces = (w: number, h: number) =>
  Array.from({ length: PIECES }, (_, index) => {
    const angle = (index / PIECES) * 2 * Math.PI
    const [x, y] = [Math.cos(angle), Math.sin(angle)]
    const style = { '--dx': `${x * 46}px`, '--dy': `${y * 46}px` } as CSSProperties
    return <circle key={index} cx={w / 2 + (x * w) / 3} cy={h / 2 + (y * h) / 3} r={index % 2 ? 4 : 6} style={style} />
  })
