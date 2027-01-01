// Measures a running backend through its real protocol. Needs Node 24 or newer, and nothing installed.
//   node scripts/load-test.mjs live   many people editing many boards at once
//   node scripts/load-test.mjs cold   opening a board nobody has open, by length of history
//   node scripts/load-test.mjs search how soon new text can be found
//   node scripts/load-test.mjs outage many people editing while Kafka is killed and started again
// docs/Performance.md explains the settings and results.
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import os from 'node:os'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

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
      onMessage(message, now)
      if (message.type === 'welcome') resolve({ socket, openedIn: now - started, welcome: message })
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

const WARM_UP = 5

const newRecording = () => ({ own: [], ownFromSending: [], others: [], across: [], submitted: 0 })

/** Fills boards with people who keep editing until `finish`. Only edits made during a `record` are measured. */
async function crowd() {
  const boards = setting('BOARDS', 50)
  const people = setting('PEOPLE', 10)
  const rate = setting('RATE', 2)
  // With fewer shapes than people, several people move the same one.
  const shapes = Math.min(people, setting('SHAPES', people))
  const total = boards * people
  console.log(
    `${total} people on ${boards} boards, each making ${rate} edits a second. ${people} people share ${shapes} shapes`
  )

  /** When each measured edit was due, when it was sent and to which server, and its recording, by operation. */
  const sent = new Map()
  /** Called when an edit is saved, by operation. */
  const onSaved = new Map()
  const counts = { rejected: 0, disconnected: 0, outOfOrder: 0 }
  let recording = null
  let running = true
  const ids = []
  const clients = []

  const save = (client, changes) =>
    new Promise((resolve) => {
      const opId = randomUUID()
      client.mine.add(opId)
      onSaved.set(opId, resolve)
      submit(client.socket, opId, changes)
    })

  const join = async (index) => {
    const person = Math.floor(index / boards)
    const server = person % SERVERS.length
    const client = { board: ids[index % boards], shape: `s${person % shapes}`, mine: new Set(), places: new Map() }
    const place = (id, { x, y }) => x !== undefined && client.places.set(id, { x, y })
    const onMessage = (message, now) => {
      if (message.type === 'welcome') {
        client.seq = message.snapshot.seq
        message.snapshot.elements.forEach((element) => place(element.id, element))
      }
      if (message.type === 'rejected') counts.rejected++
      if (message.type !== 'committed') return
      if (message.seq !== ++client.seq) counts.outOfOrder++
      for (const { type, id, element, props } of message.changes) {
        if (type === 'create') place(element.id, element)
        else if (type === 'update') place(id, props)
      }
      const isMine = client.mine.delete(message.opId)
      if (isMine) {
        onSaved.get(message.opId)?.()
        onSaved.delete(message.opId)
      }
      const edit = sent.get(message.opId)
      if (!edit) return
      const took = now - edit.due
      if (isMine) {
        edit.recording.own.push(took)
        edit.recording.ownFromSending.push(now - edit.at)
      } else edit.recording.others.push(took)
      if (edit.server !== server) edit.recording.across.push(took)
    }
    client.server = server
    client.socket = (await open(client.board, onMessage, SERVERS[server])).socket
    client.socket.onclose = () => running && counts.disconnected++
    clients[index] = client
    if (person < shapes) await save(client, [shape(client.shape)])
  }
  for (let b = 0; b < boards; b++) ids.push(await newBoard())
  for (let start = 0; start < total; start += 25) {
    await Promise.all(Array.from({ length: Math.min(25, total - start) }, (_, i) => join(start + i)))
  }

  const period = 1000 / rate
  const begin = performance.now()
  const edit = async (client) => {
    // Sent on schedule even when replies are late, and timed from the schedule, so a stall counts in full.
    for (let due = begin + Math.random() * period; ; due += period) {
      await sleep(Math.max(0, due - performance.now()))
      if (!running) return
      const opId = randomUUID()
      client.mine.add(opId)
      if (recording) {
        sent.set(opId, { due, at: performance.now(), server: client.server, recording })
        recording.submitted++
      }
      submit(client.socket, opId, [move(client.shape)])
    }
  }
  const editing = clients.map(edit)
  await sleep(WARM_UP * 1000)
  const loop = monitorEventLoopDelay({ resolution: 5 })
  loop.enable()

  /** Measures the edits made while `work` runs. */
  const record = async (work) => {
    const mine = (recording = newRecording())
    const start = performance.now()
    await work()
    recording = null
    mine.seconds = (performance.now() - start) / 1000
    return mine
  }

  /** How many people ended up with shapes somewhere else than a newcomer sees them. */
  const disagreeing = async () => {
    let wrong = 0
    for (const [b, id] of ids.entries()) {
      const { socket, welcome } = await open(id)
      socket.close()
      for (let i = b; i < total; i += boards) {
        const { places } = clients[i]
        const same = ({ id, x, y }) => places.get(id)?.x === x && places.get(id)?.y === y
        if (places.size !== welcome.snapshot.elements.length || !welcome.snapshot.elements.every(same)) wrong++
      }
    }
    return wrong
  }

  /** Stops the editing and reports on the recordings, which are given by name. */
  const finish = async (recordings) => {
    running = false
    await Promise.all(editing)
    const all = Object.values(recordings)
    const waiting = () =>
      clients.some(({ mine }) => mine.size > 0) ||
      all.some(({ others, submitted }) => others.length < submitted * (people - 1))
    // Give up on stragglers after 10 seconds. They show up as unanswered or undelivered.
    for (let i = 0; i < 100 && waiting(); i++) await sleep(100)
    loop.disable()
    for (const [name, { own, ownFromSending, others, across, submitted, seconds }] of Object.entries(recordings)) {
      console.log(`\n${name}, ${seconds.toFixed(1)} seconds`)
      console.table({
        'own edit confirmed': percentiles(own),
        'same, from sending': percentiles(ownFromSending),
        'seen by others': percentiles(others),
        ...(SERVERS.length > 1 && { 'seen on another server': percentiles(across) })
      })
      console.log({
        submitted,
        unanswered: submitted - own.length,
        undelivered: submitted * (people - 1) - others.length,
        editsPerSecond: Math.round(own.length / seconds),
        deliveriesPerSecond: Math.round((own.length + others.length) / seconds)
      })
    }
    console.log('\nWhole run', {
      ...counts,
      peopleWithADifferentBoard: await disagreeing(),
      // High values mean this script, not the server, is the slow part. The timer's own resolution is 5.
      loadGeneratorDelayP99Ms: +(loop.percentile(99) / 1e6).toFixed(1)
    })
    clients.forEach(({ socket }) => socket.close())
  }

  return { ids, record, finish, save: (b, changes) => save(clients[b], changes) }
}

async function live() {
  const { ids, record, finish } = await crowd()
  await finish({ Live: await record(() => sleep(setting('SECONDS', 20) * 1000)) })
  return ids
}

/** Takes Kafka away while people keep editing, then starts it again. The backend needs the kafka profile. */
async function outage() {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const kafka = (command) =>
    execFileAsync('docker', ['compose', '--profile', 'kafka', command, 'kafka'], { cwd: root, maxBuffer: 2 ** 28 })
  /** How many times Kafka has become ready since its container was made. */
  const starts = async () => (await kafka('logs')).stdout.split('Kafka Server started').length
  // `kill` is a crash, and `stop` lets Kafka shut down properly.
  const end = process.env.KAFKA_END ?? 'kill'
  const seconds = setting('SECONDS', 20)
  const { ids, record, finish, save } = await crowd()
  const found = async (label) => (await request('GET', `/api/search?q=${label}`)).items.length > 0

  /** Writes something new on every board, and returns what. */
  const write = () =>
    Promise.all(
      ids.map(async (_, b) => {
        const label = `w${randomUUID().replaceAll('-', '')}`
        await save(b, [{ type: 'update', id: 's0', props: { label } }])
        return label
      })
    )
  /** The milliseconds from `start` until each label could be found. */
  const findAll = (labels, start) =>
    Promise.all(
      labels.map(async (label) => {
        while (!(await found(label))) {
          if (performance.now() - start > 180_000) throw new Error('Not found after 3 minutes')
          await sleep(100)
        }
        return performance.now() - start
      })
    )

  const before = await record(() => sleep(seconds * 1000))
  await findAll(await write(), performance.now())
  let labels
  let recovery
  let after
  // Includes the moment Kafka goes away.
  const during = await record(async () => {
    await kafka(end)
    await sleep(seconds * 1000)
    labels = await write()
  })
  try {
    await sleep(2000)
    if ((await Promise.all(labels.map(found))).some(Boolean)) {
      throw new Error('Search kept up without Kafka. Start the backend with the kafka profile.')
    }
  } finally {
    const startsBefore = await starts()
    const start = performance.now()
    after = await record(async () => {
      await kafka('start')
      const ready = (async () => {
        while ((await starts()) === startsBefore) await sleep(100)
        return performance.now() - start
      })()
      const times = await findAll(labels, start)
      const readyAt = await ready
      recovery = {
        'Kafka ready, from starting it': percentiles([readyAt]),
        'boards searchable, from starting Kafka': percentiles(times),
        'boards searchable, from Kafka ready': percentiles(times.map((time) => time - readyAt))
      }
    })
  }
  console.table(recovery)
  await finish({ 'Kafka up': before, 'Kafka down': during, 'Kafka catching up': after })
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

const mode = { live, cold, search, outage }[process.argv[2]]
if (!mode) {
  console.error('Usage: node scripts/load-test.mjs live|cold|search|outage')
  process.exit(1)
}
await signUp()
const used = await mode()
for (const board of used) await request('DELETE', `/api/boards/${board}`)
process.exit(0)
