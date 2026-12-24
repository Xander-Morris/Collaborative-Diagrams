import type { BoardDocument } from '@/src/sync/document'
import type { Element } from '@/src/sync/protocol'

/** In character-code order, which is how `z` values are compared. */
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

/** The next `z` after this one: counts up in base 62, and gets longer only when it runs out of digits. */
export function nextZ(z: string): string {
  let last = z.length - 1
  while (last >= 0 && z[last] === 'z') last--
  if (last < 0) return `${z}0000`
  return z.slice(0, last) + DIGITS[DIGITS.indexOf(z[last]) + 1] + '0'.repeat(z.length - 1 - last)
}

/** The `z` before this one, for as long as there is one. Only a `z` of all zeros has nothing below it. */
export function previousZ(z: string): string {
  let last = z.length - 1
  while (last >= 0 && z[last] === '0') last--
  if (last < 0) return z
  const previous = z.slice(0, last) + DIGITS[DIGITS.indexOf(z[last]) - 1] + 'z'.repeat(z.length - 1 - last)
  // Getting longer here leaves room for more below it.
  return /^0+$/.test(previous) ? `${previous}zzzz` : previous
}

/** Sorts back to front, in place. Everyone breaks ties the same way. */
export function inOrder<E extends Element>(elements: E[]): E[] {
  return elements.sort((a, b) => (a.z === b.z ? (a.id < b.id ? -1 : 1) : a.z < b.z ? -1 : 1))
}

/** A `z` in front of everything on the board. */
export function frontZ(document: BoardDocument): string {
  let top = 'a0'
  for (const { z } of document.values()) if (z > top) top = z
  return nextZ(top)
}

/** A `z` behind everything on the board. */
export function backZ(document: BoardDocument): string {
  let bottom = 'a0'
  for (const { z } of document.values()) if (z < bottom) bottom = z
  return previousZ(bottom)
}
