import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { decode, encode, formatOf, isFormat, isStyleCode, sizeOf, styleCode } from '@/src/canvas/richText'

type Case = { label: string; format: string; lines: { size: number; runs: [string, string][] }[] }
type Cases = { valid: Case[]; outOfRange: Case[]; invalid: string[] }

/** The server reads formats with its own code, which has to pass the same cases. */
const cases: Cases = JSON.parse(readFileSync('../protocol/format.json', 'utf8'))

const read = (label: string, format?: string) =>
  decode(label, format).map(({ heading, runs }) => ({
    size: sizeOf({ heading, style: {} }),
    runs: runs.map(({ text, style }) => [text, styleCode(style)])
  }))

test('formats mean what the shared cases say, and are written the same way again', () => {
  for (const { label, format, lines } of cases.valid) {
    expect(isFormat(format)).toBe(true)
    expect(read(label, format)).toEqual(lines)
    const again = encode(decode(label, format))
    expect(again.label).toBe(label)
    expect(read(again.label, again.format)).toEqual(lines)
  }
  expect(read('a')).toEqual([{ size: 14, runs: [['a', '']] }])
})

test('ranges past the end of the text are cut short', () => {
  for (const { label, format, lines } of cases.outOfRange) expect(read(label, format)).toEqual(lines)
})

test('formats the server would refuse are recognised', () => {
  for (const format of cases.invalid) expect([format, isFormat(format)]).toEqual([format, false])
  expect(isStyleCode('b,s-24')).toBe(true)
  expect(isStyleCode('b;color:red')).toBe(false)
})

test('the tools show what all the text has in common', () => {
  const same = { heading: 1, style: { bold: true, font: 'arial', color: 'red', highlight: 'blue' } }
  expect(formatOf([same, same])).toEqual({
    heading: 1,
    bold: true,
    italic: false,
    underline: false,
    font: 'arial',
    size: 32,
    color: 'red',
    highlight: 'blue'
  })
  expect(formatOf([same, { heading: 0, style: {} }])).toEqual({
    heading: null,
    bold: false,
    italic: false,
    underline: false,
    font: null,
    size: null,
    color: null,
    highlight: null
  })
})
