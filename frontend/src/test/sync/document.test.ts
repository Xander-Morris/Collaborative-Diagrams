import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { applyChanges, toDocument } from '@/src/sync/document'
import type { Change, Element } from '@/src/sync/protocol'

type Case = { name: string; state: Element[]; changes: Change[] } & (
  { resolved: Change[]; after: Element[] } | { rejected: string }
)

// The same cases run against the Java server. Vitest runs from frontend/.
const cases: Case[] = JSON.parse(readFileSync('../protocol/resolve.json', 'utf8'))

test.each(cases)('$name', (example) => {
  const before = toDocument(example.state)
  const guess = [...applyChanges(before, example.changes).values()]
  if ('rejected' in example) {
    expect(guess).toEqual(example.state)
    return
  }
  expect([...applyChanges(before, example.resolved).values()]).toEqual(example.after)
  // The local guess matches what the server decides, so nothing flickers on confirmation.
  expect(guess).toEqual(example.after)
  expect([...before.values()]).toEqual(example.state)
})
