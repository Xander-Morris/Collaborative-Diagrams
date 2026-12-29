import '@testing-library/jest-dom/vitest'
import 'fake-indexeddb/auto'
import { cleanup } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, vi } from 'vitest'
import { forgetUnsent } from '@/src/sync/unsent'
import { server } from './server'

window.scrollTo = () => {}
window.matchMedia = () => ({ matches: false }) as MediaQueryList

// jsdom does no layout, so React Flow gets the least it needs to draw: every element has the size its style says.
globalThis.ResizeObserver = class implements ResizeObserver {
  private readonly callback: ResizeObserverCallback
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback
  }
  observe(target: Element) {
    this.callback([{ target, contentRect: target.getBoundingClientRect() } as ResizeObserverEntry], this)
  }
  unobserve() {}
  disconnect() {}
}
globalThis.DOMMatrixReadOnly = class {
  m22 = 1
} as unknown as typeof DOMMatrixReadOnly
for (const [name, side] of [
  ['offsetWidth', 'width'],
  ['offsetHeight', 'height']
] as const) {
  Object.defineProperty(HTMLElement.prototype, name, {
    configurable: true,
    get(this: HTMLElement) {
      return parseFloat(this.style[side]) || 1
    }
  })
}
// Tests that drop something replace this to say what is under the pointer.
document.elementFromPoint = () => null

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(async () => {
  cleanup()
  server.resetHandlers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.cookie = 'XSRF-TOKEN=; max-age=0'
  for (const user of ['u1', 'u2']) await forgetUnsent(user)
})
afterAll(() => server.close())
