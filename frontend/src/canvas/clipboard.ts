import { useEffect, useEffectEvent } from 'react'
import type { BoardDocument } from '@/src/sync/document'
import type { Element, NodeElement } from '@/src/sync/protocol'
import type { Point } from './geometry'
import { hasValidMedia, imageSource, isMediaLink, youTubeVideo, type YouTubeVideo } from './media'
import { isFormat } from './richText'
import { isElsewhere } from './shortcuts'
import { frontZ, inOrder, nextZ } from './stacking'

/** Our own clipboard format, so that shapes can go from one board to another. */
const FORMAT = 'application/x-collaborative-diagrams'

/** The selected shapes, with the connectors that run between them. */
export function withConnectors(document: BoardDocument, selected: ReadonlySet<string>): Element[] {
  return [...document.values()].filter((element) =>
    element.kind === 'node' ? selected.has(element.id) : selected.has(element.from) && selected.has(element.to)
  )
}

/** The same elements again as new ones, moved and in front of everything on the board. */
export function copiesOf(elements: Element[], offset: Point, document: BoardDocument): Element[] {
  const ids = new Map(elements.map(({ id }) => [id, crypto.randomUUID() as string]))
  let z = frontZ(document)
  return inOrder([...elements]).map((element) => {
    const placed = { id: ids.get(element.id)!, z }
    z = nextZ(z)
    return element.kind === 'node'
      ? { ...element, ...placed, x: element.x + offset.x, y: element.y + offset.y }
      : { ...element, ...placed, from: ids.get(element.from)!, to: ids.get(element.to)! }
  })
}

export function centerOfAll(elements: Element[]): Point {
  const nodes = elements.filter((element) => element.kind === 'node')
  const middle = (starts: number[], ends: number[]) => (Math.min(...starts) + Math.max(...ends)) / 2
  return {
    x: middle(
      nodes.map(({ x }) => x),
      nodes.map(({ x, w }) => x + w)
    ),
    y: middle(
      nodes.map(({ y }) => y),
      nodes.map(({ y, h }) => y + h)
    )
  }
}

/** A text box is about this wide in characters, which is close enough to guess how tall pasted text will be. */
const CHARACTERS_PER_LINE = 26

export function textBoxFor(text: string): Pick<NodeElement, 'label' | 'w' | 'h'> {
  const label = text.trim().slice(0, 500)
  const lines = label.split('\n').reduce((sum, line) => sum + (Math.ceil(line.length / CHARACTERS_PER_LINE) || 1), 0)
  return { label, w: 200, h: Math.max(40, lines * 20 + 16) }
}

type Handlers = {
  /** What to copy. Empty leaves the clipboard alone. */
  copy: () => Element[]
  /** Called once a cut has been copied. */
  cut: () => void
  paste: (elements: Element[]) => void
  pasteText: (text: string) => void
  /** `source` is where a picture copied from a website came from. */
  pasteFiles: (files: File[], source: string | null) => void
  /** For the address of a picture or video. */
  pasteLink: (url: string) => void
  pasteYouTube: (video: YouTubeVideo) => void
}

/** Copy works for viewers too, since they can take shapes to a board of their own. */
export function useClipboard(editable: boolean, handlers: Handlers) {
  const onCopy = useEffectEvent((event: ClipboardEvent) => {
    // Someone selecting text elsewhere on the page wants that text.
    if (isElsewhere(event) || window.getSelection()?.type === 'Range') return
    const elements = handlers.copy()
    if (elements.length === 0) return
    event.preventDefault()
    event.clipboardData?.setData(FORMAT, JSON.stringify(elements))
    const labels = elements.map(({ label }) => label).filter(Boolean)
    event.clipboardData?.setData('text/plain', labels.join('\n'))
    if (event.type === 'cut' && editable) handlers.cut()
  })

  const onPaste = useEffectEvent((event: ClipboardEvent) => {
    if (!editable || isElsewhere(event)) return
    const elements = parse(event.clipboardData?.getData(FORMAT))
    const text = event.clipboardData?.getData('text/plain').trim() ?? ''
    const files = [...(event.clipboardData?.files ?? [])]
    // Spreadsheets and documents add a picture of the copied text, which isn't what people expect to paste. Some
    // systems add the names of copied files as text.
    const wantsFiles = files.length > 0 && (!text || files.some(({ name }) => text.includes(name)))
    const video = youTubeVideo(text)
    if (elements) handlers.paste(elements)
    else if (wantsFiles) handlers.pasteFiles(files, imageSource(event.clipboardData!.getData('text/html')))
    else if (video) handlers.pasteYouTube(video)
    else if (isMediaLink(text)) handlers.pasteLink(text)
    else if (text) handlers.pasteText(text)
  })

  useEffect(() => {
    const listening = new AbortController()
    const { signal } = listening
    document.addEventListener('copy', (event) => onCopy(event), { signal })
    document.addEventListener('cut', (event) => onCopy(event), { signal })
    document.addEventListener('paste', (event) => onPaste(event), { signal })
    return () => listening.abort()
  }, [])
}

/** Any website can write to the clipboard, so this only accepts what the canvas can draw. The server checks the rest. */
function parse(json: string | undefined): Element[] | null {
  try {
    const elements = JSON.parse(json ?? '') as Element[]
    const nodes = new Set(elements.filter(isNode).map(({ id }) => id))
    const drawable = (element: Element) =>
      typeof element.label === 'string' &&
      isFormatted(element) &&
      hasValidMedia(element) &&
      (isNode(element) || (nodes.has(element.from) && nodes.has(element.to)))
    return nodes.size > 0 && elements.every(drawable) ? elements : null
  } catch {
    return null
  }
}

const isFormatted = (element: Element) => !('format' in element) || isFormat(String(element.format))

const isNode = (element: Element): element is NodeElement =>
  element.kind === 'node' && [element.x, element.y, element.w, element.h].every(Number.isFinite)
