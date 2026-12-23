import { expect, test } from '@playwright/test'
import { fillSignUp, newPage, signUp } from './account'

test('a visitor signs up and manages a board', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Sign up' }).click()
  await fillSignUp(page, 'Ada')
  await expect(page.getByText('Signed in as Ada')).toBeVisible()

  await page.getByRole('button', { name: 'New board' }).click()
  await expect(page.getByRole('heading', { name: 'Untitled board' })).toBeVisible()

  await page.getByRole('link', { name: 'Your boards' }).click()
  await page.getByRole('button', { name: 'Rename Untitled board' }).click()
  await page.getByRole('textbox', { name: 'Board title' }).fill('Checkout')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('link', { name: 'Checkout' })).toBeVisible()

  // The session and the rename both survive a reload.
  await page.reload()
  await expect(page.getByRole('link', { name: 'Checkout' })).toBeVisible()

  page.on('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Delete Checkout' }).click()
  await expect(page.getByText(/No boards yet/)).toBeVisible()
})

test("someone else's private board looks missing", async ({ page, browser }) => {
  await signUp(page)
  await page.getByRole('button', { name: 'New board' }).click()
  await expect(page.getByRole('heading', { name: 'Untitled board' })).toBeVisible()

  const stranger = await newPage(browser)
  await signUp(stranger, 'Mallory')
  await stranger.goto(page.url())
  await expect(stranger.getByText('Board not found')).toBeVisible()
})
