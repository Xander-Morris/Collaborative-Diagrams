import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { SyncEngine, type Socket } from '../src/sync/engine'
import type { Change } from '../src/sync/protocol'

// The real client engine against the real server, with random edits and dropped connections. No browser involved.
// Repeat a failure with: SYNC_SEED=<seed> npm run e2e -- convergence

const API = process.env.API_URL ?? 'http://localhost:8080'

/** Small seeded generator (mulberry32), since Math.random can't be replayed. */
function randomFrom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

async function account() {
  const cookies = new Map<string, string>()
  const send = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(API + path, {
      method,
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        Cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
        'X-XSRF-TOKEN': cookies.get('XSRF-TOKEN') ?? ''
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    for (const cookie of response.headers.getSetCookie()) {
      const [, name, value] = cookie.match(/^([^=]+)=([^;]*)/)!
      cookies.set(name, value)
    }
    return response
  }
  const start = await send('GET', '/api/auth/start/google')
  const state = new URL(start.headers.get('location')!).searchParams.get('state')!
  // scripts/fake-login.mjs would send back a code like this one.
  const email = `${randomUUID()}@example.com`
  const profile = { sub: email, email, email_verified: true, name: 'Ada' }
  const code = Buffer.from(JSON.stringify(profile)).toString('base64url')
  await send('GET', `/api/auth/finish/google?${new URLSearchParams({ code, state })}`)
  await send('GET', '/api/me') // Sets the CSRF cookie.
  return async (method: string, path: string, body?: unknown) => (await send(method, path, body)).json()
}

test('real clients and server converge', async () => {
  test.setTimeout(60_000)
  const seed = Number(process.env.SYNC_SEED ?? Date.now() % 1_000_000)
  const random = randomFrom(seed)
  const pick = <T>(items: T[]) => items[Math.floor(random() * items.length)]
  const request = await account()
  const { id: board } = await request('POST', '/api/boards', { title: 'Convergence' })

  const clients = Array.from({ length: 5 }, () => {
    const client = {
      socket: null as WebSocket | null,
      engine: new SyncEngine({
        connect: async () => {
          const { ticket } = await request('POST', `/api/boards/${board}/ticket`)
          const socket = new WebSocket(`${API.replace(/^http/, 'ws')}/ws`)
          await new Promise((resolve, reject) => {
            socket.onopen = resolve
            socket.onclose = reject
          })
          client.socket = socket
          return { socket: socket as unknown as Socket, ticket }
        }
      })
    }
    return client
  })
  clients.forEach(({ engine }) => engine.start())
  await expect.poll(() => clients.every(({ engine }) => engine.getState().status === 'live')).toBe(true)

  const ids = ['a', 'b', 'c', 'd', 'e']
  const randomChange = (): Change => {
    const id = pick(ids)
    const roll = random()
    if (roll < 0.35) {
      const size = { w: 160, h: 80 }
      const look = { label: id, color: 'slate', z: 'a0' }
      return { type: 'create', element: { id, kind: 'node', shape: 'service', x: 0, y: 0, ...size, ...look } }
    }
    if (roll < 0.5) {
      const to = pick(ids.filter((other) => other !== id))
      const element = {
        id: `${id}-${to}`,
        kind: 'connector',
        from: id,
        to,
        label: '',
        style: 'solid',
        z: 'a1'
      } as const
      return { type: 'create', element }
    }
    if (roll < 0.6) return { type: 'delete', id }
    return { type: 'update', id, props: random() < 0.5 ? { x: random() * 1000 } : { label: `${random()}` } }
  }

  let drops = 0
  for (let step = 0; step < 600; step++) {
    const client = pick(clients)
    if (random() < 0.03) {
      client.socket?.close()
      drops++
    } else {
      client.engine.submit([randomChange()])
    }
    if (random() < 0.3) await new Promise((resolve) => setTimeout(resolve, random() * 10))
  }

  const settled = () =>
    clients.every(({ engine }) => engine.getState().status === 'live' && engine.getState().pending === 0)
  await expect.poll(settled, { timeout: 30_000, message: `seed ${seed}` }).toBe(true)
  // Compared by value: jsonb reorders properties, so clients that caught up hold them in another order.
  const documents = () => clients.map(({ engine }) => [...engine.getState().document.values()])
  await expect(() => {
    for (const document of documents()) expect(document, `seed ${seed}`).toEqual(documents()[0])
  }).toPass({ timeout: 10_000 })

  // Someone joining now sees only what the server stored.
  const { ticket } = await request('POST', `/api/boards/${board}/ticket`)
  const socket = new WebSocket(`${API.replace(/^http/, 'ws')}/ws`)
  const welcome = await new Promise<{ snapshot: { seq: number; elements: { id: string }[] } }>((resolve) => {
    socket.onopen = () => socket.send(JSON.stringify({ type: 'hello', ticket }))
    socket.onmessage = (event) => resolve(JSON.parse(event.data))
  })
  socket.close()
  expect(welcome.snapshot.elements, `seed ${seed}`).toEqual(documents()[0])
  console.log(`seed ${seed}: ${welcome.snapshot.seq} operations committed, ${drops} connections dropped`)
  clients.forEach(({ engine }) => engine.stop())
})
