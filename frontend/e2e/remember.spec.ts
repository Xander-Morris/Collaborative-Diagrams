import { expect, test } from '@playwright/test'
import { signUp } from './account'

test('closing the browser does not log anyone out', async ({ playwright, browserName, channel, baseURL }, testInfo) => {
  // A browser with its data on disk, so closing it is like closing a real one: session-only cookies are lost.
  const profile = testInfo.outputPath('profile')
  const launch = () => playwright[browserName].launchPersistentContext(profile, { channel, baseURL })

  const before = await launch()
  await signUp(await before.newPage())
  await before.close()

  const after = await launch()
  const page = await after.newPage()
  await page.goto('/')
  await expect(page.getByText('Signed in as Ada')).toBeVisible()
  await after.close()
})
