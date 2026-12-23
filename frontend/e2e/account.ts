import { randomUUID } from 'node:crypto'
import { expect, type Browser, type Page } from '@playwright/test'

export const PASSWORD = 'correct horse'

/** A signed-out browser of its own, sharing nothing with the others. */
export const newPage = async (browser: Browser) => (await browser.newContext()).newPage()

/** Fills in the sign up page that is already open. */
export async function fillSignUp(page: Page, name: string) {
  const email = `${name.toLowerCase()}-${randomUUID()}@example.com`
  await page.getByLabel('Name').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign up' }).click()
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
