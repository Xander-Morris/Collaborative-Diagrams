import { useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import { meQuery } from '@/src/api/auth'
import type { PresenceStore } from '@/src/sync/presence'
import { Avatar } from './Avatar'

const MAX_SHOWN = 4

/** Everyone else with the board open right now. */
export function PeopleHere({ presence }: { presence: PresenceStore }) {
  const { data: me } = useQuery(meQuery)
  const people = useSyncExternalStore(presence.subscribe, presence.getPeople)
  // One each, however many tabs they have open.
  const others = [...new Map(people.map((person) => [person.userId, person])).values()].filter(
    ({ userId }) => userId !== me?.id
  )
  if (others.length === 0) return null
  const hidden = others.slice(MAX_SHOWN)

  return (
    <ul aria-label="Also here" className="flex -space-x-1.5">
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
