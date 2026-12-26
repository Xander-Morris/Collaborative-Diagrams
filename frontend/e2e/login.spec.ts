import { expect, test } from '@playwright/test'
import { logIn, newPage, signUp } from './account'

test('cancelling at Google comes back to the log in page', async ({ page }) => {
  await page.goto('/login')
  await page.getByRole('link', { name: 'Log in with Google' }).click()
  await page.getByRole('link', { name: 'Cancel' }).click()
  await expect(page.getByRole('alert')).toContainText('cancelled')
  await page.screenshot({ path: test.info().outputPath('login.png') })
})

test('GitHub opens the account made with Google, which logs out other browsers', async ({ page, context, browser }) => {
  const email = await signUp(page)
  await page.getByRole('button', { name: 'New board' }).click()
  await expect(page.getByRole('status')).toHaveText('Saved')
  const elsewhere = await newPage(browser)
  await elsewhere.goto('/login')
  await logIn(elsewhere, email, 'GitHub')
  await expect(elsewhere.getByRole('link', { name: 'Untitled board' })).toBeVisible()

  await expect(page.getByRole('status')).toHaveText(/You were logged out/)
  const anotherTab = await context.newPage()
  await anotherTab.goto('/boards')
  await logIn(anotherTab, email)
  await expect(anotherTab.getByRole('link', { name: 'Untitled board' })).toBeVisible()
  // The board carries on by itself.
  await expect(page.getByRole('status')).toHaveText('Saved', { timeout: 40_000 })
})
