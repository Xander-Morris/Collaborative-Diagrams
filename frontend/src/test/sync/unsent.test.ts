import { beforeEach, expect, test, vi } from 'vitest'
import { create, move, node } from '../elements'

// Loaded anew for each test, as when a page opens.
let unsent: typeof import('@/src/sync/unsent')
beforeEach(async () => {
  vi.resetModules()
  unsent = await import('@/src/sync/unsent')
})

const edit = (opId: string) => ({ opId, changes: [create(node(opId))] })

test('edits come back in the order they were made, after the page is opened again', async () => {
  const before = unsent.unsentEdits('u1', 'b1')
  // The ids sort the other way around.
  void before.add([edit('z'), edit('y')])
  await before.add([{ opId: 'a', changes: [move('z', 5)] }])
  vi.resetModules()
  const after = (await import('@/src/sync/unsent')).unsentEdits('u1', 'b1')
  expect(await after.load()).toEqual([edit('z'), edit('y'), { opId: 'a', changes: [move('z', 5)] }])
})

test('an answered edit is removed, even when it was only just added', async () => {
  const store = unsent.unsentEdits('u1', 'b1')
  void store.add([edit('a'), edit('b')])
  await store.remove('a')
  await store.remove('never added')
  expect(await store.load()).toEqual([edit('b')])
})

test('people and boards are kept apart', async () => {
  await unsent.unsentEdits('u1', 'b1').add([edit('a'), edit('b')])
  await unsent.unsentEdits('u1', 'b2').add([edit('c')])
  await unsent.unsentEdits('u2', 'b1').add([edit('d')])
  expect(await unsent.unsentEdits('u1', 'b2').load()).toEqual([edit('c')])
  expect(await unsent.boardsWithUnsent('u1')).toEqual(['b1', 'b2'])
  expect(await unsent.boardsWithUnsent('u')).toEqual([])

  await unsent.forgetUnsent('u1')
  expect(await unsent.boardsWithUnsent('u1')).toEqual([])
  expect(await unsent.unsentEdits('u2', 'b1').load()).toEqual([edit('d')])
})

test('a browser that refuses to store anything says so, and is asked again later', async () => {
  const store = unsent.unsentEdits('u1', 'b1')
  const open = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
    const request = { error: new Error('Refused') } as unknown as IDBOpenDBRequest
    queueMicrotask(() => request.onerror?.(new Event('error')))
    return request
  })
  await expect(store.add([edit('a')])).rejects.toThrow('Refused')
  open.mockRestore()
  await store.add([edit('a')])
  expect(await store.load()).toEqual([edit('a')])
})

test('an edit that did not fit is reported', async () => {
  const store = unsent.unsentEdits('u1', 'b1')
  await store.load()
  const add = IDBObjectStore.prototype.add
  vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (this: IDBObjectStore, row: unknown) {
    const request = add.call(this, row)
    this.transaction.abort()
    return request
  })
  await expect(store.add([edit('a')])).rejects.toThrow('Could not store')
  vi.restoreAllMocks()
  expect(await store.load()).toEqual([])
})
