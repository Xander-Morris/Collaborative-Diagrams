import { useEffect, useEffectEvent } from 'react'

/** Whether a key or clipboard event belongs to something else, such as a text field or an open menu. */
export function isElsewhere({ target, defaultPrevented }: Event): boolean {
  return (
    defaultPrevented ||
    (target instanceof Element && target.closest('input, textarea, [contenteditable=true], [role=menu]') !== null)
  )
}

/** Runs actions by key, such as `]` or `mod+shift+z`. `mod` is Ctrl, or Cmd on a Mac. */
export function useShortcuts(enabled: boolean, actions: Record<string, () => void>) {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.altKey || isElsewhere(event)) return
    const mod = event.ctrlKey || event.metaKey
    const action = actions[`${mod ? 'mod+' : ''}${mod && event.shiftKey ? 'shift+' : ''}${event.key.toLowerCase()}`]
    if (!action) return
    event.preventDefault() // Some of these mean something to the browser, such as bookmarking the page.
    action()
  })
  useEffect(() => {
    if (!enabled) return
    const listener = (event: KeyboardEvent) => onKeyDown(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [enabled])
}
