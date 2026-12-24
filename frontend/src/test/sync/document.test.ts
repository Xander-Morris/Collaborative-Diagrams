import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { applyChanges, changesBetween, toDocument } from '@/src/sync/document'
import type { Change, Element } from '@/src/sync/protocol'
import { connector, create, node, remove } from '../elements'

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

test('changes between two documents turn one into the other, shapes before connectors', () => {
  const from = toDocument([node('same'), node('moved'), node('gone'), connector('old', 'same', 'gone')])
  const to = toDocument([
    connector('new', 'moved', 'added'),
    node('same'),
    node('moved', { x: 5, label: 'Here' }),
    node('added')
  ])
  const changes = changesBetween(from, to)
  expect(changes).toEqual([
    remove('gone'),
    remove('old'),
    create(node('added')),
    create(connector('new', 'moved', 'added')),
    { type: 'update', id: 'moved', props: { x: 5, label: 'Here' } }
  ])
  const result = applyChanges(from, changes)
  expect(new Map([...result].sort())).toEqual(new Map([...to].sort()))
})
