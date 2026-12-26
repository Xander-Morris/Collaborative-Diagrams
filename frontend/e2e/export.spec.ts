import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { signUp } from './account'

test('a board downloads as PNG, SVG, and PDF', async ({ page }) => {
  await signUp(page)
  await page.getByRole('button', { name: 'New board' }).click()
  const status = page.getByRole('status')
  await expect(status).toHaveText('Saved')
  await page.getByRole('button', { name: 'Export' }).click()
  await expect(page.getByText('There is nothing on this board yet.')).toBeVisible()
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Text box' }).click()
  await page.locator('.react-flow__pane').click({ position: { x: 200, y: 200 } })
  await page.keyboard.type('Plan')
  await page.keyboard.press('Escape')
  await expect(status).toHaveText('Saved')

  await page.getByRole('button', { name: 'Export' }).click()
  const starts = { PNG: '\x89PNG', SVG: '<svg', PDF: '%PDF' }
  for (const [name, start] of Object.entries(starts)) {
    const downloading = page.waitForEvent('download')
    await page.getByRole('button', { name, exact: true }).click()
    const download = await downloading
    expect(download.suggestedFilename()).toMatch(new RegExp(`\\.${name.toLowerCase()}$`))
    const file = await readFile(await download.path(), 'latin1')
    expect(file.startsWith(start)).toBe(true)
    if (name === 'SVG') expect(file).toContain('>Plan</tspan>')
    await expect(page.getByText(`Your ${name} is ready.`)).toBeVisible()
  }
})
