import { beforeEach, expect, test, vi } from 'vitest'
import { SyncEngine } from '@/src/sync/engine'
import type { Change } from '@/src/sync/protocol'
import { connector, create, move, node, remove } from '../elements'
import { FakeServer } from './fake-server'

let server: FakeServer

beforeEach(() => {
  server = new FakeServer()
})

async function join() {
  const engine = new SyncEngine({ connect: server.connect })
  engine.start()
  await vi.waitFor(() => expect(server.links.at(-1)?.up).toHaveLength(1))
  server.flush()
  const see = () => engine.getState().document
  /** Submits, and lets everyone hear about it. */
  const edit = (...changes: Change[]) => {
    engine.submit(changes)
    server.flush()
  }
  const undo = () => {
    engine.undo()
    server.flush()
  }
  const redo = () => {
    engine.redo()
    server.flush()
  }
  const can = () => [engine.getState().canUndo, engine.getState().canRedo]
  return { engine, see, edit, undo, redo, can }
}

const relabel = (id: string, label: string): Change => ({ type: 'update', id, props: { label } })

test('edits are undone newest first, and redone in order', async () => {
  const a = await join()
  expect(a.can()).toEqual([false, false])
  a.edit(create(node('n')))
  a.edit(move('n', 5))
  a.undo()
  expect(a.see().get('n')).toMatchObject({ x: 0 })
  expect(a.can()).toEqual([true, true])
  a.undo()
  expect(a.see().size).toBe(0)
  expect(a.can()).toEqual([false, true])
  a.redo()
  a.redo()
  expect(a.see().get('n')).toMatchObject({ x: 5 })
  expect(a.can()).toEqual([true, false])
  expect(server.document).toEqual(a.see())
})

test('a new edit clears what could be redone, and with nothing left both do nothing', async () => {
  const a = await join()
  a.edit(create(node('n')))
  a.edit(move('n', 5))
  a.undo()
  a.edit(move('n', 9))
  expect(a.can()).toEqual([true, false])
  a.redo()
  expect(a.see().get('n')).toMatchObject({ x: 9 })
  a.undo()
  a.undo()
  const operations = server.log.length
  a.undo()
  expect(server.log).toHaveLength(operations)
})

test('undoing a deletion brings back the connectors that went with it', async () => {
  const a = await join()
  a.edit(create(node('a')), create(node('b')), create(connector('ab', 'a', 'b')))
  a.edit(remove('a'))
  expect([...a.see().keys()]).toEqual(['b'])
  a.undo()
  expect([...a.see().keys()].sort()).toEqual(['a', 'ab', 'b'])
  expect(server.document).toEqual(a.see())
})

test('undo leaves what others have changed since', async () => {
  const a = await join()
  const b = await join()
  a.edit(create(node('n')))
  a.edit({ type: 'update', id: 'n', props: { x: 5, label: 'Mine' } })
  b.edit(relabel('n', 'Theirs'))
  a.undo()
  expect(b.see().get('n')).toMatchObject({ x: 0, label: 'Theirs' })
  expect(b.can()).toEqual([true, false])
})

test('steps that others have made pointless are skipped', async () => {
  const a = await join()
  const b = await join()
  a.edit(create(node('n')), create(node('m')))
  a.edit(move('m', 3))
  a.edit(move('n', 5))
  b.edit(remove('n'))
  a.undo() // Moving n back is impossible, so this undoes the step before.
  expect(a.see().get('m')).toMatchObject({ x: 0 })
  expect([...a.see().keys()]).toEqual(['m'])
})

test('something deleted by one person and restored by another is not made twice', async () => {
  const a = await join()
  const b = await join()
  a.edit(create(node('n')))
  a.edit(remove('n'))
  b.edit(create(node('n', { label: 'Back' })))
  a.undo()
  expect(a.see().size).toBe(0) // The deletion had nothing left to undo, so this undid the creation.
})

test('a connector is not restored without its shapes, and goes when undo removes one', async () => {
  const a = await join()
  const b = await join()
  b.edit(create(node('a')), create(node('b')), create(node('c')))
  a.edit(create(connector('ab', 'a', 'b')), create(connector('ac', 'a', 'c')))
  a.edit(remove('ab'), remove('ac'))
  b.edit(remove('b'))
  a.undo()
  expect([...a.see().keys()].sort()).toEqual(['a', 'ac', 'c'])

  a.edit(create(node('d')))
  b.edit(create(connector('ad', 'a', 'd')))
  a.undo()
  expect([...a.see().keys()].sort()).toEqual(['a', 'ac', 'c'])
  expect(server.document).toEqual(a.see())
})

test('an amended edit is undone with the one before', async () => {
  const a = await join()
  a.edit(create(node('n', { label: '' })))
  a.engine.submit([relabel('n', 'Typed'), create(node('m'))], { amend: true })
  a.undo()
  expect(a.see().size).toBe(0)
  expect(a.can()).toEqual([false, true])
  a.redo()
  expect(a.see().get('n')).toMatchObject({ label: 'Typed' })
})

test('making something and amending it away leaves nothing to undo', async () => {
  const a = await join()
  a.edit(create(node('n')))
  a.engine.submit([remove('n')], { amend: true })
  expect(a.can()).toEqual([false, false])
  // With nothing before it, an amendment is an edit of its own.
  a.engine.submit([create(node('m'))], { amend: true })
  expect(a.can()).toEqual([true, false])
})

test('a refused edit cannot be undone', async () => {
  const a = await join()
  const b = await join()
  a.edit(create(node('a')), create(node('b')))
  b.engine.submit([remove('b')])
  server.links[1].deliverUp()
  a.edit(create(connector('ab', 'a', 'b')))
  expect(a.see().has('ab')).toBe(false)
  a.undo()
  expect(a.see().size).toBe(0)
})

test('only the last hundred steps are kept', async () => {
  const a = await join()
  a.edit(create(node('n')))
  for (let x = 1; x <= 105; x++) a.edit(move('n', x))
  while (a.engine.getState().canUndo) a.undo()
  expect(a.see().get('n')).toMatchObject({ x: 5 })
})

test('a large edit is sent in parts but undone at once', async () => {
  const a = await join()
  a.edit(...Array.from({ length: 1000 }, (_, index) => create(node(`n${index}`))))
  expect(server.log.map(({ changes }) => changes.length)).toEqual([400, 400, 200])
  expect(server.document.size).toBe(1000)
  a.undo()
  expect(server.document.size).toBe(0)
  expect(a.can()).toEqual([false, true])
})

test('undoing the first formatting of a text makes it plain again', async () => {
  const a = await join()
  a.edit(create(node('n')))
  a.edit({ type: 'update', id: 'n', props: { format: '0-1:b' } })
  a.undo()
  expect(a.see().get('n')).toMatchObject({ label: 'n', format: '' })
  a.redo()
  expect(a.see().get('n')).toMatchObject({ format: '0-1:b' })
  expect(server.document).toEqual(a.see())
})
