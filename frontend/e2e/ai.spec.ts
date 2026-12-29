import { expect, test } from '@playwright/test'
import { signUp } from './account'

const url = process.env.API_URL ?? 'http://localhost:8080'

test('an AI draws a diagram while its owner watches', async ({ page, request }) => {
  await signUp(page)
  await page.getByRole('link', { name: 'Connect an AI' }).click()
  await page.getByRole('button', { name: 'Make a key' }).click()
  const key = await page.getByTestId('Your key').innerText()
  await expect(page.getByText('Waiting for your AI')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('key.png'), fullPage: true })

  /** What an AI app sends. */
  const use = async (name: string, args: object) => {
    const response = await request.post(`${url}/mcp`, {
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json, text/event-stream' },
      data: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }
    })
    expect(response.status()).toBe(200)
    const { result } = await response.json()
    expect(result.isError, result.content[0].text).toBeFalsy()
    return JSON.parse(result.content[0].text)
  }
  const { id } = await use('create_board', { title: 'How coffee is made' })
  // The page notices by itself.
  await expect(page.getByText('Your AI is connected')).toBeVisible()
  await page.goto(`/boards/${id}`)
  await expect(page.getByRole('status')).toHaveText('Saved')

  const drawing = use('draw_diagram', {
    board: id,
    groups: [
      { id: 'farm', label: 'On the farm', color: 'green' },
      { id: 'roastery', label: 'At the roastery', color: 'orange' }
    ],
    shapes: [
      { id: 'pick', label: 'Pick the ripe cherries', group: 'farm' },
      { id: 'wash', label: 'Wash off the fruit', group: 'farm' },
      { id: 'dry', label: 'Dry the beans in the sun for one to two weeks', group: 'farm' },
      { id: 'roast', label: 'Roast', shape: 'ellipse', color: 'red', group: 'roastery' },
      { id: 'dark', label: 'Dark enough?', shape: 'diamond', color: 'yellow', group: 'roastery' },
      { id: 'store', label: 'Warehouse', shape: 'database', color: 'blue' },
      { id: 'brew', label: 'Grind and brew', color: 'purple' },
      { id: 'note', label: 'Beans are at their best a week after roasting', shape: 'sticky' }
    ],
    connections: [
      { from: 'pick', to: 'wash' },
      { from: 'wash', to: 'dry' },
      { from: 'dry', to: 'store', label: 'shipped to' },
      { from: 'store', to: 'roast' },
      { from: 'roast', to: 'dark' },
      { from: 'dark', to: 'roast', label: 'no' },
      { from: 'dark', to: 'brew', label: 'yes' },
      { from: 'note', to: 'brew', dashed: true }
    ]
  })
  // It grows, rather than appearing at once.
  await page.getByRole('button', { name: "Follow Ada's AI" }).click()
  await expect(page.getByTestId('cursor')).toContainText("Ada's AI")
  await expect(page.locator('.react-flow__node').first()).toBeAttached()
  expect(await page.locator('.react-flow__node').count()).toBeLessThan(10)
  await page.screenshot({ path: test.info().outputPath('drawing.png') })
  await drawing
  await expect(page.locator('.react-flow__node')).toHaveCount(10)
  await expect(page.locator('.react-flow__edge')).toHaveCount(8)
  await page.getByRole('button', { name: 'Fit View' }).click()
  await expect(page.getByRole('button', { name: "Follow Ada's AI" })).toBeVisible()
  for (const node of await page.locator('.react-flow__node').all()) await expect(node).toBeInViewport({ ratio: 0.99 })
  await page.screenshot({ path: test.info().outputPath('drawn.png') })

  // Going deeper into one part makes that part larger, and keeps the rest clear of it.
  const more = await use('draw_diagram', {
    board: id,
    shapes: [
      { id: 'sort', label: 'Sort out the bad beans', group: 'farm' },
      { id: 'bag', label: 'Pack them in bags', group: 'farm' }
    ],
    connections: [
      { from: 'dry', to: 'sort' },
      { from: 'sort', to: 'bag' }
    ]
  })
  expect(more.result).toContain('Drew 2 shapes and 2 connections')
  await expect(page.locator('.react-flow__node')).toHaveCount(12)
  await page.getByRole('button', { name: 'Fit View' }).click()
  for (const node of await page.locator('.react-flow__node').all()) await expect(node).toBeInViewport({ ratio: 0.99 })
  await page.screenshot({ path: test.info().outputPath('deeper.png') })
})
