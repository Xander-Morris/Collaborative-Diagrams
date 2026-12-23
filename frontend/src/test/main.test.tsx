import { act, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { signedOut } from './app'
import { server } from './server'

test('the app starts on the page', async () => {
  server.use(signedOut)
  document.body.innerHTML = '<div id="root"></div>'
  await act(() => import('@/src/main'))
  expect(await screen.findByRole('link', { name: 'Sign up' })).toBeVisible()
})
