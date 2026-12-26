import { expect, test, type Page } from '@playwright/test'
import { newPage, signUp } from './account'

/** Two frames, red then blue. */
const GIF =
  'R0lGODlhAgACAIAAAP8AAAAA/yH/C05FVFNDQVBFMi4wAwEAAAAh+QQACgAAACwAAAAAAgACAAACAoRRACH5BAAKAAAALAAAAAACAAIAAAICjF8AOw=='

/** Records a real video in the browser, so that nothing has to be downloaded. */
const recordVideo = (page: Page) =>
  page.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 320, height: 180 })
    const context = canvas.getContext('2d')!
    const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: 'video/webm' })
    const parts: Blob[] = []
    recorder.ondataavailable = ({ data }) => parts.push(data)
    recorder.start()
    for (let i = 0; i < 30; i++) {
      context.fillStyle = `hsl(${i * 12} 80% 50%)`
      context.fillRect(0, 0, 320, 180)
      await new Promise((resolve) => setTimeout(resolve, 33))
    }
    await new Promise((resolve) => {
      recorder.onstop = resolve
      recorder.stop()
    })
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer())
    return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
  })

/** Playwright can't put files on the clipboard, so this sends the event that pasting them would. */
const pasteFile = (page: Page, base64: string, name: string, type: string) =>
  page.evaluate(
    ([base64, name, type]) => {
      const clipboardData = new DataTransfer()
      const bytes = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0))
      clipboardData.items.add(new File([bytes], name, { type }))
      document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    },
    [base64, name, type]
  )

test('pasted GIFs and videos show up for everyone on the board, and videos play', async ({ page, browser }) => {
  await signUp(page)
  await page.getByRole('button', { name: 'New board' }).click()
  await expect(page.getByRole('status')).toHaveText('Saved')

  await pasteFile(page, GIF, 'cat.gif', 'image/gif')
  const image = page.getByRole('group', { name: 'Image' })
  await expect(image).toBeVisible()
  await image.click()
  await page.keyboard.press('Control+C')

  await page.mouse.move(300, 200)
  await pasteFile(page, await recordVideo(page), 'film.webm', 'video/webm')
  await expect(page.getByRole('group', { name: 'Video' })).toBeVisible()

  await page.getByRole('button', { name: 'Share' }).click()
  await page.getByLabel('Anyone with the link').selectOption({ label: 'Can view' })
  await expect(page.getByLabel('Anyone with the link')).toHaveValue('viewer')

  const other = await newPage(browser)
  await signUp(other, 'Lin')
  await other.goto(page.url())
  const picture = other.getByRole('group', { name: 'Image' }).locator('img')
  await expect(picture).toHaveJSProperty('naturalWidth', 2)
  const video = other.locator('video')
  await expect(video).toHaveJSProperty('videoWidth', 320)
  await other.getByRole('button', { name: 'Play video' }).click()
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0)
})

test('a pasted YouTube link becomes a player that can still be moved and resized', async ({ page }) => {
  // A stand-in for YouTube, which swallows the pointer like the real player.
  await page.route(/ytimg\.com/, (route) =>
    route.fulfill({ contentType: 'image/gif', body: Buffer.from(GIF, 'base64') })
  )
  await page.route(/youtube-nocookie\.com/, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<button style="width:100%;height:100vh">Player</button>' })
  )
  await signUp(page)
  await page.getByRole('button', { name: 'New board' }).click()
  await expect(page.getByRole('status')).toHaveText('Saved')
  await page.evaluate(() => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', 'https://youtu.be/dQw4w9WgXcQ')
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  const video = page.getByRole('group', { name: 'Video' })
  await page.getByRole('button', { name: 'Play video' }).click()
  await page.frameLocator('iframe').getByRole('button', { name: 'Player' }).click()

  const drag = async (from: { x: number; y: number }, by: { x: number; y: number }) => {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 10 })
    await page.mouse.up()
  }
  const start = (await video.boundingBox())!
  // Shrinking drags across the player.
  await drag({ x: start.x + start.width, y: start.y + start.height }, { x: -160, y: -90 })
  await expect.poll(async () => (await video.boundingBox())!.width).toBeLessThan(start.width - 100)

  await page.locator('.react-flow__pane').click({ position: { x: 150, y: 60 } })
  const small = (await video.boundingBox())!
  await drag({ x: small.x + small.width / 2, y: small.y + small.height / 2 }, { x: 100, y: 60 })
  // Not exactly 100, since a drag only starts counting once the pointer has moved a little.
  await expect.poll(async () => (await video.boundingBox())!.x).toBeGreaterThan(small.x + 80)
  await expect(page.getByRole('status')).toHaveText('Saved')
})
