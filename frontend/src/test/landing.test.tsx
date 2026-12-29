import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { openApp, signedOut } from './app'
import { server } from './server'

beforeEach(() => {
  server.use(signedOut)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 320, 280))
})
afterEach(() => {
  vi.useRealTimers()
})

test('the front page draws a diagram one shape at a time', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  openApp('/')
  await screen.findByRole('img', { name: /lemonade stand/ })
  expect(screen.queryByTestId('sell')).toBeNull()
  for (let step = 0; step < 6; step++) await act(() => vi.advanceTimersByTimeAsync(650))
  expect(screen.getByTestId('sell')).toBeInTheDocument()
})

test('people who asked for less motion see it whole, and its shapes can be dragged', async () => {
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList)
  openApp('/')
  const drawing = await screen.findByRole('img', { name: /lemonade stand/ })
  const sell = screen.getByTestId('sell')
  const before = sell.getAttribute('transform')
  fireEvent.pointerMove(drawing, { clientX: 10, clientY: 10 })
  fireEvent.pointerUp(drawing)
  expect(sell).toHaveAttribute('transform', before)
  // The drawing is shown at half its size, so everything moves twice as far.
  fireEvent.pointerDown(sell, { clientX: 150, clientY: 220 })
  fireEvent.pointerMove(drawing, { clientX: 160, clientY: 200 })
  fireEvent.pointerUp(drawing)
  expect(sell).toHaveAttribute('transform', 'translate(275 380)')
  fireEvent.pointerMove(drawing, { clientX: 10, clientY: 10 })
  expect(sell).toHaveAttribute('transform', 'translate(275 380)')
})
