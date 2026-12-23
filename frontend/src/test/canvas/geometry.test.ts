import { expect, test } from 'vitest'
import { borderPoint, connectorEnds, type Box } from '@/src/canvas/geometry'
import { frontZ, nextZ } from '@/src/canvas/stacking'
import { toDocument } from '@/src/sync/document'
import type { NodeElement, NodeShape } from '@/src/sync/protocol'

const box = (shape: NodeShape, x = 0): Box => ({ x, y: 0, w: 100, h: 100, shape })

test('connectors stop at the outline of the shape, not its bounding box', () => {
  const corner = { x: 1050, y: 1050 }
  expect(borderPoint(box('rectangle'), corner)).toEqual({ x: 100, y: 100 })
  expect(borderPoint(box('diamond'), corner)).toEqual({ x: 75, y: 75 })
  expect(borderPoint(box('ellipse'), corner).x).toBeCloseTo(50 + 50 * Math.SQRT1_2, 1)
  // Shapes the menu no longer offers still work.
  expect(borderPoint(box('service'), corner)).toEqual({ x: 100, y: 100 })
})

test('connectors join facing sides, and survive shapes in the same place', () => {
  expect(connectorEnds(box('rectangle'), box('hexagon', 300))).toEqual({
    start: { x: 100, y: 50 },
    end: { x: 300, y: 50 }
  })
  expect(connectorEnds(box('rectangle'), box('rectangle'))).toEqual({ start: { x: 50, y: 50 }, end: { x: 50, y: 50 } })
})

test('each new z sorts after the last and stays within the server limit', () => {
  expect(nextZ('a0')).toBe('a1')
  expect(nextZ('az')).toBe('b0')
  let z = 'a0'
  for (let i = 0; i < 10_000; i++) {
    const next = nextZ(z)
    expect(next > z).toBe(true)
    z = next
  }
  expect(z).toMatch(/^[0-9A-Za-z]{1,64}$/)
})

test('new elements go in front of everything', () => {
  const at = (id: string, z: string) => ({ id, kind: 'node', z }) as NodeElement
  expect(frontZ(new Map())).toBe('a1')
  expect(frontZ(toDocument([at('a', 'b3'), at('b', 'a7')]))).toBe('b4')
})
