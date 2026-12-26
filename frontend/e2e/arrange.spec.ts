import { expect, test, type Page } from '@playwright/test'
import { signUp } from './account'

const shape = (page: Page, name: string) => page.getByRole('group', { name, exact: true })
const shapes = (page: Page) => page.locator('.react-flow__node')
const saved = (page: Page) => expect(page.getByRole('status')).toHaveText('Saved')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function newBoard(page: Page) {
  await signUp(page)
  await button(page, 'New board').click()
  await saved(page)
}

async function sticky(page: Page, text: string, x: number, y: number) {
  await page.keyboard.press('n')
  await page.locator('.react-flow__pane').click({ position: { x, y }, force: true })
  await page.keyboard.type(text)
  await page.keyboard.press('Escape')
  await expect(shape(page, `Sticky note: ${text}`)).toBeVisible()
}

test('drawing can be undone and redone, by keyboard and by button', async ({ page }) => {
  await newBoard(page)
  await expect(button(page, 'Undo')).toBeDisabled()
  await sticky(page, 'Idea', 400, 300)
  await page.keyboard.press('Delete')
  await expect(shapes(page)).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(shape(page, 'Sticky note: Idea')).toBeVisible()
  // Placing the note and typing in it are one step.
  await button(page, 'Undo').click()
  await expect(shapes(page)).toHaveCount(0)
  await expect(button(page, 'Undo')).toBeDisabled()
  await page.keyboard.press('Control+Shift+z')
  await expect(shape(page, 'Sticky note: Idea')).toBeVisible()
  await saved(page)
  await page.reload()
  await expect(shape(page, 'Sticky note: Idea')).toBeVisible()
})

test('shapes are copied to another board with the real clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await newBoard(page)
  await sticky(page, 'Take me', 400, 300)
  await page.keyboard.press('Control+c')
  await page.mouse.move(800, 400)
  await page.keyboard.press('Control+v')
  await expect(shapes(page)).toHaveCount(2)
  await page.keyboard.press('Control+x')
  await expect(shapes(page)).toHaveCount(1)
  await saved(page)

  await page.goto('/boards')
  await button(page, 'New board').click()
  await saved(page)
  await page.keyboard.press('Control+v')
  await expect(shape(page, 'Sticky note: Take me')).toBeVisible()
  await saved(page)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('the bar by the selection colours, duplicates, and restacks', async ({ page }) => {
  await newBoard(page)
  await sticky(page, 'Under', 400, 300)
  const bar = page.getByRole('toolbar', { name: 'Selection' })
  const box = (await bar.boundingBox())!
  const note = (await shape(page, 'Sticky note: Under').boundingBox())!
  expect(box.y + box.height).toBeCloseTo(note.y - 16, 0)
  expect(box.x + box.width / 2).toBeCloseTo(note.x + note.width / 2, 0)

  await button(page, 'Color').click()
  await button(page, 'Green').click()
  await expect(page.locator('.react-flow__node [data-color="green"]')).toHaveCount(1)
  await button(page, 'Duplicate').click()
  await expect(shapes(page)).toHaveCount(2)
  const newest = await shapes(page).last().getAttribute('data-id')
  await button(page, 'Send to back').click()
  await expect(shapes(page).first()).toHaveAttribute('data-id', newest!)
  await saved(page)
  await page.reload()
  await expect(page.locator('.react-flow__node [data-color="green"]')).toHaveCount(2)
  await expect(shapes(page).first()).toHaveAttribute('data-id', newest!)

  // A note at the top edge has its bars below, and one at the side keeps them on the screen.
  await sticky(page, 'Corner', 1250, 60)
  const corner = (await shape(page, 'Sticky note: Corner').boundingBox())!
  const text = page.getByRole('toolbar', { name: 'Text' })
  const moved = (await text.boundingBox())!
  expect(moved.y).toBeCloseTo(corner.y + corner.height + 16, 0)
  expect(moved.x + moved.width).toBeLessThanOrEqual(1280)
  expect((await bar.boundingBox())!.y).toBeGreaterThan(moved.y + moved.height)
})

test('an earlier version can be looked at and restored', async ({ page }) => {
  await newBoard(page)
  await sticky(page, 'First', 400, 300)
  await saved(page)
  await button(page, 'History').click()
  const panel = page.getByRole('complementary', { name: 'History' })
  const version = panel.getByRole('button', { name: /edit/ })
  await version.click()
  await expect(button(page, 'Restore this version')).toBeEnabled()
  await button(page, 'Close history').click()

  await shape(page, 'Sticky note: First').click()
  await page.keyboard.press('Delete')
  await expect(shapes(page)).toHaveCount(0)
  await saved(page)
  await button(page, 'History').click()
  // Edits minutes apart share a version, so ask for the one from before the deletion.
  await page.route('**/versions', (route) =>
    route.fulfill({
      json: { items: [{ seq: 2, savedAt: new Date().toISOString(), edits: 2, people: [] }], nextBefore: null }
    })
  )
  await button(page, 'Close history').click()
  await button(page, 'History').click()
  await expect(version).toHaveText(/2 edits/)
  await version.click()
  await expect(shape(page, 'Sticky note: First')).toBeVisible()
  await button(page, 'Restore this version').click()
  await expect(shape(page, 'Sticky note: First')).toBeVisible()
  await saved(page)
  await page.reload()
  await expect(shape(page, 'Sticky note: First')).toBeVisible()
})
