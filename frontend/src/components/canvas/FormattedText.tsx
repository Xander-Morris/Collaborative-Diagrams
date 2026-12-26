import { decode, lineStyle, runLook, styleCode } from '../../canvas/richText'

type Props = { label: string; format?: string; className?: string }

/** Text as `RichEditor` shows it, without the editing. */
export function FormattedText({ label, format, className }: Props) {
  // A line break at the very end doesn't start another line.
  const lines = decode(label.replace(/\n$/, ''), format)
  return (
    <div className={className} data-text>
      {lines.map(({ heading, runs }, index) => (
        <div key={index} style={lineStyle(heading)}>
          {runs.map(({ text, style }, run) => {
            if (!styleCode(style)) return text
            const { outer, inner } = runLook(style)
            return (
              <span key={run} className={outer.className} data-color={outer.color} style={outer.style}>
                <span className={inner.className} data-color={inner.color} style={inner.style}>
                  {text}
                </span>
              </span>
            )
          })}
          {runs.length === 0 && <br />}
        </div>
      ))}
    </div>
  )
}
