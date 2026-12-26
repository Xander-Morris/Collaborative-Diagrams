import { render } from '@testing-library/react'
import { ReactFlowProvider, type ConnectionLineComponentProps, type EdgeProps } from '@xyflow/react'
import { expect, test } from 'vitest'
import { CanvasContext } from '@/src/canvas/CanvasContext'
import { ConnectorEdge, DraftConnector, type ConnectorEdgeType } from '@/src/components/canvas/Connector'
import type { ShapeNodeType } from '@/src/components/canvas/ShapeNode'
import { connector, node } from '../elements'

const on = (id: string, x: number) => ({
  id,
  data: { element: node(id, { x, w: 100, h: 100 }) },
  measured: {},
  internals: { positionAbsolute: { x, y: 0 } }
})

function draft(props: object) {
  const all = { fromNode: on('a', 0), toNode: null, toX: 300, toY: 50, ...props }
  const { container } = render(
    <svg>
      <DraftConnector {...(all as unknown as ConnectionLineComponentProps<ShapeNodeType>)} />
    </svg>
  )
  const [line, head] = container.querySelectorAll('path')
  return { from: line.getAttribute('d')!.split('L')[0], tip: head.getAttribute('d')!.split('L')[0], line }
}

test('a connector being drawn runs from the outline to the pointer, then to the shape under it', () => {
  expect(draft({})).toMatchObject({ from: 'M100 50', tip: 'M300 50' })
  expect(draft({ toNode: on('b', 400) })).toMatchObject({ from: 'M100 50', tip: 'M400 50' })
  // Back over its own shape, it follows the pointer.
  expect(draft({ toNode: on('a', 0) })).toMatchObject({ tip: 'M300 50' })
})

test('a dashed connector is dashed while it is drawn', () => {
  expect(draft({}).line).not.toHaveAttribute('stroke-dasharray')
  expect(draft({ connectionLineStyle: { strokeDasharray: '6 5' } }).line).toHaveAttribute('stroke-dasharray')
})

test('a connector whose shapes are gone draws nothing', () => {
  const props = { id: 'ab', source: 'a', target: 'b', data: { element: connector('ab', 'a', 'b') } }
  const actions = {
    boardId: 'b1',
    editing: null,
    resizable: false,
    finishEditing: () => {},
    setTyping: () => {},
    resize: () => {}
  }
  const { container } = render(
    <ReactFlowProvider>
      <CanvasContext value={actions}>
        <svg>
          <ConnectorEdge {...(props as unknown as EdgeProps<ConnectorEdgeType>)} />
        </svg>
      </CanvasContext>
    </ReactFlowProvider>
  )
  expect(container.querySelector('path')).toBeNull()
})
