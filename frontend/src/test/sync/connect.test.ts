import { http, HttpResponse } from 'msw'
import { afterEach, expect, test, vi } from 'vitest'
import { connectToBoard } from '@/src/sync/connect'
import { AccessLostError, LoggedOutError } from '@/src/sync/engine'
import { server } from '../server'

/** A socket whose outcome the test decides as soon as it is opened. */
function stubSocket(outcome: 'onopen' | 'onclose') {
  const urls: string[] = []
  class Socket {
    onopen?: () => void
    onclose?: () => void
    constructor(url: string) {
      urls.push(url)
      queueMicrotask(() => this[outcome]?.())
    }
  }
  vi.stubGlobal('WebSocket', Socket)
  return urls
}

const ticket = http.post('/api/boards/b1/ticket', () => HttpResponse.json({ ticket: 't1' }))

afterEach(() => vi.unstubAllEnvs())

test('connects to this site with a fresh ticket', async () => {
  server.use(ticket)
  const urls = stubSocket('onopen')
  expect(await connectToBoard('b1')).toMatchObject({ ticket: 't1', socket: {} })
  expect(urls).toEqual([`${location.origin.replace('http', 'ws')}/ws`])
})

test('the socket can live on another host', async () => {
  server.use(ticket)
  vi.stubEnv('VITE_WS_URL', 'wss://sync.example/ws')
  const urls = stubSocket('onopen')
  await connectToBoard('b1')
  expect(urls).toEqual(['wss://sync.example/ws'])
})

test('a socket that closes instead of opening is worth retrying', async () => {
  server.use(ticket)
  stubSocket('onclose')
  await expect(connectToBoard('b1')).rejects.toThrow('Could not connect')
})

test('only a missing board ends the session for good', async () => {
  const answer = (status: number) =>
    server.use(http.post('/api/boards/b1/ticket', () => HttpResponse.json({ detail: 'No' }, { status })))
  answer(404)
  await expect(connectToBoard('b1')).rejects.toBeInstanceOf(AccessLostError)
  answer(401)
  await expect(connectToBoard('b1')).rejects.toBeInstanceOf(LoggedOutError)
  answer(500)
  await expect(connectToBoard('b1')).rejects.not.toBeInstanceOf(AccessLostError)
})
