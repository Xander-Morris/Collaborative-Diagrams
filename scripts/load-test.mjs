// Measures a running backend through its real protocol. Needs Node 24 or newer, and nothing installed.
//   node scripts/load-test.mjs live   many people editing many boards at once
//   node scripts/load-test.mjs cold   opening a board nobody has open, by length of history
//   node scripts/load-test.mjs search how soon new text can be found
// docs/Performance.md explains the settings and results.
import { randomUUID } from 'node:crypto'
import os from 'node:os'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'

// Several servers sharing a database can be given, separated by commas. People on a board are spread across them.
const SERVERS = (process.env.API_URL ?? 'http://localhost:8080').split(',')
const setting = (name, fallback) => Number(process.env[name] ?? fallback)

console.log(
  `Environment: Node ${process.version}, ${os.platform()} ${os.release()} (${os.arch()}), ` +
    `${os.cpus().length} logical CPUs, ${os.cpus()[0]?.model ?? 'unknown CPU'}, ` +
    `${Math.round(os.totalmem() / 1024 ** 3)} GiB RAM, ${SERVERS.length} server(s)`
)

const cookies = new Map()
async function send(method, path, body, server = SERVERS[0]) {
  const response = await fetch(server + path, {
    method,
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/json',
      Cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
      'X-XSRF-TOKEN': cookies.get('XSRF-TOKEN') ?? ''
    },
    body: body && JSON.stringify(body)
  })
  for (const cookie of response.headers.getSetCookie()) {
    const [, name, value] = cookie.match(/^([^=]+)=([^;]*)/)
    cookies.set(name, value)
  }
  return response
}

async function request(method, path, body, server) {
  const response = await send(method, path, body, server)
  const text = await response.text()
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`)
  return text && JSON.parse(text)
}

async function signUp() {
  const start = new URL((await send('GET', '/api/auth/start/google')).headers.get('location'))
  if (start.hostname !== 'localhost') {
    throw new Error('Start the backend with SPRING_PROFILES_ACTIVE=fake-login, and scripts/fake-login.mjs beside it.')
  }
  const email = `load-${randomUUID()}@example.com`
  // fake-login.mjs would send back a code like this one.
  const profile = { sub: email, email, email_verified: true, name: 'Load' }
  const code = Buffer.from(JSON.stringify(profile)).toString('base64url')
  const query = new URLSearchParams({ code, state: start.searchParams.get('state') })
  await send('GET', `/api/auth/finish/google?${query}`)
  await request('GET', '/api/me') // Sets the CSRF cookie.
}

const newBoard = async () => (await request('POST', '/api/boards', { title: 'Load test' })).id

/** Connects, and resolves once the board has arrived. `openedIn` is the milliseconds from hello until then. */
async function open(board, onMessage = () => {}, server = SERVERS[0]) {
  const { ticket } = await request('POST', `/api/boards/${board}/ticket`, undefined, server)
  const socket = new WebSocket(`${server.replace(/^http/, 'ws')}/ws`)
  return new Promise((resolve, reject) => {
    let started
    socket.onopen = () => {
      started = performance.now()
      socket.send(JSON.stringify({ type: 'hello', ticket }))
    }
    socket.onclose = ({ code }) => reject(new Error(`Closed with ${code}`))
    socket.onmessage = ({ data }) => {
      const now = performance.now()
      const message = JSON.parse(data)
      if (message.type === 'welcome') resolve({ socket, openedIn: now - started, welcome: message })
      else onMessage(message, now)
    }
  })
}

const shape = (id) => ({
  type: 'create',
  element: { id, kind: 'node', shape: 'service', x: 0, y: 0, w: 160, h: 80, label: id, color: 'slate', z: 'a0' }
})
const move = (id) => ({ type: 'update', id, props: { x: Math.random() * 1000, y: Math.random() * 1000 } })
const submit = (socket, opId, changes) => socket.send(JSON.stringify({ type: 'submit', opId, changes }))

function percentiles(values) {
  const sorted = Float64Array.from(values).sort()
  const at = (p) => +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]?.toFixed(1)
  return { 'p50 ms': at(0.5), 'p95 ms': at(0.95), 'p99 ms': at(0.99), 'max ms': at(1) }
}

async function live() {
  const boards = setting('BOARDS', 50)
  const people = setting('PEOPLE', 10)
  const rate = setting('RATE', 2)
  const seconds = setting('SECONDS', 20)
  const warmUp = 5
  const total = boards * people
  console.log(`${total} people on ${boards} boards, each making ${rate} edits a second for ${seconds} seconds`)

  /** When each edit was due to be sent and to which server, by operation. */
  const sent = new Map()
  const own = []
  const others = []
  /** The part of `others` that crossed from one server to another. */
  const across = []
  const counts = { submitted: 0, rejected: 0, disconnected: 0 }
  let measuring = false
  let running = true
  const ids = []
  const clients = []
  for (let b = 0; b < boards; b++) ids.push(await newBoard())
  for (let start = 0; start < total; start += 25) {
    const batch = Array.from({ length: Math.min(25, total - start) }, async (_, i) => {
      const person = Math.floor((start + i) / boards)
      const server = person % SERVERS.length
      const client = { shape: `s${person}`, mine: new Set(), server }
      const onMessage = (message, now) => {
        if (message.type === 'rejected') counts.rejected++
        if (message.type !== 'committed') return
        const isMine = client.mine.delete(message.opId)
        const edit = sent.get(message.opId)
        if (!edit) return
        const took = now - edit.due
        ;(isMine ? own : others).push(took)
        if (edit.server !== server) across.push(took)
      }
      const { socket } = await open(ids[(start + i) % boards], onMessage, SERVERS[server])
      socket.onclose = () => running && counts.disconnected++
      client.socket = socket
      submit(socket, randomUUID(), [shape(client.shape)])
      clients.push(client)
    })
    await Promise.all(batch)
  }

  const loop = monitorEventLoopDelay({ resolution: 5 })
  const period = 1000 / rate
  const begin = performance.now()
  const end = begin + (warmUp + seconds) * 1000
  const edit = async (client) => {
    // Sent on schedule even when replies are late, and timed from the schedule, so a stall counts in full.
    for (let due = begin + Math.random() * period; due < end; due += period) {
      await sleep(Math.max(0, due - performance.now()))
      const opId = randomUUID()
      client.mine.add(opId)
      if (measuring) {
        sent.set(opId, { due, server: client.server })
        counts.submitted++
      }
      submit(client.socket, opId, [move(client.shape)])
    }
  }
  const editing = clients.map(edit)
  await sleep(warmUp * 1000)
  measuring = true
  loop.enable()
  await Promise.all(editing)
  // Give up on stragglers after 10 seconds. They show up as unanswered or undelivered.
  const waiting = () => own.length < counts.submitted || others.length < counts.submitted * (people - 1)
  for (let i = 0; i < 100 && waiting(); i++) await sleep(100)
  loop.disable()
  running = false
  clients.forEach(({ socket }) => socket.close())
  console.table({
    'own edit confirmed': percentiles(own),
    'seen by others': percentiles(others),
    ...(SERVERS.length > 1 && { 'seen on another server': percentiles(across) })
  })
  console.log({
    ...counts,
    unanswered: counts.submitted - own.length,
    undelivered: counts.submitted * (people - 1) - others.length,
    editsPerSecond: Math.round(own.length / seconds),
    deliveriesPerSecond: Math.round((own.length + others.length) / seconds),
    // High values mean this script, not the server, is the slow part. The timer's own resolution is 5.
    loadGeneratorDelayP99Ms: +(loop.percentile(99) / 1e6).toFixed(1)
  })
  return ids
}

async function cold() {
  const sizes = (process.env.SIZES ?? '1000,10000,50000').split(',').map(Number)
  const trials = setting('TRIALS', 9)
  const shapes = 200
  console.log(`Building boards with ${sizes.join(', ')} operations over ${shapes} shapes`)
  const build = async (size) => {
    const board = await newBoard()
    let done = 0
    let next = 0
    let finished
    const all = new Promise((resolve) => (finished = resolve))
    const send = () => {
      const id = `s${next % shapes}`
      submit(client.socket, randomUUID(), [next++ < shapes ? shape(id) : move(id)])
    }
    const client = await open(board, ({ type }) => {
      if (type === 'rejected') throw new Error('An operation was rejected')
      if (type !== 'committed') return
      if (++done === size) finished()
      else if (next < size) send()
    })
    for (let i = 0; i < Math.min(100, size); i++) send()
    await all
    client.socket.close()
    return board
  }
  const boards = await Promise.all(sizes.map(build))
  await sleep(1000)
  const results = {}
  for (const [i, board] of boards.entries()) {
    const times = []
    for (let trial = 0; trial < trials; trial++) {
      const { socket, openedIn, welcome } = await open(board)
      if (welcome.snapshot.seq !== sizes[i]) throw new Error(`Expected ${sizes[i]} but got ${welcome.snapshot.seq}`)
      times.push(openedIn)
      socket.close()
      await sleep(300) // The server forgets a board once its last person leaves.
    }
    times.sort((a, b) => a - b)
    const round = (value) => +value.toFixed(1)
    results[`${sizes[i]} operations`] = {
      'median ms': round(times[Math.floor(trials / 2)]),
      'fastest ms': round(times[0]),
      'slowest ms': round(times.at(-1))
    }
  }
  console.table(results)
  return boards
}

async function search() {
  const people = setting('PEOPLE', 5)
  const seconds = setting('SECONDS', 20)
  console.log(`Writing on ${people} boards and searching for it, for ${seconds} seconds`)
  const boards = []
  const times = []
  const end = performance.now() + seconds * 1000
  const write = async () => {
    const board = await newBoard()
    boards.push(board)
    let saved
    const { socket } = await open(board, ({ type }, now) => type === 'committed' && saved(now))
    socket.onclose = ({ code }) => {
      throw new Error(`Closed with ${code}`)
    }
    const save = (changes) =>
      new Promise((resolve) => {
        saved = resolve
        submit(socket, randomUUID(), changes)
      })
    await save([shape('text')])
    while (performance.now() < end) {
      const label = `w${randomUUID().replaceAll('-', '')}`
      const start = await save([{ type: 'update', id: 'text', props: { label } }])
      while ((await request('GET', `/api/search?q=${label}`)).items.length === 0) {
        if (performance.now() - start > 30_000) throw new Error('Not found after 30 seconds')
        await sleep(1)
      }
      times.push(performance.now() - start)
    }
    socket.onclose = null
    socket.close()
  }
  await Promise.all(Array.from({ length: people }, write))
  console.table({ [`${times.length} edits found after`]: percentiles(times) })
  return boards
}

const mode = { live, cold, search }[process.argv[2]]
if (!mode) {
  console.error('Usage: node scripts/load-test.mjs live|cold|search')
  process.exit(1)
}
await signUp()
const used = await mode()
for (const board of used) await request('DELETE', `/api/boards/${board}`)
process.exit(0)
