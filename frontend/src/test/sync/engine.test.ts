import * as fc from 'fast-check'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { AccessLostError, LoggedOutError, SyncEngine, type Pending, type UnsentStore } from '@/src/sync/engine'
import { connector, create, move, node, remove } from '../elements'
import { FakeServer } from './fake-server'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

/** Lets `connect` promises settle without moving the clock. */
const settle = () => vi.advanceTimersByTimeAsync(0)

/** Outlives the engines that use it, as the browser's storage outlives a tab. */
class MemoryStore implements UnsentStore {
  edits: Pending[] = []
  load = async () => [...this.edits]
  add = async (operations: Pending[]) => void this.edits.push(...operations)
  remove = async (opId: string) => void (this.edits = this.edits.filter((edit) => edit.opId !== opId))
}

async function join(server: FakeServer, onRejected?: () => void, unsent?: UnsentStore) {
  const engine = new SyncEngine({ connect: server.connect, onRejected, unsent })
  engine.start()
  await settle()
  const link = server.links.at(-1)!
  server.flush()
  return { engine, link }
}

test('edits show at once and reach the other client when committed', async () => {
  const server = new FakeServer()
  const a = await join(server)
  const b = await join(server)
  a.engine.submit([create(node('n'))])
  expect(a.engine.getState().document.has('n')).toBe(true)
  expect(a.engine.getState().pending).toBe(1)
  expect(b.engine.getState().document.has('n')).toBe(false)
  server.flush()
  expect(a.engine.getState().pending).toBe(0)
  expect(b.engine.getState().document.get('n')).toEqual(node('n'))
})

test('a pending edit stays visible over a remote edit, and the server order wins', async () => {
  const server = new FakeServer()
  const a = await join(server)
  const b = await join(server)
  a.engine.submit([create(node('n'))])
  server.flush()

  a.engine.submit([move('n', 1)])
  b.engine.submit([{ type: 'update', id: 'n', props: { x: 2, label: 'renamed' } }])
  b.link.deliverUp()
  a.link.deliverDown()
  // b's label arrived, but our own unconfirmed x is still on top.
  expect(a.engine.getState().document.get('n')).toMatchObject({ x: 1, label: 'renamed' })
  server.flush()
  // a's edit was committed last.
  expect(b.engine.getState().document.get('n')).toMatchObject({ x: 1, label: 'renamed' })
})

test('a rejected edit is undone and reported', async () => {
  const server = new FakeServer()
  const onRejected = vi.fn()
  const a = await join(server, onRejected)
  const b = await join(server)
  a.engine.submit([create(node('n')), create(node('m'))])
  server.flush()
  b.engine.submit([remove('m')])
  a.engine.submit([create(connector('c', 'n', 'm'))])
  expect(a.engine.getState().document.has('c')).toBe(true)
  b.link.deliverUp()
  server.flush()
  expect(a.engine.getState().document.has('c')).toBe(false)
  expect(a.engine.getState().pending).toBe(0)
  expect(onRejected).toHaveBeenCalledWith('conflict', 'No effect')
})

test('offline edits are sent on reconnect, along with catching up', async () => {
  const server = new FakeServer()
  const a = await join(server)
  const b = await join(server)
  a.link.drop()
  expect(a.engine.getState().status).toBe('offline')
  a.engine.submit([create(node('mine'))])
  b.engine.submit([create(node('theirs'))])
  server.flush()
  await vi.advanceTimersByTimeAsync(1000)
  server.flush()
  expect(a.engine.getState()).toMatchObject({ status: 'live', pending: 0 })
  expect([...a.engine.getState().document.keys()].sort()).toEqual(['mine', 'theirs'])
  expect(b.engine.getState().document.has('mine')).toBe(true)
})

test('an edit whose confirmation was lost is committed once', async () => {
  const server = new FakeServer()
  const a = await join(server)
  a.engine.submit([create(node('n'))])
  a.link.deliverUp()
  a.link.drop()
  expect(server.log).toHaveLength(1)
  expect(a.engine.getState().pending).toBe(1)
  await vi.advanceTimersByTimeAsync(1000)
  server.flush()
  expect(server.log).toHaveLength(1)
  expect(a.engine.getState().pending).toBe(0)
})

test('an edit that arrives late, after being sent again, applies once', async () => {
  const server = new FakeServer()
  const a = await join(server)
  a.engine.submit([create(node('n'))])
  server.flush()
  a.engine.submit([move('n', 1)])
  a.link.drop({ late: true })
  await vi.advanceTimersByTimeAsync(1000)
  const link = server.links[0]
  link.deliverUp() // hello
  link.deliverDown() // welcome, which makes the client send the move again
  server.deliverLate()
  a.engine.submit([move('n', 2)])
  server.flush()
  expect(server.log.map((operation) => operation.seq)).toEqual([1, 2, 3])
  expect(a.engine.getState().document.get('n')).toMatchObject({ x: 2 })

  // Answers to repeats can also arrive after newer operations, and must not turn back time.
  link.reply({ type: 'committed', ...server.log[1] })
  server.flush()
  expect(a.engine.getState().document.get('n')).toMatchObject({ x: 2 })
})

test('a gap in the log forces a reconnect that fills it', async () => {
  const server = new FakeServer()
  const a = await join(server)
  const b = await join(server)
  b.engine.submit([create(node('n'))])
  b.engine.submit([move('n', 7)])
  b.link.deliverUp()
  b.link.deliverUp()
  a.link.loseNext()
  a.link.deliverDown()
  expect(a.engine.getState().status).toBe('offline')
  await vi.advanceTimersByTimeAsync(1000)
  server.flush()
  expect(a.engine.getState().document.get('n')).toMatchObject({ x: 7 })
})

test('a silent connection is replaced', async () => {
  const server = new FakeServer()
  const { engine, link } = await join(server)
  await vi.advanceTimersByTimeAsync(25_000)
  expect(link.up).toEqual([{ type: 'ping' }])
  server.flush()
  await vi.advanceTimersByTimeAsync(24_000)
  expect(engine.getState().status).toBe('live')
  // This time the ping goes unanswered.
  await vi.advanceTimersByTimeAsync(11_000)
  expect(engine.getState().status).toBe('offline')
  expect(link.open).toBe(false)
})

test('retries back off, and start() skips the wait', async () => {
  const connect = vi.fn(() => Promise.reject(new Error('down')))
  const engine = new SyncEngine({ connect, random: () => 1 })
  engine.start()
  await settle()
  await vi.advanceTimersByTimeAsync(500 + 1000 + 2000)
  expect(connect).toHaveBeenCalledTimes(4)
  await vi.advanceTimersByTimeAsync(3999)
  expect(connect).toHaveBeenCalledTimes(4)
  expect(engine.getState().status).toBe('connecting')
  await vi.advanceTimersByTimeAsync(60_000)
  const before = connect.mock.calls.length
  engine.stop()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(connect).toHaveBeenCalledTimes(before)
  engine.start()
  await settle()
  expect(connect).toHaveBeenCalledTimes(before + 1)
})

test('losing access ends the session', async () => {
  const connect = vi.fn(() => Promise.reject(new AccessLostError('Board not found')))
  const refused = new SyncEngine({ connect })
  refused.start()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(refused.getState().status).toBe('lost')
  expect(connect).toHaveBeenCalledTimes(1)

  const { engine, link } = await join(new FakeServer())
  link.drop({ code: 4404 })
  expect(engine.getState().status).toBe('lost')
})

test('someone who is logged out keeps their edits until they log in again', async () => {
  const server = new FakeServer()
  let loggedIn = true
  const engine = new SyncEngine({
    connect: () => (loggedIn ? server.connect() : Promise.reject(new LoggedOutError('Log in')))
  })
  engine.start()
  await settle()
  server.flush()
  loggedIn = false
  engine.submit([create(node('n'))])
  server.links[0].drop({ code: 4001 })
  await vi.advanceTimersByTimeAsync(60_000)
  expect(engine.getState()).toMatchObject({ status: 'logged-out', pending: 1 })

  loggedIn = true
  engine.start() // As on coming back to the tab.
  await settle()
  server.flush()
  expect(engine.getState()).toMatchObject({ status: 'live', pending: 0 })
  expect(server.document.has('n')).toBe(true)
})

test('stopping while connecting closes the late socket', async () => {
  const server = new FakeServer()
  const engine = new SyncEngine({ connect: server.connect })
  engine.start()
  engine.stop()
  await settle()
  expect(server.links).toHaveLength(0)
  expect(engine.getState().status).toBe('stopped')
})

test('unrelated elements keep their identity, so views can skip them', async () => {
  const server = new FakeServer()
  const { engine } = await join(server)
  engine.submit([create(node('n')), create(node('m'))])
  server.flush()
  const before = engine.getState().document.get('m')
  engine.submit([move('n', 5)])
  server.flush()
  expect(engine.getState().document.get('m')).toBe(before)
})

test('nothing happens for an empty edit, or when starting twice', async () => {
  const server = new FakeServer()
  const { engine } = await join(server)
  engine.submit([])
  engine.start()
  await settle()
  expect(engine.getState().pending).toBe(0)
  expect(server.links).toHaveLength(1)
})

test('an operation that overtakes the welcome is not applied twice', async () => {
  const server = new FakeServer()
  const other = await join(server)
  const engine = new SyncEngine({ connect: server.connect })
  engine.start()
  await settle()
  const link = server.links[1]
  other.engine.submit([create(node('n'))])
  other.link.deliverUp()
  link.reply({ type: 'committed', ...server.log[0] })
  link.deliverDown()
  server.flush()
  expect([...engine.getState().document.keys()]).toEqual(['n'])
  other.engine.submit([move('n', 3)])
  server.flush()
  expect(engine.getState().document.get('n')).toMatchObject({ x: 3 })
})

test('stopping and starting again picks up where it left off', async () => {
  const server = new FakeServer()
  const { engine } = await join(server)
  engine.submit([create(node('n'))])
  server.flush()
  engine.stop()
  expect(engine.getState()).toMatchObject({ status: 'stopped', pending: 0 })
  engine.start()
  expect(engine.getState().status).toBe('offline')
  await settle()
  expect(server.links[0].up).toEqual([{ type: 'hello', ticket: 'ticket', lastSeq: 1 }])
  server.flush()
  expect(engine.getState().status).toBe('live')
  expect(engine.getState().document.has('n')).toBe(true)
})

test('a board that was lost stays lost', async () => {
  const server = new FakeServer()
  const { engine, link } = await join(server)
  link.drop({ code: 4404 })
  engine.stop()
  engine.start()
  await settle()
  expect(engine.getState().status).toBe('lost')
  expect(server.links).toHaveLength(0)
})

test('a failed connection that was given up on is ignored', async () => {
  let fail: (error: Error) => void = () => {}
  const engine = new SyncEngine({ connect: () => new Promise((_, reject) => (fail = reject)) })
  engine.start()
  engine.stop()
  fail(new AccessLostError('Board not found'))
  await settle()
  expect(engine.getState().status).toBe('stopped')
})

test('messages and closes from a replaced connection are ignored', async () => {
  const server = new FakeServer()
  const { engine, link } = await join(server)
  engine.stop()
  link.onmessage?.(new MessageEvent('message', { data: '{"type":"committed","seq":1,"opId":"x","changes":[]}' }))
  link.onclose?.(new CloseEvent('close', { code: 4404 }))
  expect(engine.getState().status).toBe('stopped')
})

test('an edit to something already deleted is dropped quietly', async () => {
  const server = new FakeServer()
  const onRejected = vi.fn()
  const { engine, link } = await join(server, onRejected)
  engine.submit([move('gone', 1)])
  const { opId } = link.up[0] as { opId: string }
  link.up = []
  link.reply({ type: 'rejected', opId, reason: 'stale', message: 'Already deleted' })
  server.flush()
  expect(engine.getState().pending).toBe(0)
  expect(onRejected).not.toHaveBeenCalled()
})

test('pointers are sent only while connected, and people vanish with the connection', async () => {
  const server = new FakeServer()
  const person = { displayName: 'X', color: '#000', ai: false, role: 'editor' } as const
  const engines = ['ada', 'lin'].map((userId) => {
    server.members.set(userId, { ...person, userId })
    return new SyncEngine({ connect: async () => ({ ...(await server.connect()), ticket: userId }) })
  })
  const [a, b] = engines
  engines.forEach((engine) => engine.start())
  a.sendPresence({ cursor: { x: 0, y: 0 }, drag: [] })
  await settle()
  server.flush()
  expect(b.presence.getCursors()).toEqual([])
  a.sendPresence({ cursor: { x: 5, y: 6 }, drag: [] })
  server.flush()
  expect(b.presence.getCursors()).toMatchObject([{ x: 5, y: 6, person: { userId: 'ada' } }])
  b.stop()
  expect(b.presence.getPeople()).toEqual([])
  server.flush()
  expect(a.presence.getPeople()).toEqual([])
})

test('edits made offline are sent after the tab was closed and the board opened again', async () => {
  const server = new FakeServer()
  const store = new MemoryStore()
  const a = await join(server, undefined, store)
  a.link.drop()
  a.engine.submit([create(node('n'))])
  expect(a.engine.getState()).toMatchObject({ pending: 1, kept: false })
  await settle()
  expect(a.engine.getState()).toMatchObject({ pending: 1, kept: true })
  a.engine.submit([move('n', 5)])
  await settle()
  a.engine.stop()

  const again = await join(server, undefined, store)
  expect(server.document.get('n')).toMatchObject({ x: 5 })
  expect(again.engine.getState()).toMatchObject({ status: 'live', pending: 0 })
  expect(store.edits).toEqual([])
})

test('an edit that was saved just before the tab closed applies once', async () => {
  const server = new FakeServer()
  const store = new MemoryStore()
  const a = await join(server, undefined, store)
  a.engine.submit([create(node('n'))])
  a.link.deliverUp()
  await settle()
  a.engine.stop()
  const b = await join(server)
  b.engine.submit([move('n', 9)])
  server.flush()
  expect(store.edits).toHaveLength(1)

  const again = await join(server, undefined, store)
  expect(server.log).toHaveLength(2)
  expect(again.engine.getState().document.get('n')).toMatchObject({ x: 9 })
  expect(store.edits).toEqual([])
})

test('edits from last time come before those made while they load, and load once', async () => {
  const server = new FakeServer()
  const store = new MemoryStore()
  await store.add([{ opId: 'old', changes: [create(node('n'))] }])
  let loaded = () => {}
  const load = vi.fn(async () => {
    await new Promise<void>((resolve) => (loaded = resolve))
    return store.edits
  })
  const engine = new SyncEngine({ connect: server.connect, unsent: { load, add: store.add, remove: store.remove } })
  engine.start()
  engine.stop()
  engine.start()
  engine.submit([move('n', 5)])
  await settle()
  expect(server.links).toHaveLength(0)
  loaded()
  await settle()
  expect(engine.getState()).toMatchObject({ pending: 2, kept: true })
  expect(server.links).toHaveLength(1)
  server.flush()
  expect(server.document.get('n')).toMatchObject({ x: 5 })
  expect(load).toHaveBeenCalledTimes(1)
})

test('a refused edit is not tried again next time', async () => {
  const server = new FakeServer()
  const store = new MemoryStore()
  const onRejected = vi.fn()
  const { engine } = await join(server, onRejected, store)
  engine.submit([move('gone', 1)])
  await settle()
  expect(store.edits).toHaveLength(1)
  server.flush()
  expect(onRejected).toHaveBeenCalled()
  expect(store.edits).toEqual([])
})

test('without storage, edits are kept in memory and still sent', async () => {
  const server = new FakeServer()
  const fail = () => Promise.reject(new Error('Storage is full'))
  const { engine, link } = await join(server, undefined, { load: fail, add: fail, remove: fail })
  expect(engine.getState().status).toBe('live')
  link.drop()
  engine.submit([create(node('n'))])
  await settle()
  expect(engine.getState()).toMatchObject({ pending: 1, kept: false })
  await vi.advanceTimersByTimeAsync(1000)
  server.flush()
  await settle()
  expect(server.document.has('n')).toBe(true)
  expect(engine.getState().pending).toBe(0)
})

test('clients converge under any interleaving, delay, disconnection, and closed tab', async () => {
  const id = fc.constantFrom('a', 'b', 'c')
  const change = fc.oneof(
    id.map((n) => create(node(n))),
    fc.tuple(id, id).map(([from, to]) => create(connector(`${from}-${to}`, from, to))),
    fc.tuple(id, fc.nat(9)).map(([n, x]) => move(n, x)),
    id.map(remove)
  )
  const client = fc.nat(2)
  const step = fc.oneof(
    {
      weight: 4,
      arbitrary: fc.record({
        do: fc.constant('edit' as const),
        client,
        changes: fc.array(change, { minLength: 1, maxLength: 3 })
      })
    },
    { weight: 4, arbitrary: fc.record({ do: fc.constant('up' as const), client }) },
    { weight: 4, arbitrary: fc.record({ do: fc.constant('down' as const), client }) },
    { weight: 1, arbitrary: fc.record({ do: fc.constantFrom('undo' as const, 'redo' as const), client }) },
    { weight: 1, arbitrary: fc.record({ do: fc.constant('drop' as const), client, late: fc.boolean() }) },
    { weight: 1, arbitrary: fc.record({ do: fc.constant('late' as const), client }) },
    { weight: 1, arbitrary: fc.record({ do: fc.constant('reopen' as const), client, late: fc.boolean() }) },
    { weight: 1, arbitrary: fc.record({ do: fc.constant('wait' as const), client }) }
  )
  await fc.assert(
    fc.asyncProperty(fc.array(step, { maxLength: 60 }), async (steps) => {
      const server = new FakeServer()
      const sockets: (Awaited<ReturnType<FakeServer['connect']>>['socket'] | undefined)[] = []
      const stores = [0, 1, 2].map(() => new MemoryStore())
      const openTab = (index: number) =>
        new SyncEngine({
          connect: async () => {
            const connection = await server.connect()
            sockets[index] = connection.socket
            return connection
          },
          unsent: stores[index]
        })
      const engines = [0, 1, 2].map(openTab)
      engines.forEach((engine) => engine.start())
      await settle()
      for (const step of steps) {
        const link = server.links.find((candidate) => candidate === sockets[step.client])
        if (step.do === 'edit') engines[step.client].submit(step.changes)
        else if (step.do === 'undo') engines[step.client].undo()
        else if (step.do === 'redo') engines[step.client].redo()
        else if (step.do === 'up') link?.deliverUp()
        else if (step.do === 'down') link?.deliverDown()
        else if (step.do === 'drop') link?.drop({ late: step.late })
        else if (step.do === 'late') server.deliverLate()
        else if (step.do === 'reopen') {
          link?.drop({ late: step.late })
          engines[step.client].stop()
          engines[step.client] = openTab(step.client)
          engines[step.client].start()
          await settle()
        } else await vi.advanceTimersByTimeAsync(600)
      }
      // Keeps going until everyone is back and nothing is in flight.
      for (let i = 0; i < 5; i++) {
        server.flush()
        await vi.advanceTimersByTimeAsync(9000)
      }
      server.flush()
      const expected = [...server.document]
      for (const engine of engines) {
        expect(engine.getState()).toMatchObject({ status: 'live', pending: 0 })
        expect([...engine.getState().document]).toEqual(expected)
        engine.stop()
      }
      expect(stores.flatMap((store) => store.edits)).toEqual([])
    }),
    { numRuns: 500 }
  )
})
