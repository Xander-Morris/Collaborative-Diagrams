import { expect, test } from 'vitest'
import { backZ, frontZ, nextZ, previousZ } from '@/src/canvas/stacking'
import { toDocument } from '@/src/sync/document'
import { node } from '../elements'

test('there is always room in front', () => {
  expect(nextZ('a0')).toBe('a1')
  expect(nextZ('az')).toBe('b0')
  expect(nextZ('zz')).toBe('zz0000')
  expect(frontZ(toDocument([node('a', { z: 'b5' })]))).toBe('b6')
})

test('there is always room behind, however often it is used', () => {
  expect(previousZ('a1')).toBe('a0')
  expect(previousZ('a0')).toBe('Zz')
  expect(previousZ('01')).toBe('00zzzz')
  let z = backZ(toDocument([node('a', { z: 'a3' })]))
  for (let i = 0; i < 5000; i++) {
    const below = previousZ(z)
    expect(below < z).toBe(true)
    z = below
  }
  expect(z.length).toBeLessThan(10)
  // Never made by this app, but the server allows it.
  expect(previousZ('00')).toBe('00')
})

test('the back is behind everything, wherever that is', () => {
  expect(backZ(toDocument([]))).toBe('Zz')
  expect(backZ(toDocument([node('a', { z: 'b0' }), node('b', { z: 'Z5' })]))).toBe('Z4')
})
