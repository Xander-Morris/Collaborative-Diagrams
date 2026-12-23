import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { PresenceReporter, PresenceStore } from '@/src/sync/presence'
import type { PresenceUpdate } from '@/src/sync/protocol'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const lin = { connectionId: 'c1', userId: 'u1', displayName: 'Lin', color: '#30a46c' }
const frame = { id: 'n', x: 1, y: 2, w: 30, h: 40 }

test('someone who leaves takes their pointer and drag with them', () => {
  const store = new PresenceStore()
  store.receive({ type: 'people', people: [lin] })
  store.receive({ type: 'presence', from: 'c1', cursor: { x: 5, y: 6 }, drag: [frame] })
  expect(store.getCursors()).toEqual([{ person: lin, x: 5, y: 6 }])
  expect(store.getFrames().get('n')).toEqual(frame)
  store.receive({ type: 'people', people: [] })
  expect(store.getCursors()).toEqual([])
  expect(store.getFrames().size).toBe(0)
})

test('a moving pointer leaves the board alone', () => {
  const store = new PresenceStore()
  store.receive({ type: 'people', people: [lin] })
  const frames = store.getFrames()
  store.receive({ type: 'presence', from: 'c1', cursor: { x: 5, y: 6 }, drag: [] })
  expect(store.getFrames()).toBe(frames)
})

test('reports are spaced out, and the last one always goes', () => {
  const sent: PresenceUpdate[] = []
  const reporter = new PresenceReporter((presence) => sent.push(presence))
  for (let x = 0; x < 10; x++) reporter.cursor({ x, y: 0 })
  expect(sent).toHaveLength(1)
  vi.advanceTimersByTime(1000)
  expect(sent.map(({ cursor }) => cursor?.x)).toEqual([0, 9])
  reporter.drag([]) // Nothing was being dragged, so there is nothing to say.
  expect(sent).toHaveLength(2)
})
