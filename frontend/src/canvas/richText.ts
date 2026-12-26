/**
 * How text looks. Anything left out is ordinary: Geist, the size of its line, and the colour of the shape.
 *
 * A board stores the words in `label` and their looks in `format`, such as `0:1 0-5:b,s-24`: line 0 is a heading 1,
 * and the first five characters are bold and 24 pixels. The server reads it too, in `RichText.java`.
 */
export type TextStyle = {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  font?: string
  size?: number
  color?: string
  highlight?: string
}

type Run = { text: string; style: TextStyle }

/** `heading` is 1 to 6, or 0 for normal text. */
export type Line = { heading: number; runs: Run[] }

/** Some text that is all in one style, and the heading level of the line it is in. */
export type Part = { heading: number; style: TextStyle }

/** What part of a text should change to. Undefined takes a property away. */
export type Restyle = (part: Part) => TextStyle

export const NORMAL_SIZE = 14
export const HEADING_SIZES = [32, 28, 24, 20, 18, 16]
export const MIN_SIZE = 8
export const MAX_SIZE = 96

/** All of these are fonts that exports have too, or have a match for that is exactly as wide. */
export const FONTS = [
  { font: '', name: 'Geist', family: '' },
  { font: 'arial', name: 'Arial', family: 'Arial, "Liberation Sans", Helvetica, sans-serif' },
  { font: 'times', name: 'Times New Roman', family: '"Times New Roman", "Liberation Serif", Times, serif' },
  { font: 'courier', name: 'Courier New', family: '"Courier New", "Liberation Mono", Courier, monospace' }
]

const LETTERS = {
  b: 'bold',
  i: 'italic',
  u: 'underline',
  f: 'font',
  s: 'size',
  c: 'color',
  h: 'highlight'
} as const satisfies Record<string, keyof TextStyle>

const ATTRIBUTE = '(?:[biu]|s-(?:[89]|[1-8]\\d|9[0-6])|[fch]-[a-z]{1,20})'
const STYLE = `${ATTRIBUTE}(?:,${ATTRIBUTE}){0,6}`
const STYLE_PATTERN = new RegExp(`^${STYLE}$`)
const TOKEN_PATTERN = new RegExp(`^(?:\\d{1,3}:[1-6]|\\d{1,3}-\\d{1,3}:${STYLE})$`)

export const isStyleCode = (code: string) => STYLE_PATTERN.test(code)
export const isFormat = (format: string) =>
  format === '' || format.split(' ').every((token) => TOKEN_PATTERN.test(token))

/** A style as text, such as `b,s-24`. Styles that look the same give the same text. */
export function styleCode(style: TextStyle): string {
  return Object.entries(LETTERS)
    .filter(([, name]) => style[name])
    .map(([letter, name]) => (style[name] === true ? letter : `${letter}-${style[name]}`))
    .join(',')
}

export function parseStyle(code: string): TextStyle {
  return Object.fromEntries(
    code
      .split(',')
      .filter(Boolean)
      .map((attribute) => {
        const [letter, value] = attribute.split('-')
        const name = LETTERS[letter as keyof typeof LETTERS]
        return [name, name === 'size' ? Number(value) : (value ?? true)]
      })
  )
}

/** Puts words and their looks together. Someone else may have shortened the text since, so ranges can be too long. */
export function decode(label: string, format = ''): Line[] {
  const codes = Array<string>(label.length).fill('')
  const headings = new Map<number, number>()
  for (const token of format.split(' ').filter(Boolean)) {
    const [where, what] = token.split(':')
    const [from, to] = where.split('-').map(Number)
    if (to === undefined) headings.set(from, Number(what))
    else codes.fill(what, from, to)
  }

  let start = 0
  return label.split('\n').map((text, index) => {
    const runs: Run[] = []
    for (let from = 0, to = 1; to <= text.length; to++) {
      if (codes[start + to] === codes[start + from] && to < text.length) continue
      runs.push({ text: text.slice(from, to), style: parseStyle(codes[start + from]) })
      from = to
    }
    start += text.length + 1
    return { heading: headings.get(index) ?? 0, runs }
  })
}

export function encode(lines: Line[]): { label: string; format: string } {
  const headings = lines.flatMap(({ heading }, index) => (heading ? [`${index}:${heading}`] : []))
  const ranges: string[] = []
  let at = 0
  for (const { runs } of lines) {
    for (const { text, style } of runs) {
      const code = styleCode(style)
      if (code) ranges.push(`${at}-${at + text.length}:${code}`)
      at += text.length
    }
    at++
  }
  return {
    label: lines.map(({ runs }) => runs.map(({ text }) => text).join('')).join('\n'),
    format: [...headings, ...ranges].join(' ')
  }
}

export const partsOf = (lines: Line[]): Part[] =>
  lines.flatMap(({ heading, runs }) => runs.map(({ style }) => ({ heading, style })))

export const restyled = (lines: Line[], change: Restyle): Line[] =>
  lines.map(({ heading, runs }) => ({
    heading,
    runs: runs.map(({ text, style }) => ({ text, style: { ...style, ...change({ heading, style }) } }))
  }))

/** Text takes the size of its new kind of line, even if it had one of its own. */
export const withHeading = (lines: Line[], heading: number): Line[] =>
  restyled(lines, () => ({ size: undefined })).map(({ runs }) => ({ heading, runs }))

export const sizeOf = ({ heading, style }: Part) => style.size ?? HEADING_SIZES[heading - 1] ?? NORMAL_SIZE

/** What the text tools show. Null means that parts of the text differ. */
export type TextFormat = {
  heading: number | null
  bold: boolean
  italic: boolean
  underline: boolean
  font: string | null
  size: number | null
  color: string | null
  highlight: string | null
}

/** What some parts have in common. There must be at least one. */
export function formatOf(parts: Part[]): TextFormat {
  const shared = <T>(read: (part: Part) => T): T | null => {
    const first = read(parts[0])
    return parts.every((part) => read(part) === first) ? first : null
  }
  return {
    heading: shared(({ heading }) => heading),
    bold: parts.every(({ style }) => style.bold),
    italic: parts.every(({ style }) => style.italic),
    underline: parts.every(({ style }) => style.underline),
    font: shared(({ style }) => style.font ?? ''),
    size: shared(sizeOf),
    color: shared(({ style }) => style.color ?? ''),
    highlight: shared(({ style }) => style.highlight ?? '')
  }
}

export const lineStyle = (heading: number) => ({ fontSize: heading ? `${HEADING_SIZES[heading - 1]}px` : '' })

/**
 * What to put on the two elements that draw a styled run, one inside the other. A colour is a class and an attribute,
 * so text and its highlight can't share an element.
 */
export function runLook({ bold, italic, underline, font, size, color, highlight }: TextStyle) {
  return {
    outer: {
      className: highlight ? 'shape-color bg-(--shape-highlight)' : '',
      color: highlight,
      style: {
        fontWeight: bold ? '700' : '',
        fontStyle: italic ? 'italic' : '',
        fontFamily: FONTS.find((known) => known.font === font)?.family ?? '',
        fontSize: size ? `${size}px` : ''
      }
    },
    inner: {
      className: color ? 'shape-color text-(--shape-text)' : '',
      color,
      style: { textDecorationLine: underline ? 'underline' : '' }
    }
  }
}
