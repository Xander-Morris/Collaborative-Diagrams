import { expect, test, type Page } from '@playwright/test'
import { newPage, signUp } from './account'

async function write(page: Page, x: number, text: string) {
  await page.getByRole('button', { name: 'Text box' }).click()
  await page.locator('.react-flow__pane').click({ position: { x, y: 200 } })
  await page.keyboard.type(text)
  await page.keyboard.press('Escape')
}

test('text on a board is found, and leads to where it is', async ({ page, browser }) => {
  await signUp(page)
  await page.getByRole('button', { name: 'New board' }).click()
  await write(page, 200, 'Payment retries')
  await write(page, 600, 'Ledger')
  await expect(page.getByRole('status')).toHaveText('Saved')

  await page.getByRole('link', { name: 'Your boards' }).click()
  const box = page.getByRole('searchbox', { name: 'Search your boards' })
  // It can take a moment before new text is found.
  await expect(async () => {
    await box.fill('')
    await box.fill('retr pay')
    await expect(page.getByRole('link', { name: 'Payment retries' })).toBeVisible({ timeout: 1000 })
  }).toPass()
  await page.getByRole('link', { name: 'Payment retries' }).click()
  await expect(page.getByRole('group', { name: 'Text box: Payment retries' })).toHaveClass(/selected/)
  await expect(page.getByRole('group', { name: 'Text box: Payment retries' })).toBeInViewport()
  await expect(page.getByRole('group', { name: 'Text box: Ledger' })).not.toHaveClass(/selected/)

  const stranger = await newPage(browser)
  await signUp(stranger, 'Mallory')
  await stranger.getByRole('searchbox', { name: 'Search your boards' }).fill('payment')
  await expect(stranger.getByText('Nothing found.')).toBeVisible()
})
