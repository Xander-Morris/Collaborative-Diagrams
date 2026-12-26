import { expect, test } from '@playwright/test'
import { emailedCode, newPage, signUp } from './account'

test('a forgotten password can be replaced, which logs out other browsers', async ({ page, context, browser }) => {
  const email = await signUp(page)
  await page.getByRole('button', { name: 'New board' }).click()
  await expect(page.getByRole('status')).toHaveText('Saved')
  const elsewhere = await newPage(browser)
  await elsewhere.goto('/login')
  await elsewhere.getByRole('link', { name: 'Forgot your password?' }).click()
  // The login page has an email field too, which this could otherwise fill in before the page changes.
  await expect(elsewhere.getByText('We will email you a code')).toBeVisible()
  await elsewhere.getByLabel('Email').fill(email)
  await elsewhere.getByRole('button', { name: 'Send a code' }).click()
  // The sign-up code is in the same file until this one replaces it.
  await expect(elsewhere.getByLabel('Code')).toBeVisible()
  await elsewhere.getByLabel('Code').fill(await emailedCode(email))
  await elsewhere.getByLabel('New password').fill('new password')
  await elsewhere.getByRole('button', { name: 'Change password' }).click()
  await expect(elsewhere.getByText('Signed in as Ada')).toBeVisible()

  await expect(page.getByRole('status')).toHaveText(/You were logged out/)
  const anotherTab = await context.newPage()
  await anotherTab.goto('/boards')
  await anotherTab.getByLabel('Email').fill(email)
  await anotherTab.getByLabel('Password').fill('new password')
  await anotherTab.getByRole('button', { name: 'Log in' }).click()
  // The board carries on by itself.
  await expect(page.getByRole('status')).toHaveText('Saved', { timeout: 40_000 })
})
