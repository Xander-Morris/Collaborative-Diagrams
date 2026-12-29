import { useSyncExternalStore } from 'react'
import { useViewport, ViewportPortal } from '@xyflow/react'
import { useMe } from '@/src/api/auth'
import type { PresenceStore } from '@/src/sync/presence'

/** The pointers of other people, and of everyone's AI. They stay the same size at any zoom. */
export function Cursors({ presence }: { presence: PresenceStore }) {
  const me = useMe()
  const cursors = useSyncExternalStore(presence.subscribe, presence.getCursors)
  const { zoom } = useViewport()
  return (
    <ViewportPortal>
      {cursors
        .filter(({ person }) => person.ai || person.userId !== me.id)
        .map(({ person, x, y }) => (
          <div
            key={person.connectionId}
            aria-hidden
            data-testid="cursor"
            // Glides between updates, which arrive 20 times a second.
            className="pointer-events-none absolute top-0 left-0 z-[2000] transition-transform duration-75 ease-linear"
            style={{ transform: `translate(${x}px, ${y}px)` }}
          >
            <div className="origin-top-left" style={{ transform: `scale(${1 / zoom})` }}>
              {person.ai && <span className="ai-halo" style={{ backgroundColor: person.color }} />}
              <svg width="16" height="18" viewBox="0 0 16 18" className="relative overflow-visible">
                <path
                  d="M0 0L15 6.5L8.5 9L6 16Z"
                  fill={person.color}
                  stroke="white"
                  strokeWidth={1.5}
                  strokeLinejoin="round"
                />
              </svg>
              <span
                className="absolute top-4 left-3 max-w-40 truncate rounded-md px-1.5 py-0.5 text-xs font-medium text-white"
                style={{ backgroundColor: person.color }}
              >
                {person.displayName}
              </span>
            </div>
          </div>
        ))}
    </ViewportPortal>
  )
}
