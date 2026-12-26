import { expect, test } from '@playwright/test'
import { logIn, signUp } from './account'

test('deleting an account is for good', async ({ page }) => {
  const email = await signUp(page)
  await page.getByRole('button', { name: 'New board' }).click()
  await expect(page.getByRole('status')).toHaveText('Saved')
  await page.getByRole('button', { name: 'Account' }).click()
  await page.getByRole('button', { name: 'Delete account' }).click()
  await page.getByRole('button', { name: 'Delete my account' }).click()
  await page.getByRole('link', { name: 'Log in' }).click()
  // The same person at Google gets a new account, with nothing in it.
  await logIn(page, email)
  await expect(page.getByText(/No boards yet/)).toBeVisible()
})
