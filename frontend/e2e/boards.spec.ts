import { expect, test } from '@playwright/test'

test('a visitor starts as a guest and manages a board', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Start a board' }).click()
  await expect(page.getByText(/Signed in as Guest \d+/)).toBeVisible()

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
  await page.goto('/boards')
  await page.getByRole('button', { name: 'New board' }).click()
  await expect(page.getByRole('heading', { name: 'Untitled board' })).toBeVisible()

  const stranger = await (await browser.newContext()).newPage()
  await stranger.goto(page.url())
  await expect(stranger.getByText('Board not found')).toBeVisible()
})
