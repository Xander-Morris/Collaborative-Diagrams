import { QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, expect, test, vi } from 'vitest'
import { meQuery } from '@/src/api/auth'
import type { Board, Member } from '@/src/api/boards'
import { PeopleHere } from '@/src/components/PeopleHere'
import { ShareMenu } from '@/src/components/ShareMenu'
import { createQueryClient } from '@/src/router'
import { PresenceStore } from '@/src/sync/presence'
import { ada, board, lin } from './app'
import { server } from './server'

afterEach(() => void vi.useRealTimers())

const member = ({ id, displayName, color }: typeof ada, role: Member['role']): Member => ({
  userId: id,
  displayName,
  color,
  role
})

function show(ui: React.ReactNode) {
  const queryClient = createQueryClient()
  queryClient.setQueryData(meQuery.queryKey, ada)
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>)
}

async function openShare(shared: Board, members: Member[]) {
  server.use(http.get('/api/boards/b1/members', () => HttpResponse.json(members)))
  show(<ShareMenu board={shared} />)
  await userEvent.click(screen.getByRole('button', { name: 'Share' }))
  return within(await screen.findByRole('list', { name: 'People on this board' }))
}

test('the owner invites, changes roles, and removes people', async () => {
  const members = [member(ada, 'owner')]
  let invited: unknown
  server.use(
    http.post('/api/boards/b1/members', async ({ request }) => {
      invited = await request.json()
      if ((invited as { email: string }).email !== lin.email) {
        return HttpResponse.json({ detail: 'Nobody has signed up with that email' }, { status: 404 })
      }
      members.push(member(lin, 'viewer'))
      return HttpResponse.json(members[1], { status: 201 })
    }),
    http.put('/api/boards/b1/members/u2', async ({ request }) => {
      members[1].role = ((await request.json()) as Member).role
      return new HttpResponse(null, { status: 204 })
    }),
    http.delete('/api/boards/b1/members/u2', () => {
      members.pop()
      return new HttpResponse(null, { status: 204 })
    })
  )
  const people = await openShare(board('b1', 'Plan'), members)
  expect(await people.findByText('Ada (you)')).toBeInTheDocument()
  expect(people.queryByRole('combobox')).toBeNull()

  const email = screen.getByLabelText('Email to invite')
  await userEvent.type(email, 'nobody@example.com')
  await userEvent.click(screen.getByRole('button', { name: 'Invite' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Nobody has signed up')
  expect(email).toHaveValue('nobody@example.com')

  await userEvent.clear(email)
  await userEvent.type(email, lin.email)
  await userEvent.selectOptions(screen.getByLabelText('Role for the invite'), 'viewer')
  await userEvent.click(screen.getByRole('button', { name: 'Invite' }))
  expect(await screen.findByText(/Lin now has access/)).toBeInTheDocument()
  expect(invited).toEqual({ email: lin.email, role: 'viewer' })
  expect(email).toHaveValue('')

  await userEvent.selectOptions(await people.findByLabelText('Role for Lin'), 'editor')
  await waitFor(() => expect(people.getByLabelText('Role for Lin')).toHaveValue('editor'))
  await userEvent.click(people.getByRole('button', { name: 'Remove Lin' }))
  await waitFor(() => expect(people.queryByText('Lin')).toBeNull())
})

test('others see who is here but cannot change it', async () => {
  const people = await openShare(board('b1', 'Plan', 'editor'), [member(lin, 'owner'), member(ada, 'editor')])
  expect(await people.findByText('Lin')).toBeInTheDocument()
  expect(people.getByText('editor')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Invite|Remove/ })).toBeNull()
  expect(screen.queryByLabelText('Anyone with the link')).toBeNull()
})

test('the owner opens the board to anyone with the link', async () => {
  let sent: unknown
  server.use(
    http.patch('/api/boards/b1', async ({ request }) => {
      sent = await request.json()
      return HttpResponse.json({ ...board('b1', 'Plan'), linkAccess: 'editor' })
    })
  )
  await openShare(board('b1', 'Plan'), [])
  expect(screen.getByText(/Only the people above/)).toBeInTheDocument()
  await userEvent.selectOptions(screen.getByLabelText('Anyone with the link'), 'editor')
  await waitFor(() => expect(sent).toEqual({ linkAccess: 'editor' }))
})

test('the link can be copied', async () => {
  await openShare({ ...board('b1', 'Plan'), linkAccess: 'viewer' }, [])
  expect(screen.getByText(/People who open the link join/)).toBeInTheDocument()
  const link = screen.getByLabelText<HTMLInputElement>('Board link')
  fireEvent.focus(link)
  expect(link.selectionEnd).toBe(link.value.length)

  const writeText = vi.fn(async () => {})
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  vi.useFakeTimers()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy' })))
  expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/boards/b1`)
  expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
  act(() => vi.advanceTimersByTime(2000))
  expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument()
})

test('the header shows each other person once, and counts a crowd', () => {
  const presence = new PresenceStore()
  const people = (...names: string[]) =>
    act(() =>
      presence.receive({
        type: 'people',
        people: names.map((name, i) => ({
          connectionId: `c${i}`,
          userId: name,
          displayName: name,
          color: '#000',
          ai: false
        }))
      })
    )
  show(<PeopleHere presence={presence} following={null} onFollow={() => {}} />)
  expect(screen.queryByRole('list')).toBeNull()
  people('Lin', 'Lin', ada.id)
  expect(screen.getAllByRole('listitem')).toHaveLength(1)
  people('A', 'B', 'C', 'D', 'E', 'F')
  expect(screen.getAllByRole('listitem')).toHaveLength(5)
  expect(screen.getByText('+2')).toHaveAttribute('title', 'E, F')
})

test('an AI can be followed, including your own', async () => {
  const presence = new PresenceStore()
  const onFollow = vi.fn()
  const mine = { userId: ada.id, displayName: "Ada's AI", color: '#000', ai: true }
  presence.receive({
    type: 'people',
    people: [
      { ...mine, connectionId: 'c1' },
      { ...mine, connectionId: 'c2' }
    ]
  })
  const view = show(<PeopleHere presence={presence} following={null} onFollow={onFollow} />)
  await userEvent.click(screen.getByRole('button', { name: "Follow Ada's AI", pressed: false }))
  expect(onFollow).toHaveBeenLastCalledWith(ada.id)
  view.unmount()
  show(<PeopleHere presence={presence} following={ada.id} onFollow={onFollow} />)
  await userEvent.click(screen.getByRole('button', { name: "Follow Ada's AI", pressed: true }))
  expect(onFollow).toHaveBeenLastCalledWith(null)
})
