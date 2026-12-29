import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { useArrivals } from '@/src/canvas/arrivals'
import { play } from '@/src/lib/sound'
import { toDocument, type BoardDocument } from '@/src/sync/document'
import { connector, node } from '../elements'

vi.mock('@/src/lib/sound', () => ({ play: vi.fn() }))

const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((id) => node(id))

beforeEach(() => {
  vi.mocked(play).mockClear()
})

function watch(document: BoardDocument, live: boolean) {
  const { result, rerender } = renderHook((props) => useArrivals(props.document, props.live), {
    initialProps: { document, live }
  })
  return {
    seen: () => result.current,
    show: (next: BoardDocument, on = true) => rerender({ document: next, live: on })
  }
}

test('opening a board and looking at old versions set nothing off', () => {
  const { seen, show } = watch(new Map(), false)
  show(toDocument([a, b]))
  show(toDocument([a]), false)
  show(toDocument([a, b]))
  expect(seen().arrived.size).toBe(0)
  expect(seen().bursts).toEqual([])
  expect(play).not.toHaveBeenCalled()
})

test('what is added and deleted shows and sounds, and changes do not', () => {
  const { seen, show } = watch(toDocument([a]), true)
  show(toDocument([a, b]))
  expect([...seen().arrived]).toEqual(['b'])
  expect(play).toHaveBeenLastCalledWith('add')
  show(toDocument([a, b, connector('ab', 'a', 'b')]))
  expect([...seen().arrived]).toEqual(['b', 'ab'])
  expect(play).toHaveBeenLastCalledWith('connect')
  show(toDocument([node('a', { x: 50 }), b, connector('ab', 'a', 'b')]))
  expect(play).toHaveBeenCalledTimes(2)
  show(toDocument([b]))
  expect(play).toHaveBeenLastCalledWith('remove')
  expect(seen().bursts.map(({ added, element }) => [added, element.id])).toEqual([
    [true, 'b'],
    [false, 'a']
  ])
})

test('many shapes at once play a few notes and show a few effects', () => {
  vi.useFakeTimers()
  const { seen, show } = watch(new Map(), true)
  show(toDocument([a, b, c, d]))
  act(() => vi.runAllTimers())
  expect(play).toHaveBeenCalledTimes(3)
  show(new Map())
  show(toDocument([a, b, c, d]))
  expect(seen().bursts).toHaveLength(8)
  expect(new Set(seen().bursts.map(({ key }) => key)).size).toBe(8)
  vi.useRealTimers()
})
