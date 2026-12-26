import { expect, test, type Locator, type Page } from '@playwright/test'
import { signUp } from './account'

const shape = (page: Page, name: string) => page.getByRole('group', { name, exact: true })
const connectors = (page: Page) => page.locator('.react-flow__edge')
const saved = (page: Page) => expect(page.getByRole('status')).toHaveText('Saved')

async function newBoard(page: Page) {
  await signUp(page)
  await page.getByRole('button', { name: 'New board' }).click()
  await saved(page)
}

async function place(page: Page, name: string, x: number, y: number) {
  await page.getByRole('button', { name: 'Shapes' }).click()
  await page.getByRole('menuitem', { name, exact: true }).click()
  await page.locator('.react-flow__pane').click({ position: { x, y }, force: true })
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 5 })
  await page.mouse.up()
}

async function middle(page: Page, name: string) {
  const { x, y, width, height } = (await shape(page, name).boundingBox())!
  return { x: x + width / 2, y: y + height / 2 }
}

test('text, shapes, and connectors can be drawn, edited, and deleted', async ({ page }) => {
  await newBoard(page)

  await page.getByRole('button', { name: 'Text box' }).click()
  await page.locator('.react-flow__pane').click({ position: { x: 200, y: 80 } })
  await page.keyboard.type('Plan')
  await page.keyboard.press('Escape')
  await expect(shape(page, 'Text box: Plan')).toBeVisible()

  await place(page, 'Diamond', 300, 300)
  await expect(shape(page, 'Diamond')).toHaveClass(/selected/)
  await page.keyboard.press('Enter')
  await page.keyboard.type('Ready?')
  await page.locator('.react-flow__pane').click({ position: { x: 800, y: 80 } })
  await expect(shape(page, 'Diamond: Ready?')).toBeVisible()

  // On top of the diamond, which a click would otherwise select.
  await place(page, 'Ellipse', 300, 300)
  await expect(shape(page, 'Ellipse')).toBeVisible()
  await drag(page, await middle(page, 'Ellipse'), { x: 700, y: 450 })
  await saved(page)

  await page.getByRole('button', { name: 'Connectors' }).click()
  await page.getByRole('menuitem', { name: 'Dashed arrow' }).click()
  await drag(page, await middle(page, 'Diamond: Ready?'), await middle(page, 'Ellipse'))
  await expect(connectors(page)).toHaveCount(1)
  // The same connector again changes nothing.
  await drag(page, await middle(page, 'Diamond: Ready?'), await middle(page, 'Ellipse'))
  await expect(connectors(page)).toHaveCount(1)
  await page.keyboard.press('v')

  const from = await middle(page, 'Diamond: Ready?')
  const to = await middle(page, 'Ellipse')
  await page.mouse.dblclick((from.x + to.x) / 2, (from.y + to.y) / 2)
  await page.keyboard.type('yes')
  await page.keyboard.press('Escape')
  await expect(page.getByText('yes', { exact: true })).toBeVisible()

  await saved(page)
  await page.reload()
  await expect(shape(page, 'Text box: Plan')).toBeVisible()
  await expect(connectors(page)).toHaveCount(1)
  await expect(page.getByText('yes', { exact: true })).toBeVisible()

  await shape(page, 'Ellipse').click()
  await page.keyboard.press('Delete')
  await expect(shape(page, 'Ellipse')).toHaveCount(0)
  await expect(connectors(page)).toHaveCount(0)
  await saved(page)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('every shape in the menu is accepted by the server', async ({ page }) => {
  await newBoard(page)
  await page.getByRole('button', { name: 'Shapes' }).click()
  await expect(page.getByRole('menuitem').first()).toBeVisible()
  const names = await page
    .getByRole('menuitem')
    .evaluateAll((items) => items.map((item) => item.childNodes[1].textContent!))
  await page.keyboard.press('Escape')
  expect(names).toHaveLength(8)
  for (const [index, name] of names.entries()) {
    await place(page, name, 250 + (index % 4) * 220, 150 + Math.floor(index / 4) * 200)
  }
  await saved(page)
  await page.reload()
  for (const name of names) await expect(shape(page, name)).toBeVisible()
})

test('resizing from the top left is one saved change, and stays put after a reload', async ({ page }) => {
  await newBoard(page)
  let submitted = 0
  page.on('websocket', (socket) =>
    socket.on('framesent', ({ payload }) => {
      if (String(payload).includes('"submit"')) submitted++
    })
  )
  await page.reload()
  await saved(page)
  await place(page, 'Rectangle', 400, 300)
  await saved(page)
  const before = (await shape(page, 'Rectangle').boundingBox())!
  await drag(page, before, { x: before.x - 60, y: before.y - 40 })
  await saved(page)
  expect(submitted).toBe(2) // The shape, then the resize.

  await page.reload()
  const after = (await shape(page, 'Rectangle').boundingBox())!
  expect(after.width).toBeCloseTo(before.width + 60, 0)
  expect(after.height).toBeCloseTo(before.height + 40, 0)
  expect(after.x + after.width).toBeCloseTo(before.x + before.width, 0)
})

test('a text box left empty is removed', async ({ page }) => {
  await newBoard(page)
  await page.keyboard.press('t')
  await page.locator('.react-flow__pane').click({ position: { x: 300, y: 200 } })
  await expect(page.getByRole('textbox', { name: 'Text' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('.react-flow__node')).toHaveCount(0)
})

/** Drags a toolbar button or menu item to a point on the screen. */
async function dragOut(page: Page, item: Locator, to: { x: number; y: number }) {
  await expect(item).toBeVisible()
  const { x, y, width, height } = (await item.boundingBox())!
  await drag(page, { x: x + width / 2, y: y + height / 2 }, to)
}

test('text boxes and shapes can be dragged in from the toolbar and moved', async ({ page }) => {
  await newBoard(page)
  await dragOut(page, page.getByRole('button', { name: 'Text box' }), { x: 400, y: 200 })
  await expect(page.getByRole('textbox', { name: 'Text' })).toBeFocused()
  await page.keyboard.type('Dropped')
  await page.keyboard.press('Escape')
  const text = await middle(page, 'Text box: Dropped')
  expect(text.x).toBeCloseTo(400, 0)
  expect(text.y).toBeCloseTo(200, 0)

  await page.getByRole('button', { name: 'Shapes' }).click()
  await dragOut(page, page.getByRole('menuitem', { name: 'Diamond' }), { x: 500, y: 400 })
  await expect(page.getByRole('menuitem')).toHaveCount(0)
  await expect(page.getByTestId('tool-ghost')).toHaveCount(0)
  const dropped = await middle(page, 'Diamond')
  expect(dropped.x).toBeCloseTo(500, 0)
  expect(dropped.y).toBeCloseTo(400, 0)
  await page.keyboard.press('Enter')
  await page.keyboard.type('Go')
  await page.keyboard.press('Escape')

  await drag(page, dropped, { x: 700, y: 450 })
  const moved = await middle(page, 'Diamond: Go')
  expect(moved.x).toBeGreaterThan(dropped.x + 100)
  await saved(page)
  await page.reload()
  await expect(shape(page, 'Diamond: Go')).toBeVisible()
  expect((await middle(page, 'Diamond: Go')).x).toBeCloseTo(moved.x, 0)
})

test('a drag from the toolbar can be cancelled', async ({ page }) => {
  await newBoard(page)
  const button = page.getByRole('button', { name: 'Text box' })
  await dragOut(page, button, { x: 400, y: 20 }) // The header.
  await expect(page.locator('.react-flow__node')).toHaveCount(0)

  await button.hover()
  await page.mouse.down()
  await page.mouse.move(400, 300, { steps: 5 })
  await expect(page.getByTestId('tool-ghost')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('tool-ghost')).toHaveCount(0)
  await page.mouse.up()
  await expect(page.locator('.react-flow__node')).toHaveCount(0)
})

test('a connector dragged onto a shape starts there', async ({ page }) => {
  await newBoard(page)
  await place(page, 'Rectangle', 300, 200)
  await place(page, 'Ellipse', 700, 400)
  await page.getByRole('button', { name: 'Connectors' }).click()
  await dragOut(page, page.getByRole('menuitem', { name: 'Dashed arrow' }), await middle(page, 'Rectangle'))
  await shape(page, 'Ellipse').click()
  await expect(connectors(page)).toHaveCount(1)
  await saved(page)
})

test('double-clicking empty canvas starts a text box there', async ({ page }) => {
  await newBoard(page)
  await page.mouse.dblclick(500, 300)
  await expect(page.getByRole('textbox', { name: 'Text' })).toBeFocused()
  await page.keyboard.type('Hello')
  await page.keyboard.press('Escape')
  const box = (await shape(page, 'Text box: Hello').boundingBox())!
  expect(box.x).toBeCloseTo(500, 0)

  // On a shape, a double-click edits it instead.
  await page.mouse.dblclick(box.x + 20, box.y + box.height / 2)
  await page.keyboard.type('Changed')
  await page.keyboard.press('Escape')
  await expect(shape(page, 'Text box: Changed')).toBeVisible()
  await expect(page.locator('.react-flow__node')).toHaveCount(1)
})

test('one toolbar menu replaces the other, by mouse and by keyboard', async ({ page }) => {
  await newBoard(page)
  const items = page.getByRole('menuitem')
  await page.getByRole('button', { name: 'Shapes' }).click()
  await expect(items).toHaveCount(8)
  await page.getByRole('button', { name: 'Connectors' }).click()
  await expect(items).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(items).toHaveCount(0)
  await page.getByRole('button', { name: 'Connectors' }).focus()
  await page.keyboard.press('Enter')
  await expect(items).toHaveCount(2)
})

test('selected words are formatted, and look the same after reloading', async ({ page }) => {
  await newBoard(page)
  await page.mouse.dblclick(500, 400)
  await page.keyboard.type('Big plan')
  await page.keyboard.press('Enter')
  await page.keyboard.type('some words')
  await page.keyboard.press('Control+Shift+ArrowLeft')
  await page.getByRole('button', { name: 'Bold' }).click()
  await page.getByRole('button', { name: 'Highlight' }).click()
  await page.getByRole('button', { name: 'Yellow' }).click()
  await page.getByRole('textbox', { name: 'Font size' }).fill('40')
  await page.keyboard.press('Enter')
  // Right after the focus comes back, the editor can put the cursor back where it was.
  await expect(async () => {
    await page.keyboard.press('Control+Home')
    await page.waitForTimeout(100)
    expect(await page.evaluate(() => window.getSelection()!.isCollapsed)).toBe(true)
  }).toPass()
  await page.getByRole('button', { name: 'Text style' }).click()
  await page.getByRole('button', { name: 'Heading 1' }).click()
  await page.keyboard.type('A ')
  await page.keyboard.press('Escape')

  const check = async () => {
    await expect(page.getByText('A Big plan', { exact: true })).toHaveCSS('font-size', '32px')
    const words = page.getByText('words', { exact: true })
    await expect(words).toHaveCSS('font-size', '40px')
    await expect(words).toHaveCSS('font-weight', '700')
    await expect(words.locator('..')).toHaveCSS('background-color', /rgb\((255, 225, 77|125, 100, 0)\)/)
    await expect(page.getByText('some words', { exact: true })).toHaveCSS('font-size', '14px')
  }
  await check()
  await saved(page)
  await page.reload()
  await check()
})

test('formatting a whole text box makes room for it, and is undone in one step', async ({ page }) => {
  await newBoard(page)
  await page.mouse.dblclick(500, 400)
  await page.keyboard.type('Several words that wrap')
  await page.keyboard.press('Escape')
  const box = shape(page, 'Text box: Several words that wrap')
  const before = (await box.boundingBox())!
  await page.getByRole('button', { name: 'Text style' }).click()
  await page.getByRole('button', { name: 'Heading 1' }).click()
  await expect.poll(async () => (await box.boundingBox())!.height).toBeGreaterThan(before.height + 60)
  const text = (await box.locator('[data-text]').boundingBox())!
  expect((await box.boundingBox())!.height).toBeCloseTo(text.height, 0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await box.boundingBox())!.height).toBeCloseTo(before.height, 0)
  await saved(page)
})
