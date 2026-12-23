import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test } from 'vitest'
import { DrawingToolbar } from '@/src/canvas/DrawingToolbar'
import { SettingsMenu } from '@/src/canvas/SettingsMenu'
import { useToolbarPosition } from '@/src/canvas/toolbarPosition'
import { SELECT, useToolShortcuts, type Tool } from '@/src/canvas/tools'

function Harness() {
  const [tool, setTool] = useState<Tool>(SELECT)
  const [position, setPosition] = useToolbarPosition()
  useToolShortcuts(true, setTool)
  return (
    <>
      <DrawingToolbar tool={tool} setTool={setTool} onDragStart={() => {}} position={position} />
      <SettingsMenu toolbarPosition={position} onToolbarPositionChange={setPosition} />
      <input aria-label="Elsewhere" />
      <output>{JSON.stringify(tool)}</output>
    </>
  )
}

const tool = () => JSON.parse(screen.getByRole('status').textContent) as Tool

beforeEach(() => localStorage.clear())

test('the shapes menu picks a shape to place', async () => {
  render(<Harness />)
  await userEvent.click(screen.getByRole('button', { name: 'Shapes' }))
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Diamond' }))
  expect(tool()).toEqual({ type: 'place', shape: 'diamond' })
  expect(screen.getByRole('button', { name: 'Shapes' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'false')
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
