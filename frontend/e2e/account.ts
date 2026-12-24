import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, type Browser, type Page } from '@playwright/test'

export const PASSWORD = 'correct horse'

/** A signed-out browser of its own, sharing nothing with the others. */
export const newPage = async (browser: Browser) => (await browser.newContext()).newPage()

/** The code emailed to an address. Without a mail server, the backend saves its email in this folder. */
export async function emailedCode(email: string) {
  const file = join(process.env.MAIL_FOLDER ?? '../.local/mail', `${encodeURIComponent(email)}.txt`)
  let code: string | undefined
  await expect(async () => {
    code = (await readFile(file, 'utf8')).match(/code is (\d{6})/)?.[1]
    expect(code).toBeDefined()
  }).toPass({ timeout: 10_000 })
  return code!
}

/** Signs up on the page that is already open, including the emailed code. */
export async function fillSignUp(page: Page, name: string) {
  const email = `${name.toLowerCase()}-${randomUUID()}@example.com`
  await page.getByLabel('Username').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign up' }).click()
  await page.getByLabel('Code').fill(await emailedCode(email))
  await page.getByRole('button', { name: 'Finish signing up' }).click()
  return email
}

export async function signUp(page: Page, name = 'Ada') {
  await page.goto('/signup')
  const email = await fillSignUp(page, name)
  await expect(page.getByText(`Signed in as ${name}`)).toBeVisible()
  return email
}

export async function logIn(page: Page, email: string) {
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Log in' }).click()
}
