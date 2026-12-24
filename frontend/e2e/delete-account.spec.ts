import { expect, test } from '@playwright/test'
import { logIn, PASSWORD, signUp } from './account'

test('deleting an account logs out for good', async ({ page }) => {
  const email = await signUp(page)
  await page.getByRole('button', { name: 'Account' }).click()
  await page.getByRole('button', { name: 'Delete account' }).click()
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Delete my account' }).click()
  await page.getByRole('link', { name: 'Log in' }).click()
  await logIn(page, email)
  await expect(page.getByRole('alert')).toHaveText('Wrong email or password')
})
