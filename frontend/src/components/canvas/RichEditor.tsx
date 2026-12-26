import { useEffectEvent, useLayoutEffect, useRef } from 'react'
import { baseKeymap, splitBlockKeepMarks } from 'prosemirror-commands'
import { history, redo, undo } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import { Schema, Slice, type Mark, type Node } from 'prosemirror-model'
import { EditorState, Plugin, TextSelection, type Command, type Transaction } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import {
  decode,
  encode,
  formatOf,
  isStyleCode,
  lineStyle,
  parseStyle,
  runLook,
  styleCode,
  type Part,
  type Restyle,
  type TextStyle
} from '../../canvas/richText'
import { isTextTool, type TextTools } from '../../canvas/textTools'

/** The server allows this many. */
const MAX_LENGTH = 500

function element(tag: string, style: object, className = '', color?: string) {
  const result = document.createElement(tag)
  result.className = className
  if (color) result.dataset.color = color
  Object.assign(result.style, style)
  return result
}

/** Lines of text, where each run has one mark with everything about its style. */
const schema = new Schema({
  nodes: {
    doc: { content: 'line+' },
    line: {
      content: 'text*',
      attrs: { heading: { default: 0 } },
      parseDOM: [
        {
          tag: 'div, p, li, h1, h2, h3, h4, h5, h6',
          getAttrs: ({ dataset }) => ({ heading: /^[1-6]$/.test(dataset.heading ?? '') ? Number(dataset.heading) : 0 })
        }
      ],
      toDOM({ attrs: { heading } }) {
        const dom = element('div', lineStyle(heading))
        dom.dataset.heading = heading
        return { dom, contentDOM: dom }
      }
    },
    text: {}
  },
  marks: {
    style: {
      attrs: { code: {} },
      // Only copied from another of these, since any website can write to the clipboard.
      parseDOM: [
        {
          tag: 'span[data-style]',
          getAttrs: ({ dataset }) => isStyleCode(dataset.style!) && { code: dataset.style }
        }
      ],
      toDOM({ attrs: { code } }) {
        const { outer, inner } = runLook(parseStyle(code))
        const dom = element('span', outer.style, outer.className, outer.color)
        const contentDOM = element('span', inner.style, inner.className, inner.color)
        dom.dataset.style = code
        dom.append(contentDOM)
        return { dom, contentDOM }
      }
    }
  }
})

const marksFor = (style: TextStyle): Mark[] => {
  const code = styleCode(style)
  return code ? [schema.mark('style', { code })] : []
}
const styleOf = (marks: readonly Mark[]) => parseStyle(marks[0]?.attrs.code ?? '')

const toDoc = (label: string, format?: string) =>
  schema.node(
    'doc',
    null,
    decode(label, format).map(({ heading, runs }) =>
      schema.node(
        'line',
        { heading },
        runs.map(({ text, style }) => schema.text(text, marksFor(style)))
      )
    )
  )

const fromDoc = (doc: Node) =>
  encode(
    doc.children.map((line) => ({
      heading: line.attrs.heading,
      runs: line.children.map((run) => ({ text: run.text!, style: styleOf(run.marks) }))
    }))
  )

const textIn = (doc: Node, from = 0, to = doc.content.size) => doc.textBetween(from, to, '\n')

/** Plain text to put into a line, in the style of what is around it. */
const plainSlice = (text: string, marks: readonly Mark[]) => {
  const style = styleCode(styleOf(marks))
  return new Slice(toDoc(text, style && `0-${text.length}:${style}`).content, 1, 1)
}

/** Never leaves half an emoji, which the server can't store. */
const cut = (text: string, length: number) => text.slice(0, length).replace(/[\uD800-\uDBFF]$/, '')

const everything = (doc: Node) => TextSelection.create(doc, 1, doc.content.size - 1)

/** What the tools were set to since the cursor moved here, or else the style of the text before it. */
const nextMarks = ({ storedMarks, selection }: EditorState) => storedMarks ?? selection.$from.marks()

/** What is selected, or how the next letter typed will look. */
function selectedParts(state: EditorState): Part[] {
  const { from, to, empty, $from } = state.selection
  const { heading } = $from.parent.attrs
  if (empty) return [{ heading, style: styleOf(nextMarks(state)) }]
  const parts: Part[] = []
  state.doc.nodesBetween(from, to, (node, _position, parent) => {
    if (node.isText) parts.push({ heading: parent!.attrs.heading, style: styleOf(node.marks) })
  })
  return parts.length > 0 ? parts : [{ heading, style: {} }]
}

function restyleRange(tr: Transaction, from: number, to: number, change: Restyle) {
  tr.doc.nodesBetween(from, to, (node, position, parent) => {
    if (!node.isText) return
    const style = styleOf(node.marks)
    const [mark] = marksFor({ ...style, ...change({ heading: parent!.attrs.heading, style }) })
    const start = Math.max(from, position)
    const end = Math.min(to, position + node.nodeSize)
    if (mark) tr.addMark(start, end, mark)
    else tr.removeMark(start, end, schema.marks.style)
  })
}

const restyle =
  (change: Restyle): Command =>
  (state, dispatch) => {
    const { from, to, empty } = state.selection
    const { tr } = state
    if (empty) {
      const [part] = selectedParts(state)
      tr.setStoredMarks(marksFor({ ...part.style, ...change(part) }))
    } else {
      restyleRange(tr, from, to, change)
    }
    dispatch!(tr)
    return true
  }

const setHeading =
  (heading: number): Command =>
  (state, dispatch) => {
    const { from, to, empty } = state.selection
    const { tr } = state
    const plainSize = () => ({ size: undefined })
    state.doc.nodesBetween(from, to, (line, position) => {
      if (line.isText) return
      tr.setNodeMarkup(position, undefined, { heading })
      restyleRange(tr, position, position + line.nodeSize, plainSize)
    })
    if (empty) tr.setStoredMarks(marksFor({ ...selectedParts(state)[0].style, ...plainSize() }))
    dispatch!(tr)
    return true
  }

const toggle = (name: 'bold' | 'italic' | 'underline'): Command => {
  return (state, dispatch) => {
    const on = !formatOf(selectedParts(state))[name]
    return restyle(() => ({ [name]: on }))(state, dispatch)
  }
}

const plugins = [
  history(),
  keymap({
    'Mod-b': toggle('bold'),
    'Mod-i': toggle('italic'),
    'Mod-u': toggle('underline'),
    'Mod-z': undo,
    'Mod-y': redo,
    'Shift-Mod-z': redo,
    'Mod-a': (state, dispatch) => {
      dispatch!(state.tr.setSelection(everything(state.doc)))
      return true
    },
    Enter: splitBlockKeepMarks,
    'Shift-Enter': splitBlockKeepMarks,
    Escape: (_state, _dispatch, view) => {
      view!.dom.blur()
      return true
    }
  }),
  keymap(baseKeymap),
  new Plugin({
    filterTransaction: (tr, state) => {
      const { length } = textIn(tr.doc)
      return length <= MAX_LENGTH || length <= textIn(state.doc).length
    }
  })
]

type Props = {
  label: string
  format?: string
  className?: string
  /** Called with what the text tools can do here whenever that changes, and with null at the end. */
  onTools: (tools: TextTools | null) => void
  onFinish: (text: { label: string; format: string }, height: number) => void
}

/** Edits the text of a shape. Clicking away or pressing Escape saves. */
export function RichEditor({ label, format, className, onTools, onFinish }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const finish = useEffectEvent((view: EditorView) => {
    // The text tools can notice that the focus left after the shape is gone.
    if (!view.isDestroyed) onFinish(fromDoc(view.state.doc), view.dom.scrollHeight)
  })

  useLayoutEffect(() => {
    let shown = ''
    const doc = toDoc(label, format)
    const view: EditorView = new EditorView(root.current, {
      state: EditorState.create({ doc, plugins, selection: everything(doc) }),
      attributes: ({ doc }) => ({
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': 'Text',
        // The class names stop React Flow from dragging, panning, or zooming in response.
        class: `nodrag nopan nowheel rich-editor outline-none select-text ${className}`,
        ...(textIn(doc) === '' && { 'data-placeholder': 'Type something' })
      }),
      dispatchTransaction(tr) {
        view.updateState(view.state.apply(tr))
        report()
      },
      // It would scroll the canvas inside its frame, which moves everything out of line with the pointer.
      handleScrollToSelection: () => true,
      clipboardTextSerializer: ({ content }) => content.textBetween(0, content.size, '\n'),
      clipboardTextParser: (text) => plainSlice(text.replace(/\r\n?/g, '\n'), nextMarks(view.state)),
      handlePaste({ state }, _event, { content }) {
        const { from, to } = state.selection
        const room = MAX_LENGTH - textIn(state.doc).length + textIn(state.doc, from, to).length
        const text = content.textBetween(0, content.size, '\n')
        if (text.length <= room) return false
        view.dispatch(state.tr.replaceSelection(plainSlice(cut(text, room), nextMarks(state))))
        return true
      },
      handleDOMEvents: {
        blur: (_view, { relatedTarget }) => {
          if (!isTextTool(relatedTarget)) finish(view)
        }
      }
    })

    const run = (command: Command) => command(view.state, view.dispatch)
    /** Moving the cursor calls this too, so it only says something when there is news. */
    const report = () => {
      const current = formatOf(selectedParts(view.state))
      if (JSON.stringify(current) === shown) return
      shown = JSON.stringify(current)
      onTools({
        format: current,
        restyle: (change) => run(restyle(change)),
        setHeading: (heading) => run(setHeading(heading)),
        focus: () => view.focus(),
        leave: () => {
          // Closing a menu leaves the focus nowhere for a moment.
          setTimeout(() => {
            if (!view.hasFocus() && !isTextTool(document.activeElement)) finish(view)
          })
        }
      })
    }
    report()
    view.focus()
    return () => {
      onTools(null)
      view.destroy()
    }
    // The text may change while someone types, but what they typed wins.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return <div ref={root} className="relative w-full" />
}
