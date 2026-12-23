import { expect, test, type Page, type WebSocketRoute } from '@playwright/test'

async function openSharedBoard(page: Page) {
  await page.goto('/boards')
  await page.getByRole('button', { name: 'New board' }).click()
  await expect(page.getByRole('status')).toHaveText('Saved')
  // The share dialog arrives in a later milestone, so use the API.
  const id = page.url().split('/').at(-1)
  const status = await page.evaluate(async (id) => {
    const token = document.cookie.match(/XSRF-TOKEN=([^;]+)/)![1]
    const response = await fetch(`/api/boards/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': token },
      body: JSON.stringify({ linkAccess: 'editor' })
    })
    return response.status
  }, id)
  expect(status).toBe(200)
}

const box = (page: Page, label: string) => page.locator('.react-flow__node', { hasText: label })

/** The node's position on the board, whatever the zoom. */
const transform = (page: Page, label: string) =>
  box(page, label).evaluate((node) => (node as HTMLElement).style.transform)

async function drag(page: Page, label: string, dx: number, dy: number) {
  const bounds = (await box(page, label).boundingBox())!
  await page.mouse.move(bounds.x + 20, bounds.y + 20)
  await page.mouse.down()
  await page.mouse.move(bounds.x + 20 + dx, bounds.y + 20 + dy, { steps: 5 })
  await page.mouse.up()
}

test('two people edit together, and one works offline', async ({ page: ada, browser }) => {
  await openSharedBoard(ada)
  const lin = await (await browser.newContext()).newPage()
  // Offline emulation leaves open WebSockets alone, so route Lin's through the test to cut it.
  let online = true
  let socket: WebSocketRoute | undefined
  await lin.routeWebSocket(/\/ws$/, (route) => {
    if (!online) return void route.close()
    socket = route
    route.connectToServer()
  })
  await lin.goto(ada.url())
  await expect(lin.getByRole('status')).toHaveText('Saved')

  await ada.getByRole('button', { name: 'Add service' }).click()
  await expect(box(lin, 'Service 1')).toBeVisible()

  const before = await transform(lin, 'Service 1')
  await drag(ada, 'Service 1', 200, 120)
  await expect.poll(() => transform(lin, 'Service 1')).not.toBe(before)
  expect(await transform(lin, 'Service 1')).toBe(await transform(ada, 'Service 1'))

  // Lin loses the connection. Both keep working.
  online = false
  await socket!.close()
  await expect(lin.getByRole('status')).toHaveText('Offline')
  await drag(lin, 'Service 1', 0, 150)
  await expect(lin.getByRole('status')).toHaveText('Offline, 1 unsaved change')
  await ada.getByRole('button', { name: 'Add service' }).click()
  await expect(ada.getByRole('status')).toHaveText('Saved')
  await expect(box(lin, 'Service 2')).toHaveCount(0)

  online = true
  await expect(lin.getByRole('status')).toHaveText('Saved', { timeout: 20_000 })
  await expect(box(lin, 'Service 2')).toBeVisible()
  await expect.poll(() => transform(ada, 'Service 1')).toBe(await transform(lin, 'Service 1'))

  await box(lin, 'Service 1').click()
  await lin.keyboard.press('Delete')
  await expect(box(ada, 'Service 1')).toHaveCount(0)

  await ada.reload()
  await expect(box(ada, 'Service 2')).toBeVisible()
  await expect(box(ada, 'Service 1')).toHaveCount(0)
})
