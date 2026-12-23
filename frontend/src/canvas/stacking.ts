import type { BoardDocument } from '@/src/sync/document'

/** In character-code order, which is how `z` values are compared. */
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

/** The next `z` after this one: counts up in base 62, and gets longer only when it runs out of digits. */
export function nextZ(z: string): string {
  let last = z.length - 1
  while (last >= 0 && z[last] === 'z') last--
  if (last < 0) return `${z}0000`
  return z.slice(0, last) + DIGITS[DIGITS.indexOf(z[last]) + 1] + '0'.repeat(z.length - 1 - last)
}

/** A `z` in front of everything on the board. */
export function frontZ(document: BoardDocument): string {
  let top = 'a0'
  for (const { z } of document.values()) if (z > top) top = z
  return nextZ(top)
}
