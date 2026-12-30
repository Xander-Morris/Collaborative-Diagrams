import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { beforeEach, expect, test, vi } from 'vitest'
import { play } from '@/src/lib/sound'
import { openApp, boardList, signedIn } from './app'
import { server } from './server'

vi.mock('@/src/lib/sound', async (original) => ({ ...(await original<object>()), play: vi.fn() }))

let createdAt: string | null
let usedAt: string | null
let failing: boolean

beforeEach(() => {
  vi.mocked(play).mockClear()
  createdAt = null
  usedAt = null
  failing = false
  server.use(
    signedIn,
    boardList(),
    http.get('/api/me/key', () => HttpResponse.json({ createdAt, usedAt })),
    http.post('/api/me/key', () => {
      if (failing) return HttpResponse.json({ detail: 'Try again later' }, { status: 503 })
      createdAt = '2026-12-27T12:00:00Z'
      usedAt = null
      return HttpResponse.json({ key: 'diagrams_secret' }, { status: 201 })
    }),
    http.delete('/api/me/key', () => {
      createdAt = null
      return new HttpResponse(null, { status: 204 })
    })
  )
})

const setup = (app: string) => screen.getByTestId(`Setup for ${app}`).textContent

test('someone gives their AI a key, and takes it back', async () => {
  failing = true
  const { router } = openApp('/boards')
  await userEvent.click(await screen.findByRole('button', { name: 'Account' }))
  await userEvent.click((await screen.findAllByRole('link', { name: 'Connect an AI' })).at(-1)!)
  expect(await screen.findByText(/Make a key first/)).toBeVisible()
  expect(router.state.location.pathname).toBe('/connect')
  expect(setup('Claude Code')).toContain('YOUR_KEY')

  await userEvent.click(screen.getByRole('button', { name: 'Make a key' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Try again later')
  failing = false
  await userEvent.click(screen.getByRole('button', { name: 'Make a key' }))
  expect(await screen.findByTestId('Your key')).toHaveTextContent('diagrams_secret')
  expect(setup('Claude Code')).toBe(
    `claude mcp add --transport http --scope user diagrams ${window.location.origin}/mcp --header "Authorization: Bearer diagrams_secret"`
  )

  const writeText = vi.fn(async () => {})
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  vi.useFakeTimers()
  const copy = screen.getByRole('button', { name: 'Copy your key' })
  await act(async () => fireEvent.click(copy))
  expect(writeText).toHaveBeenCalledWith('diagrams_secret')
  expect(copy).toHaveTextContent('Copied')
  act(() => vi.advanceTimersByTime(2000))
  expect(copy).toHaveTextContent('Copy')
  vi.useRealTimers()

  await userEvent.click(screen.getByRole('button', { name: 'Remove key' }))
  expect(await screen.findByRole('button', { name: 'Make a key' })).toBeInTheDocument()
  expect(screen.queryByTestId('Your key')).toBeNull()
  expect(screen.queryByRole('status')).toBeNull()
})

test('the page says so when the AI gets in', async () => {
  openApp('/connect')
  await userEvent.click(await screen.findByRole('button', { name: 'Make a key' }))
  expect(await screen.findByText('Waiting for your AI.')).toBeVisible()
  expect(play).not.toHaveBeenCalledWith('success')
  usedAt = '2026-12-27T12:05:00Z'
  expect(await screen.findByText('Your AI is connected.', {}, { timeout: 4000 })).toBeVisible()
  expect(play).toHaveBeenCalledWith('success')
})

test('a key made before the page has loaded still counts', async () => {
  let answer = () => {}
  server.use(
    http.get(
      '/api/me/key',
      async () => {
        await new Promise<void>((resolve) => (answer = resolve))
        return HttpResponse.json({ createdAt: null, usedAt: null })
      },
      { once: true }
    )
  )
  openApp('/connect')
  await userEvent.click(await screen.findByRole('button', { name: 'Make a key' }))
  await waitFor(() => expect(createdAt).not.toBeNull())
  answer()
  expect(await screen.findByTestId('Your key')).toBeVisible()
  expect(await screen.findByText('Waiting for your AI.')).toBeVisible()
})

test('coming back, the key can only be replaced', async () => {
  createdAt = usedAt = '2026-12-27T12:00:00Z'
  openApp('/connect')
  expect(await screen.findByText(/You made a key on/)).toBeVisible()
  expect(screen.getByText('Your AI is connected.')).toBeVisible()
  expect(screen.getByText('Put your key in place of YOUR_KEY.')).toBeVisible()
  // It was connected already, so there is nothing to celebrate.
  expect(play).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Replace key' }))
  expect(await screen.findByTestId('Your key')).toBeVisible()
  expect(await screen.findByText('Waiting for your AI.')).toBeVisible()
})

test('every app gets its own instructions', async () => {
  openApp('/connect')
  await userEvent.click(await screen.findByRole('button', { name: 'Make a key' }))
  await screen.findByTestId('Your key')
  const address = `${window.location.origin}/mcp`
  const entry = { url: address, headers: { Authorization: 'Bearer diagrams_secret' } }

  await userEvent.click(screen.getByRole('radio', { name: 'Cursor' }))
  expect(JSON.parse(setup('Cursor')!)).toEqual({ mcpServers: { diagrams: entry } })
  const cursor = new URL(screen.getByRole<HTMLAnchorElement>('link', { name: 'Add to Cursor' }).href)
  expect(JSON.parse(atob(cursor.searchParams.get('config')!))).toEqual(entry)

  await userEvent.click(screen.getByRole('radio', { name: 'VS Code' }))
  expect(JSON.parse(setup('VS Code')!)).toEqual({ servers: { diagrams: { type: 'http', ...entry } } })
  const code = screen.getByRole<HTMLAnchorElement>('link', { name: 'Add to VS Code' }).href
  expect(JSON.parse(decodeURIComponent(code.split('?')[1]))).toEqual({ name: 'diagrams', type: 'http', ...entry })

  // It connects from Anthropic's servers, which can't reach this computer.
  await userEvent.click(screen.getByRole('radio', { name: 'Claude app' }))
  expect(screen.getByText(/can’t reach localhost/)).toBeVisible()
  await userEvent.click(screen.getByRole('radio', { name: 'Another app' }))
  expect(screen.getByRole('heading', { name: 'Add it to your app' })).toBeVisible()
  expect(screen.queryByText(/can’t reach localhost/)).toBeNull()
})

test('opened from a board, it asks for that board and goes back to it', async () => {
  openApp('/connect?board=b1')
  const link = `${window.location.origin}/boards/b1`
  expect(await screen.findByTestId('From an idea')).toHaveTextContent(`on this board: ${link}`)
  await waitFor(() =>
    expect(screen.getByRole('link', { name: 'Back to the board' })).toHaveAttribute('href', '/boards/b1')
  )
})
