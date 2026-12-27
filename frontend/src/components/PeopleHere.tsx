import { useSyncExternalStore } from 'react'
import { Sparkles } from 'lucide-react'
import { useMe } from '@/src/api/auth'
import { cn } from '@/src/lib/utils'
import type { PresenceStore } from '@/src/sync/presence'
import { Avatar } from './Avatar'

const MAX_SHOWN = 4

type Props = {
  presence: PresenceStore
  /** Whose AI the view is following. */
  following: string | null
  onFollow: (userId: string | null) => void
}

/** Everyone else with the board open right now, and anyone's AI. */
export function PeopleHere({ presence, following, onFollow }: Props) {
  const me = useMe()
  const here = useSyncExternalStore(presence.subscribe, presence.getPeople)
  const ais = unique(here.filter(({ ai }) => ai))
  const others = unique(here.filter(({ ai, userId }) => !ai && userId !== me.id))
  if (others.length === 0 && ais.length === 0) return null
  const hidden = others.slice(MAX_SHOWN)

  return (
    <ul aria-label="Also here" className="flex -space-x-1.5">
      {ais.map(({ userId, displayName, color }) => (
        <li key={`${userId} AI`}>
          <button
            type="button"
            aria-label={`Follow ${displayName}`}
            title={`Follow ${displayName}`}
            aria-pressed={following === userId}
            onClick={() => onFollow(following === userId ? null : userId)}
            className={cn(
              'relative block rounded-full ring-2 outline-none focus-visible:ring-ring',
              following === userId ? 'z-10 ring-brand' : 'ring-card'
            )}
          >
            <Avatar name={displayName} color={color} />
            <Sparkles
              aria-hidden
              className="absolute -right-1 -bottom-1 size-3.5 rounded-full bg-card p-px text-heading"
            />
          </button>
        </li>
      ))}
      {others.slice(0, MAX_SHOWN).map(({ userId, displayName, color }) => (
        <li key={userId} title={displayName} className="rounded-full ring-2 ring-card">
          <Avatar name={displayName} color={color} />
          <span className="sr-only">{displayName}</span>
        </li>
      ))}
      {hidden.length > 0 && (
        <li
          title={hidden.map(({ displayName }) => displayName).join(', ')}
          className="grid size-7 place-items-center rounded-full bg-muted text-xs font-medium ring-2 ring-card"
        >
          +{hidden.length}
        </li>
      )}
    </ul>
  )
}

/** One each, however many tabs they have open. */
const unique = <P extends { userId: string }>(people: P[]): P[] => [
  ...new Map(people.map((person) => [person.userId, person])).values()
]
