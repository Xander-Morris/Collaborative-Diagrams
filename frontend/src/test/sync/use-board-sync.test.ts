import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { useBoardSync } from '@/src/sync/useBoardSync'
import { create, node } from '../elements'
import { FakeServer } from './fake-server'

let server: FakeServer
vi.mock('@/src/sync/connect', () => ({ connectToBoard: () => server.connect() }))

beforeEach(() => {
  vi.useFakeTimers()
  server = new FakeServer()
})
afterEach(() => void vi.useRealTimers())

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
/** Edits from last time are read before connecting. */
const connected = () => vi.waitFor(() => expect(server.links).toHaveLength(1))
const flush = () => act(() => server.flush())

async function open() {
  const hook = renderHook(() => useBoardSync('b1', 'u1', () => {}))
  await connected()
  flush()
  expect(hook.result.current.status).toBe('live')
  return hook
}

function setHidden(hidden: boolean) {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden)
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
}

test('a tab hidden for long disconnects, and reconnects when looked at', async () => {
  const { result } = await open()
  setHidden(true)
  await pass(60_000)
  setHidden(false)
  flush()
  await pass(5 * 60_000 - 1)
  expect(result.current.status).not.toBe('stopped')

  setHidden(true)
  await pass(5 * 60_000)
  expect(result.current.status).toBe('stopped')
  expect(server.links).toHaveLength(0)
  setHidden(false)
  await pass(0)
  flush()
  expect(result.current.status).toBe('live')
})

test('the browser coming back online reconnects at once', async () => {
  const { result } = await open()
  act(() => server.links[0].drop())
  expect(result.current.status).toBe('offline')
  act(() => void window.dispatchEvent(new Event('online')))
  await pass(0)
  flush()
  expect(result.current.status).toBe('live')
})

test('closing the tab warns only while something would be lost', async () => {
  vi.useRealTimers()
  const { result } = await open()
  const leave = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  expect(leave()).toBe(false)
  act(() => result.current.submit([create(node('n'))]))
  expect(leave()).toBe(true)
  await waitFor(() => expect(result.current.kept).toBe(true))
  expect(result.current.pending).toBe(1)
  expect(leave()).toBe(false)

  const add = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(() => {
    throw new Error('Storage is full')
  })
  act(() => result.current.submit([create(node('m'))]))
  await waitFor(() => expect(add).toHaveBeenCalled())
  expect(leave()).toBe(true)
  flush()
  expect(leave()).toBe(false)
})

test('pointers go out through the connection, and leaving the page closes it', async () => {
  const { result, unmount } = await open()
  act(() => result.current.reporter.cursor({ x: 1, y: 2 }))
  expect(server.links[0].up).toEqual([{ type: 'presence', cursor: { x: 1, y: 2 }, drag: [] }])
  unmount()
  expect(server.links).toHaveLength(0)
})
