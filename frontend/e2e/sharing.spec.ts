import { randomUUID } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'

const PASSWORD = 'correct horse'
const saved = (page: Page) => expect(page.getByRole('status')).toHaveText('Saved')
const box = (page: Page, label: string) => page.locator('.react-flow__node', { hasText: label })

const newPage = async (browser: Browser) => (await browser.newContext()).newPage()

async function signUp(page: Page, name: string) {
  const email = `${name.toLowerCase()}-${randomUUID()}@example.com`
  await page.goto('/signup')
  await page.getByLabel('Name').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign up' }).click()
  await expect(page.getByText(`Signed in as ${name}`)).toBeVisible()
  return email
}

async function newBoard(page: Page) {
  await page.getByRole('button', { name: 'New board' }).click()
  await saved(page)
}

async function write(page: Page, text: string, x: number, y: number) {
  await page.mouse.dblclick(x, y)
  await page.keyboard.type(text)
  await page.keyboard.press('Escape')
}

test('a guest signs up, keeps their board, and logs back in', async ({ page }) => {
  await page.goto('/boards')
  await newBoard(page)
  await write(page, 'Made as a guest', 500, 300)
  await saved(page)
  const board = page.url()
  await page.getByRole('link', { name: 'Sign up' }).click()
  await page.getByLabel('Name').fill('Ada')
  const email = `ada-${randomUUID()}@example.com`
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign up' }).click()

  await expect(box(page, 'Made as a guest')).toBeVisible()
  expect(page.url()).toBe(board)
  await page.getByRole('button', { name: 'Account' }).click()
  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(page.getByRole('link', { name: 'Start a board' })).toBeVisible()

  // Following the link while logged out leads back to the board.
  await page.goto(board)
  await expect(page.getByText('Board not found')).toBeVisible()
  await page.getByRole('link', { name: 'Log in' }).click()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(box(page, 'Made as a guest')).toBeVisible()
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

  const guest = await newPage(browser)
  await guest.goto(await ada.getByLabel('Board link').inputValue())
  await saved(guest)
  await expect(guest.getByRole('toolbar')).toHaveCount(0)
  await guest.getByRole('link', { name: 'Your boards' }).click()
  guest.on('dialog', (dialog) => dialog.accept())
  await guest.getByRole('button', { name: 'Leave Untitled board' }).click()
  await expect(guest.getByText(/No boards yet/)).toBeVisible()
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
