import { expect, test, type Page, type WebSocketRoute } from '@playwright/test'
import { newPage, signUp } from './account'

async function openSharedBoard(page: Page) {
  await signUp(page)
  await page.getByRole('button', { name: 'New board' }).click()
  await expect(page.getByRole('status')).toHaveText('Saved')
  await page.getByRole('button', { name: 'Share' }).click()
  await page.getByLabel('Anyone with the link').selectOption('editor')
  await expect(page.getByText('People who open the link join')).toBeVisible()
  await page.keyboard.press('Escape')
}

const box = (page: Page, label: string) => page.locator('.react-flow__node', { hasText: label })

/** The node's position on the board, whatever the zoom. */
const transform = (page: Page, label: string) =>
  box(page, label).evaluate((node) => (node as HTMLElement).style.transform)

async function draw(page: Page, label: string, x: number) {
  await page.keyboard.press('r')
  await page.locator('.react-flow__pane').click({ position: { x, y: 120 } })
  await page.keyboard.press('Enter')
  await page.keyboard.type(label)
  await page.keyboard.press('Escape')
}

async function drag(page: Page, label: string, dx: number, dy: number) {
  const bounds = (await box(page, label).boundingBox())!
  await page.mouse.move(bounds.x + 20, bounds.y + 20)
  await page.mouse.down()
  await page.mouse.move(bounds.x + 20 + dx, bounds.y + 20 + dy, { steps: 5 })
  await page.mouse.up()
}

test('two people edit together, and one works offline', async ({ page: ada, browser }) => {
  await openSharedBoard(ada)
  const lin = await newPage(browser)
  await signUp(lin, 'Lin')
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

  await draw(ada, 'Service 1', 300)
  await expect(box(lin, 'Service 1')).toBeVisible()

  const before = await transform(ada, 'Service 1')
  await drag(ada, 'Service 1', 200, 120)
  const after = await transform(ada, 'Service 1')
  expect(after).not.toBe(before)
  // Lin sees it on the way there too, so wait for where it ends up.
  await expect.poll(() => transform(lin, 'Service 1')).toBe(after)

  // Lin loses the connection. Both keep working.
  online = false
  await socket!.close()
  await expect(lin.getByRole('status')).toHaveText('Offline')
  await drag(lin, 'Service 1', 0, 150)
  await expect(lin.getByRole('status')).toHaveText('Offline, 1 unsaved change')
  await draw(ada, 'Service 2', 800)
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

test('three people draw at once and end with the same board', async ({ page: ada, browser }) => {
  await openSharedBoard(ada)
  const people = [ada]
  for (const name of ['Lin', 'Sam']) {
    const page = await newPage(browser)
    await signUp(page, name)
    await page.goto(ada.url())
    await expect(page.getByRole('status')).toHaveText('Saved')
    people.push(page)
  }
  await expect(ada.getByRole('list', { name: 'Also here' }).getByRole('listitem')).toHaveCount(2)
  await draw(ada, 'Shared', 600)
  for (const page of people) await expect(box(page, 'Shared')).toBeVisible()

  // Everyone adds a shape and pulls the shared one somewhere else, all at the same time.
  await Promise.all(
    people.map(async (page, index) => {
      await draw(page, `Mine ${index}`, 250 + index * 200)
      await drag(page, 'Shared', index * 60 - 60, 150 + index * 60)
    })
  )
  const layout = (page: Page) =>
    page
      .locator('.react-flow__node')
      .evaluateAll((nodes) => nodes.map((node) => `${node.textContent} ${(node as HTMLElement).style.transform}`))
  for (const page of people) {
    await expect(page.getByRole('status')).toHaveText('Saved')
    await expect(page.locator('.react-flow__node')).toHaveCount(4)
  }
  for (const page of people) await expect.poll(() => layout(page)).toEqual(await layout(ada))

  // And that is what was stored.
  const seen = await layout(ada)
  await ada.reload()
  await expect.poll(() => layout(ada)).toEqual(seen)
})
