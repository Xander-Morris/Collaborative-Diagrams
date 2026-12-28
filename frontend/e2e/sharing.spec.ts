import { expect, test, type Page } from '@playwright/test'
import { fillSignUp, logIn, newPage, signUp } from './account'

const saved = (page: Page) => expect(page.getByRole('status')).toHaveText('Saved')
const box = (page: Page, label: string) => page.locator('.react-flow__node', { hasText: label })

async function newBoard(page: Page) {
  await page.getByRole('button', { name: 'New board' }).click()
  await saved(page)
}

async function write(page: Page, text: string, x: number, y: number) {
  await page.mouse.dblclick(x, y)
  await page.keyboard.type(text)
  await page.keyboard.press('Escape')
}

test('someone who follows a link while logged out logs in and lands on the board', async ({ page }) => {
  const email = await signUp(page)
  await newBoard(page)
  await write(page, 'Plan', 500, 300)
  await saved(page)
  const board = page.url()
  await page.getByRole('button', { name: 'Account' }).click()
  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(page.getByRole('link', { name: 'Sign up' })).toBeVisible()

  await page.goto(board)
  await logIn(page, email)
  await expect(box(page, 'Plan')).toBeVisible()
  expect(page.url()).toBe(board)
})

test('an invited person edits live, until their access changes', async ({ page: ada, browser }) => {
  const lin = await newPage(browser)
  await signUp(ada, 'Ada')
  const linsEmail = await signUp(lin, 'Lin')
  await newBoard(ada)

  await ada.getByRole('button', { name: 'Share' }).click()
  await ada.getByLabel('Email to invite').fill('nobody@example.com')
  await ada.getByRole('button', { name: 'Invite' }).click()
  await expect(ada.getByRole('alert')).toContainText('Nobody has signed up with that email')
  await ada.getByLabel('Email to invite').fill(linsEmail)
  await ada.getByRole('button', { name: 'Invite' }).click()
  await expect(ada.getByRole('list', { name: 'People on this board' })).toContainText('Lin')
  await ada.screenshot({ path: test.info().outputPath('share.png') })
  await ada.keyboard.press('Escape')

  await lin.reload()
  await lin.getByRole('link', { name: 'Untitled board' }).click()
  await saved(lin)
  await write(lin, 'From Lin', 400, 200)
  await expect(box(ada, 'From Lin')).toBeVisible()
  await write(ada, 'From Ada', 400, 400)
  await expect(box(lin, 'From Ada')).toBeVisible()

  await ada.getByRole('button', { name: 'Share' }).click()
  await ada.getByLabel('Role for Lin').selectOption('viewer')
  await expect(lin.getByRole('toolbar')).toHaveCount(0)
  await saved(lin)
  await lin.mouse.dblclick(700, 500)
  await expect(lin.locator('.react-flow__node')).toHaveCount(2)

  await ada.getByRole('button', { name: 'Remove Lin' }).click()
  await expect(lin.getByRole('status')).toContainText('no longer have access')
})

test('people who open a shared link join the board, and can leave', async ({ page: ada, browser }) => {
  await signUp(ada, 'Ada')
  await newBoard(ada)
  await ada.getByRole('button', { name: 'Share' }).click()
  await ada.getByLabel('Anyone with the link').selectOption('viewer')
  await expect(ada.getByText('People who open the link join')).toBeVisible()

  const lin = await newPage(browser)
  await lin.goto(await ada.getByLabel('Board link').inputValue())
  await lin.getByRole('link', { name: 'Sign up' }).click()
  await fillSignUp(lin, 'Lin')
  await saved(lin)
  await expect(lin.getByRole('toolbar')).toHaveCount(0)
  await lin.getByRole('link', { name: 'Your boards' }).click()
  lin.on('dialog', (dialog) => dialog.accept())
  await lin.getByRole('button', { name: 'Leave Untitled board' }).click()
  await expect(lin.getByText(/No boards yet/)).toBeVisible()
})

test('renaming and describing an open board reaches everyone on it', async ({ page: ada, browser }) => {
  const lin = await newPage(browser)
  await signUp(ada, 'Ada')
  await signUp(lin, 'Lin')
  await newBoard(ada)
  await ada.getByRole('button', { name: 'Share' }).click()
  await ada.getByLabel('Anyone with the link').selectOption('viewer')
  await expect(ada.getByText('People who open the link join the board')).toBeVisible()
  await ada.keyboard.press('Escape')
  await lin.goto(ada.url())
  await saved(lin)

  const title = ada.getByRole('textbox', { name: 'Board title' })
  await ada.getByRole('button', { name: 'Untitled board' }).click()
  await title.fill('Not this')
  await ada.keyboard.press('Escape')
  await expect(ada.getByRole('heading', { name: 'Untitled board' })).toBeVisible()
  await ada.getByRole('button', { name: 'Untitled board' }).click()
  await title.fill('Roadmap')
  await ada.screenshot({ path: test.info().outputPath('renaming.png') })
  await ada.keyboard.press('Enter')
  await expect(lin.getByRole('heading', { name: 'Roadmap' })).toBeVisible()
  // All of it, not cut short.
  const shown = ada.getByRole('button', { name: 'Roadmap' })
  expect(await shown.evaluate((button) => button.scrollWidth <= button.clientWidth)).toBe(true)

  await ada.getByRole('button', { name: 'Board details' }).click()
  await ada.getByLabel('Description').fill('What we ship next, and why.')
  await ada.screenshot({ path: test.info().outputPath('details.png') })
  await ada.getByRole('button', { name: 'Save' }).click()
  await lin.getByRole('button', { name: 'Board details' }).click()
  await expect(lin.getByText('What we ship next, and why.')).toBeVisible()
})

test("people see each other's pointers, and shapes move as they are dragged", async ({ page: ada, browser }) => {
  await signUp(ada, 'Ada')
  await newBoard(ada)
  await ada.getByRole('button', { name: 'Share' }).click()
  await ada.getByLabel('Anyone with the link').selectOption('editor')
  await expect(ada.getByText('People who open the link join')).toBeVisible()
  await ada.keyboard.press('Escape')
  await write(ada, 'Moving', 400, 200)

  const lin = await newPage(browser)
  await signUp(lin, 'Lin')
  await lin.goto(ada.url())
  await expect(lin.getByRole('list', { name: 'Also here' })).toContainText('Ada')
  await expect(ada.getByRole('list', { name: 'Also here' })).toContainText('Lin')

  // Still held down, so nothing has been saved.
  const before = (await box(lin, 'Moving').boundingBox())!
  await ada.mouse.move(before.x + 20, before.y + 20)
  await ada.mouse.down()
  await ada.mouse.move(before.x + 220, before.y + 170, { steps: 10 })
  await expect.poll(async () => (await box(lin, 'Moving').boundingBox())!.x).toBeGreaterThan(before.x + 100)
  await expect(lin.getByTestId('cursor')).toContainText('Ada')
  await lin.screenshot({ path: test.info().outputPath('live.png') })
  await ada.mouse.up()
  await saved(ada)
  const x = (await box(ada, 'Moving').boundingBox())!.x
  await expect.poll(async () => (await box(lin, 'Moving').boundingBox())!.x).toBeCloseTo(x, 0)

  await ada.close()
  await expect(lin.getByTestId('cursor')).toHaveCount(0)
  await expect(lin.getByRole('list', { name: 'Also here' })).toHaveCount(0)
})
