import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { arrowPaths, connectorEnds, type Box, type Point } from '@/src/canvas/geometry'
import { shapePath } from '@/src/canvas/shapes'
import { inOrder } from '@/src/canvas/stacking'
import type { NodeShape } from '@/src/sync/protocol'
import { node } from '../elements'

type Cases = {
  outlines: { shape: NodeShape; w: number; h: number; path: string }[]
  connectors: { from: Box; to: Box; start: Point; end: Point; line: string; head: string }[]
  stacking: { elements: { id: string; z: string }[]; order: string[] }
}

/** The server draws exports with its own code, which has to pass the same cases. */
const cases: Cases = JSON.parse(readFileSync('../protocol/drawing.json', 'utf8'))

test('outlines match the shared cases', () => {
  for (const { shape, w, h, path } of cases.outlines) expect(shapePath(shape, w, h)).toBe(path)
})

test('connectors match the shared cases', () => {
  for (const { from, to, start, end, line, head } of cases.connectors) {
    expect(connectorEnds(from, to)).toEqual({ start, end })
    expect(arrowPaths(start, end)).toEqual({ line, head })
  }
})

test('stacking matches the shared cases', () => {
  const elements = cases.stacking.elements.map(({ id, z }) => node(id, { z }))
  expect(inOrder(elements).map(({ id }) => id)).toEqual(cases.stacking.order)
})
