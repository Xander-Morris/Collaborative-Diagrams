import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { DrawingToolbar } from '@/src/components/canvas/DrawingToolbar'
import { SettingsMenu } from '@/src/components/canvas/SettingsMenu'
import { useToolbarPosition } from '@/src/canvas/toolbarPosition'
import { SELECT, useToolShortcuts, type Tool } from '@/src/canvas/tools'

const onDragStart = vi.fn()
const history = { canUndo: true, canRedo: false, undo: vi.fn(), redo: vi.fn() }

function Harness({ shortcuts = true }) {
  const [tool, setTool] = useState<Tool>(SELECT)
  const [position, setPosition] = useToolbarPosition()
  useToolShortcuts(shortcuts, setTool)
  return (
    <>
      <DrawingToolbar tool={tool} setTool={setTool} onDragStart={onDragStart} position={position} history={history} />
      <SettingsMenu toolbarPosition={position} onToolbarPositionChange={setPosition} />
      <input aria-label="Elsewhere" />
      <output>{JSON.stringify(tool)}</output>
    </>
  )
}

const tool = () => JSON.parse(screen.getByRole('status').textContent) as Tool

beforeEach(() => {
  localStorage.clear()
  onDragStart.mockReset()
})

test('the shapes menu picks a shape to place', async () => {
  render(<Harness />)
  await userEvent.click(screen.getByRole('button', { name: 'Shapes' }))
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Diamond' }))
  expect(tool()).toEqual({ type: 'place', shape: 'diamond' })
  expect(screen.getByRole('button', { name: 'Shapes' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'false')
})

test('undo and redo work only when there is something to undo or redo', async () => {
  render(<Harness />)
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(history.undo).toHaveBeenCalledOnce()
  expect(screen.getByRole('button', { name: 'Redo' })).toHaveAttribute('aria-disabled', 'true')
  await userEvent.click(screen.getByRole('button', { name: 'Redo' }), { pointerEventsCheck: 0 })
  expect(history.redo).not.toHaveBeenCalled()
})

test('letters switch tools, except while typing', async () => {
  render(<Harness />)
  await userEvent.keyboard('t')
  expect(tool()).toEqual({ type: 'place', shape: 'text' })
  await userEvent.type(screen.getByRole('textbox', { name: 'Elsewhere' }), 'cr')
  expect(tool()).toEqual({ type: 'place', shape: 'text' })
  await userEvent.click(document.body)
  await userEvent.keyboard('{Escape}')
  expect(tool()).toEqual(SELECT)
})

test('the toolbar starts on the left and remembers where it was moved', async () => {
  const { unmount } = render(<Harness />)
  expect(screen.getByRole('toolbar')).toHaveAttribute('aria-orientation', 'vertical')
  await userEvent.click(screen.getByRole('button', { name: 'Settings' }))
  expect(await screen.findByRole('radio', { name: 'left' })).toBeChecked()
  await userEvent.click(screen.getByRole('radio', { name: 'bottom' }))
  expect(screen.getByRole('toolbar', { hidden: true })).toHaveAttribute('aria-orientation', 'horizontal')
  unmount()

  render(<Harness />)
  expect(screen.getByRole('toolbar')).toHaveAttribute('aria-orientation', 'horizontal')
})

test('a click switches between menus and back to selecting', async () => {
  render(<Harness />)
  await userEvent.click(screen.getByRole('button', { name: 'Shapes' }))
  expect(await screen.findByRole('menuitem', { name: 'Diamond' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Connectors', hidden: true }), { pointerEventsCheck: 0 })
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Dashed arrow' }))
  expect(tool()).toEqual({ type: 'connect', style: 'dashed' })
  await userEvent.click(screen.getByRole('button', { name: 'Select' }))
  expect(tool()).toEqual(SELECT)
  await userEvent.click(screen.getByRole('button', { name: 'Text box' }))
  expect(tool()).toEqual({ type: 'place', shape: 'text' })
})

test('shortcuts ignore other keys and combinations, and can be off', async () => {
  const { unmount } = render(<Harness />)
  await userEvent.keyboard('q{Control>}t{/Control}')
  expect(tool()).toEqual(SELECT)
  unmount()
  render(<Harness shortcuts={false} />)
  await userEvent.keyboard('t')
  expect(tool()).toEqual(SELECT)
})

test('pressing a tool and moving drags it out, but a small move is still a click', () => {
  render(<Harness />)
  const button = screen.getByRole('button', { name: 'Text box' })
  const press = (init = {}) =>
    fireEvent.pointerDown(button, { clientX: 10, clientY: 10, button: 0, isPrimary: true, ...init })
  const moveTo = (clientX: number) => fireEvent.pointerMove(window, { clientX, clientY: 10 })

  press({ button: 2 })
  moveTo(100)
  press({ isPrimary: false })
  moveTo(100)
  press()
  moveTo(12)
  fireEvent.pointerUp(window)
  moveTo(100)
  press()
  fireEvent.pointerCancel(window)
  moveTo(100)
  expect(onDragStart).not.toHaveBeenCalled()

  press()
  moveTo(100)
  moveTo(200)
  expect(onDragStart).toHaveBeenCalledTimes(1)
  expect(onDragStart).toHaveBeenCalledWith({ tool: { type: 'place', shape: 'text' }, start: { x: 100, y: 10 } })
})

test('the toolbar still moves when the browser blocks storage', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  render(<Harness />)
  expect(screen.getByRole('toolbar')).toHaveAttribute('aria-orientation', 'vertical')
  await userEvent.click(screen.getByRole('button', { name: 'Settings' }))
  await userEvent.click(await screen.findByRole('radio', { name: 'top' }))
  expect(screen.getByRole('toolbar', { hidden: true })).toHaveAttribute('aria-orientation', 'horizontal')
})
