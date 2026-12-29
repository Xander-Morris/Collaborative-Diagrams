import { useCallback, useState } from 'react'
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, expect, test, vi } from 'vitest'
import { meQuery } from '@/src/api/auth'
import { BoardCanvas } from '@/src/components/canvas/BoardCanvas'
import { SELECT } from '@/src/canvas/tools'
import { createQueryClient } from '@/src/router'
import { applyChanges, toDocument } from '@/src/sync/document'
import { PresenceStore, type PresenceReporter } from '@/src/sync/presence'
import type { Change, Element as BoardElement } from '@/src/sync/protocol'
import { ada } from '../app'
import { node } from '../elements'
import { server } from '../server'

const ID = '11111111-2222-3333-4444-555555555555'
const FORMAT = 'application/x-collaborative-diagrams'
const GIF = 'https://pictures.example/cat.gif'

let submitted: Change[][]
let uploaded: string[]
let shared: string[]
/** What the browser finds when it opens a file, or null when it can't. */
let size: { w: number; h: number } | null

const created = () => submitted.flat().flatMap((change) => (change.type === 'create' ? [change.element] : []))

beforeEach(() => {
  submitted = []
  uploaded = []
  shared = []
  size = { w: 960, h: 480 }
  // The ones that `fetch` understands here. jsdom's own only work inside jsdom.
  vi.stubGlobal('Blob', NodeBlob)
  vi.stubGlobal('File', NodeFile)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1000, 800))
  URL.createObjectURL = () => 'blob:file'
  URL.revokeObjectURL = () => {}
  HTMLImageElement.prototype.decode = async () => {
    if (!size) throw new Error('Damaged')
  }
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockImplementation(() => size!.w)
  vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockImplementation(() => size!.h)
  vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockImplementation(() => size!.w)
  vi.spyOn(HTMLVideoElement.prototype, 'videoHeight', 'get').mockImplementation(() => size!.h)
  vi.spyOn(HTMLMediaElement.prototype, 'src', 'set').mockImplementation(function (this: HTMLMediaElement) {
    queueMicrotask(() => this.dispatchEvent(new Event(size ? 'loadedmetadata' : 'error')))
  })
  server.use(
    http.post('/api/boards/b1/media', async ({ request }) => {
      uploaded.push(await request.text())
      return HttpResponse.json({ id: ID }, { status: 201 })
    }),
    http.put('/api/boards/b1/media/:id', ({ params }) => {
      shared.push(params.id as string)
      return new HttpResponse(null, { status: 204 })
    })
  )
})

function Board({ elements, editable }: { elements: BoardElement[]; editable: boolean }) {
  const [document, setDocument] = useState(() => toDocument(elements))
  const submit = useCallback((changes: Change[]) => {
    submitted.push(changes)
    setDocument((current) => applyChanges(current, changes))
  }, [])
  return (
    <BoardCanvas
      boardId="b1"
      live
      document={document}
      editable={editable}
      tool={SELECT}
      setTool={() => {}}
      drag={null}
      onDragEnd={() => {}}
      submit={submit}
      following={null}
      onStopFollowing={() => {}}
      presence={new PresenceStore()}
      reporter={{ cursor: () => {}, drag: () => {} } as unknown as PresenceReporter}
    />
  )
}

function open(elements: BoardElement[] = [], editable = true) {
  const queryClient = createQueryClient()
  queryClient.setQueryData(meQuery.queryKey, ada)
  render(
    <QueryClientProvider client={queryClient}>
      <Board elements={elements} editable={editable} />
    </QueryClientProvider>
  )
}

const file = (name: string, type: string, content = name) => new NodeFile([content], name, { type })
const holding = (files: unknown[], data: Record<string, string> = {}) => ({
  files,
  types: files.length > 0 ? ['Files'] : [],
  getData: (type: string) => data[type] ?? ''
})
const paste = (files: unknown[], data?: Record<string, string>) =>
  fireEvent.paste(document.body, { clipboardData: holding(files, data) })
const website = (answer: () => Response) => server.use(http.get(GIF, answer))
const settled = () => waitFor(() => expect(screen.queryByText('Uploading…')).toBeNull())

test('a pasted picture is uploaded, then placed at a sensible size', async () => {
  open([node('a', { z: 'a7' })])
  paste([file('photo.jpg', 'image/jpeg')])
  expect(screen.getByText('Uploading…')).toBeInTheDocument()
  expect(submitted).toEqual([])
  await settled()
  expect(uploaded).toEqual(['photo.jpg'])
  // In the middle of the screen, and no longer than 480.
  expect(created()).toMatchObject([
    { kind: 'node', shape: 'image', media: ID, label: '', x: 260, y: 280, w: 480, h: 240, z: 'a8' }
  ])
  const picture = screen.getByRole('group', { name: 'Image' }).querySelector('img')!
  expect(picture).toHaveAttribute('src', `/api/boards/b1/media/${ID}`)
})

test('several files go next to each other, and tiny ones can still be grabbed', async () => {
  open()
  size = { w: 4, h: 4 }
  paste([file('a.gif', 'image/gif'), file('b.mp4', 'video/mp4')], { 'text/plain': 'a.gif\nb.mp4' })
  await waitFor(() => expect(created()).toHaveLength(2))
  expect(created()).toMatchObject([
    { shape: 'image', x: 485, y: 385, w: 30, h: 30 },
    { shape: 'video', x: 509, y: 409, w: 30, h: 30 }
  ])
  await settled()
})

test('a GIF copied from a website is fetched from there, since the clipboard only has a still picture', async () => {
  open()
  website(() => new HttpResponse('moving', { headers: { 'Content-Type': 'image/gif' } }))
  paste([file('image.png', 'image/png', 'still')], { 'text/html': `<img src="${GIF}">` })
  await waitFor(() => expect(created()).toHaveLength(1))
  expect(uploaded).toEqual(['moving'])
  expect(screen.queryByRole('alert')).toBeNull()
  await settled()
})

test.each([
  ['refuses', () => HttpResponse.error()],
  ['answers with an error', () => new HttpResponse('', { status: 403, headers: { 'Content-Type': 'image/gif' } })],
  ['answers with a page', () => HttpResponse.html('<p>Log in</p>')]
])('the still picture is used, with a note, when the website %s', async (_case, answer) => {
  open()
  website(answer)
  paste([file('image.png', 'image/png', 'still')], { 'text/html': `<img src="${GIF}">` })
  expect(await screen.findByRole('alert')).toHaveTextContent('still picture of its GIF')
  expect(uploaded).toEqual(['still'])
  expect(created()).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(screen.queryByRole('alert')).toBeNull()
})

test('the address of a video becomes the video, or stays text when it can’t be fetched', async () => {
  open()
  const url = 'https://pictures.example/cat.mp4?size=small'
  server.use(
    http.get(
      'https://pictures.example/cat.mp4',
      () => new HttpResponse('film', { headers: { 'Content-Type': 'video/mp4' } })
    )
  )
  paste([], { 'text/plain': url })
  await waitFor(() => expect(created()).toMatchObject([{ shape: 'video' }]))
  await settled()

  server.use(http.get('https://pictures.example/cat.mp4', () => HttpResponse.error()))
  paste([], { 'text/plain': url })
  await waitFor(() => expect(created()).toMatchObject([{ shape: 'video' }, { shape: 'text', label: url }]))
  await settled()
})

test('text copied with a picture of itself pastes as text', () => {
  open()
  paste([file('image.png', 'image/png')], { 'text/plain': 'Name\tAge', 'text/html': '<table></table>' })
  expect(created()).toMatchObject([{ shape: 'text', label: 'Name\tAge' }])
})

test('files that will not work are refused before uploading', async () => {
  open()
  const refusal = async (text: string) => {
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(text))
  }
  paste([file('notes.pdf', 'application/pdf')])
  await refusal('Only PNG')
  paste([Object.defineProperty(file('long.mp4', 'video/mp4'), 'size', { value: 21 * 1024 * 1024 })])
  await refusal('up to 20 MB')
  size = null
  paste([file('broken.png', 'image/png')])
  await refusal('may be damaged')
  paste([file('broken.webm', 'video/webm')])
  await refusal('may be damaged')
  expect(uploaded).toEqual([])
  expect(submitted).toEqual([])
})

test('a failed upload says why and places nothing', async () => {
  open()
  server.use(http.post('/api/boards/b1/media', () => HttpResponse.json({ detail: 'No space' }, { status: 409 })))
  paste([file('a.png', 'image/png')])
  expect(await screen.findByRole('alert')).toHaveTextContent('No space')
  expect(submitted).toEqual([])
})

test('files can be dropped where they should go', async () => {
  open()
  const canvas = document.querySelector('.react-flow')!
  // Not canceled means the browser does what it always does.
  expect(fireEvent.dragOver(canvas, { dataTransfer: holding([]) })).toBe(true)
  expect(fireEvent.drop(canvas, { dataTransfer: holding([]) })).toBe(true)
  const dataTransfer = holding([file('a.png', 'image/png')])
  expect(fireEvent.dragOver(canvas, { dataTransfer })).toBe(false)
  // jsdom has no drag events, so the position has to be added.
  const drop = Object.assign(new MouseEvent('drop', { bubbles: true, cancelable: true, clientX: 300, clientY: 200 }), {
    dataTransfer
  })
  act(() => void canvas.dispatchEvent(drop))
  await waitFor(() => expect(created()).toMatchObject([{ x: 60, y: 80 }]))
  await settled()
})

test('viewers cannot drop files', () => {
  open([], false)
  const dataTransfer = holding([file('a.png', 'image/png')])
  expect(fireEvent.drop(document.querySelector('.react-flow')!, { dataTransfer })).toBe(true)
  expect(screen.queryByText('Uploading…')).toBeNull()
})

const picture = (id: string, media = ID) => node(id, { shape: 'image', label: '', media })

test('pictures from another board are shared with this one before they are placed', async () => {
  open([])
  paste([], { [FORMAT]: JSON.stringify([picture('a'), picture('b'), node('c')]) })
  expect(submitted).toEqual([])
  await waitFor(() => expect(created()).toHaveLength(3))
  expect(shared).toEqual([ID])
  await settled()
  // The board has it now.
  paste([], { [FORMAT]: JSON.stringify([picture('a')]) })
  expect(created()).toHaveLength(4)
  expect(shared).toEqual([ID])
})

test('a made up file is not pasted', () => {
  open()
  paste([], { [FORMAT]: JSON.stringify([picture('a', '../../../me')]) })
  expect(submitted).toEqual([])
  expect(screen.queryByText('Uploading…')).toBeNull()
})

test('pictures have no colour or text to change', () => {
  open([picture('a')])
  const image = screen.getByRole('group', { name: 'Image' })
  fireEvent.click(image)
  expect(screen.getByRole('button', { name: 'Bring to front' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Color' })).toBeNull()
  fireEvent.doubleClick(image)
  expect(screen.queryByRole('textbox')).toBeNull()
})

test('a file that can’t be loaded says so', () => {
  open([picture('a'), node('b', { shape: 'video', label: '', media: ID, x: 400 })])
  fireEvent.error(document.querySelector('img')!)
  fireEvent.error(document.querySelector('video')!)
  expect(screen.getAllByText('This file can’t be shown')).toHaveLength(2)
})

test('a video plays from its button, and has controls while it is selected', () => {
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  open([node('a', { shape: 'video', label: '', media: ID })])
  const video = document.querySelector('video')!
  const button = () => screen.queryByRole('button', { name: 'Play video' })
  fireEvent.click(button()!)
  fireEvent.play(video)
  expect(play).toHaveBeenCalled()
  expect(button()).toBeNull()
  expect(video.controls).toBe(true)
  expect(video).toHaveClass('nodrag')

  fireEvent.click(document.querySelector('.react-flow__pane')!)
  expect(video.controls).toBe(false)
  fireEvent.pause(video)
  expect(button()).toBeInTheDocument()

  fireEvent.click(screen.getByRole('group', { name: 'Video' }))
  expect(video.controls).toBe(true)
  fireEvent.ended(video)
  expect(video.controls).toBe(false)
})

test.each([
  ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s', 480, 270],
  ['https://youtu.be/dQw4w9WgXcQ?si=abc', 480, 270],
  ['https://m.youtube.com/live/dQw4w9WgXcQ', 480, 270],
  ['https://youtube.com/shorts/dQw4w9WgXcQ', 270, 480]
])('%s becomes a video', (url, w, h) => {
  open()
  paste([], { 'text/plain': url })
  expect(created()).toMatchObject([{ shape: 'video', youtube: 'dQw4w9WgXcQ', w, h, x: 500 - w / 2, y: 400 - h / 2 }])
})

test.each([
  'https://www.youtube.com/@channel',
  'https://www.youtube.com/watch',
  'https://youtube.com.example/watch?v=dQw4w9WgXcQ',
  'https://[bad',
  'Watch https://youtu.be/dQw4w9WgXcQ'
])('%s stays text', (text) => {
  open()
  paste([], { 'text/plain': text })
  expect(created()).toMatchObject([{ shape: 'text', label: text }])
})

test('a YouTube video loads its player when played, and takes clicks only while selected', () => {
  open([node('a', { shape: 'video', label: '', youtube: 'dQw4w9WgXcQ' })])
  expect(document.querySelector('iframe')).toBeNull()
  expect(document.querySelector('img')).toHaveAttribute('src', 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg')
  fireEvent.click(screen.getByRole('button', { name: 'Play video' }))
  const player = screen.getByTitle('YouTube video')
  expect(player).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1')
  expect(player).not.toHaveClass('pointer-events-none')
  fireEvent.click(document.querySelector('.react-flow__pane')!)
  expect(player).toHaveClass('pointer-events-none')
})

test('a made up YouTube video is not pasted', () => {
  open()
  paste([], { [FORMAT]: JSON.stringify([node('a', { shape: 'video', youtube: '../../evil?' })]) })
  expect(submitted).toEqual([])
})
