import type { Pending, UnsentStore } from './engine'

const DATABASE = 'diagrams'
const STORE = 'unsent'

type Row = Pending & { userId: string; boardId: string }

let database: Promise<IDBDatabase> | undefined

/** One connection for everything, so that what is asked for first is done first. */
function open(): Promise<IDBDatabase> {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => {
      // The key counts up, which keeps edits in the order they were made.
      const store = request.result.createObjectStore(STORE, { autoIncrement: true })
      store.createIndex('board', ['userId', 'boardId'])
      store.createIndex('opId', 'opId')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      database = undefined
      reject(request.error)
    }
  })
  return database
}

/** Does some work in one transaction, and returns the result of its last request once everything is stored. */
async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const transaction = (await open()).transaction(STORE, mode)
  return new Promise<T>((resolve, reject) => {
    const request = work(transaction.objectStore(STORE))
    transaction.oncomplete = () => resolve(request.result)
    // Also what happens when the disk is full.
    transaction.onabort = () => reject(new Error('Could not store edits', { cause: transaction.error }))
  })
}

const erase = (index: string, which: IDBValidKey | IDBKeyRange) =>
  run('readwrite', (store) => {
    const request = store.index(index).openCursor(which)
    request.onsuccess = () => {
      request.result?.delete()
      request.result?.continue()
    }
    return request
  })

/** Every board of one person. Arrays sort after all strings, so an empty one marks the end. */
const allOf = (userId: string) => IDBKeyRange.bound([userId], [userId, []])

/**
 * Keeps one person's unsent edits to one board in this browser, so that they outlive the tab. Everyone who uses this
 * browser has their own.
 */
export function unsentEdits(userId: string, boardId: string): UnsentStore {
  return {
    async load() {
      const rows = await run<Row[]>('readonly', (store) => store.index('board').getAll([userId, boardId]))
      return rows.map(({ opId, changes }) => ({ opId, changes }))
    },
    async add(operations) {
      await run('readwrite', (store) => {
        const requests = operations.map(({ opId, changes }) => store.add({ userId, boardId, opId, changes }))
        return requests[requests.length - 1]
      })
    },
    async remove(opId) {
      await erase('opId', opId)
    }
  }
}

/** The boards that this person has unsent edits to. */
export async function boardsWithUnsent(userId: string): Promise<string[]> {
  const rows = await run<Row[]>('readonly', (store) => store.index('board').getAll(allOf(userId)))
  return [...new Set(rows.map(({ boardId }) => boardId))]
}

export async function forgetUnsent(userId: string): Promise<void> {
  await erase('board', allOf(userId))
}
