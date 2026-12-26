import { randomUUID } from 'node:crypto'
import { expect, type Browser, type Page } from '@playwright/test'

/** A signed-out browser of its own, sharing nothing with the others. */
export const newPage = async (browser: Browser) => (await browser.newContext()).newPage()

/** Fills in scripts/fake-login.mjs, which stands in for Google and GitHub. */
async function approve(page: Page, name: string, email: string) {
  await page.getByLabel('Name').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Continue' }).click()
}

/** Signs up on the page that is already open. */
export async function fillSignUp(page: Page, name: string) {
  const email = `${name.toLowerCase()}-${randomUUID()}@example.com`
  await page.getByRole('link', { name: 'Sign up with Google' }).click()
  await approve(page, name, email)
  return email
}

export async function signUp(page: Page, name = 'Ada') {
  await page.goto('/signup')
  const email = await fillSignUp(page, name)
  await expect(page.getByText(`Signed in as ${name}`)).toBeVisible()
  return email
}

/** Logs in on the page that is already open. */
export async function logIn(page: Page, email: string, provider: 'Google' | 'GitHub' = 'Google') {
  await page.getByRole('link', { name: `Log in with ${provider}` }).click()
  await approve(page, 'Ada', email)
}
