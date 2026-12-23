import type { NodeShape } from '@/src/sync/protocol'
import { shapeInfo } from './shapes'

export type Point = { x: number; y: number }
export type Box = Point & { w: number; h: number; shape: NodeShape }

export const centerOf = (box: Box): Point => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 })

/** Where a line from the middle of the shape towards `target` crosses its outline. */
export function borderPoint(box: Box, target: Point): Point {
  const center = centerOf(box)
  const dx = target.x - center.x
  const dy = target.y - center.y
  const corners = shapeInfo(box.shape).corners.map(([x, y]) => ({ x: box.x + x * box.w, y: box.y + y * box.h }))
  for (const [index, a] of corners.entries()) {
    const b = corners[(index + 1) % corners.length]
    const ex = b.x - a.x
    const ey = b.y - a.y
    const cross = dx * ey - dy * ex
    if (cross === 0) continue // Parallel, or both shapes share a centre.
    const ax = a.x - center.x
    const ay = a.y - center.y
    const along = (ax * ey - ay * ex) / cross
    const side = (ax * dy - ay * dx) / cross
    if (along > 0 && side >= 0 && side <= 1) return { x: center.x + along * dx, y: center.y + along * dy }
  }
  return center
}

/** A connector runs between the shapes' middles, trimmed to their outlines. */
export function connectorEnds(from: Box, to: Box): { start: Point; end: Point } {
  return { start: borderPoint(from, centerOf(to)), end: borderPoint(to, centerOf(from)) }
}

const HEAD_LENGTH = 10
const HEAD_WIDTH = 5

export function arrowPaths(start: Point, end: Point): { line: string; head: string } {
  const length = Math.hypot(end.x - start.x, end.y - start.y) || 1
  const ux = (end.x - start.x) / length
  const uy = (end.y - start.y) / length
  const base = { x: end.x - ux * HEAD_LENGTH, y: end.y - uy * HEAD_LENGTH }
  const corner = (side: number) => `${base.x - uy * HEAD_WIDTH * side} ${base.y + ux * HEAD_WIDTH * side}`
  return {
    // Stops inside the head, so the line's square end doesn't blunt the tip.
    line: `M${start.x} ${start.y}L${base.x} ${base.y}`,
    head: `M${end.x} ${end.y}L${corner(1)}L${corner(-1)}Z`
  }
}
