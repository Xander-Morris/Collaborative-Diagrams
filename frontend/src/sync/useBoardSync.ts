import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { connectToBoard } from './connect'
import { SyncEngine, type SubmitOptions, type SyncState } from './engine'
import { PresenceReporter } from './presence'
import type { Change, RejectionReason } from './protocol'
import { unsentEdits } from './unsent'

/** Long enough to check another tab, short enough that forgotten tabs don't keep a free server awake. */
const HIDDEN_LIMIT_MS = 5 * 60_000

/** Keeps a board live while the component is mounted. Changing `boardId` or `userId` needs a new `key`. */
export function useBoardSync(
  boardId: string,
  userId: string,
  onRejected: (reason: RejectionReason, message: string) => void,
  onDetails?: () => void
) {
  const [engine] = useState(
    () =>
      new SyncEngine({
        connect: () => connectToBoard(boardId),
        unsent: unsentEdits(userId, boardId),
        onRejected,
        onDetails
      })
  )
  const [reporter] = useState(() => new PresenceReporter((presence) => engine.sendPresence(presence)))
  const state: SyncState = useSyncExternalStore(engine.subscribe, engine.getState)

  useEffect(() => {
    let hiddenTimer: ReturnType<typeof setTimeout> | undefined
    const reconnect = () => engine.start()
    const onVisibility = () => {
      clearTimeout(hiddenTimer)
      if (document.hidden) hiddenTimer = setTimeout(() => engine.stop(), HIDDEN_LIMIT_MS)
      else engine.start()
    }
    // Unsent edits outlive the tab, unless the browser couldn't store them.
    const onLeave = (event: BeforeUnloadEvent) => {
      if (!engine.getState().kept) event.preventDefault()
    }
    engine.start()
    window.addEventListener('online', reconnect)
    window.addEventListener('beforeunload', onLeave)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearTimeout(hiddenTimer)
      window.removeEventListener('online', reconnect)
      window.removeEventListener('beforeunload', onLeave)
      document.removeEventListener('visibilitychange', onVisibility)
      engine.stop()
    }
  }, [engine])

  const submit = useCallback((changes: Change[], options?: SubmitOptions) => engine.submit(changes, options), [engine])
  const undo = useCallback(() => engine.undo(), [engine])
  const redo = useCallback(() => engine.redo(), [engine])
  return { ...state, submit, undo, redo, presence: engine.presence, reporter }
}
