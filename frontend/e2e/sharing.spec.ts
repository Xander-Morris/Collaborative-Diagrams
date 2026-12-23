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
