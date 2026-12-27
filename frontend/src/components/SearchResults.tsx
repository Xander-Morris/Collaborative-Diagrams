import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { searchQuery } from '@/src/api/search'
import { ErrorNote } from './ErrorNote'

/** Boards with this text in their title or on them. Each piece of text leads to where it is on the board. */
export function SearchResults({ text }: { text: string }) {
  const { data, error } = useQuery(searchQuery(text))
  if (error) return <ErrorNote error={error} />
  if (!data) return <p className="p-10 text-center text-muted-foreground">Searching</p>
  if (data.items.length === 0) {
    return <p className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">Nothing found.</p>
  }
  return (
    <ul aria-label="Search results" className="divide-y rounded-xl border bg-card">
      {data.items.map(({ boardId, title, texts }) => (
        <li key={boardId} className="px-4 py-3">
          <Link
            to="/boards/$boardId"
            params={{ boardId }}
            className="block truncate font-medium text-heading hover:underline"
          >
            {title}
          </Link>
          {texts.map(({ elementId, label }) => (
            <Link
              key={elementId}
              to="/boards/$boardId"
              params={{ boardId }}
              search={{ at: elementId }}
              className="mt-1 block truncate text-sm text-muted-foreground hover:text-heading hover:underline"
            >
              {label}
            </Link>
          ))}
        </li>
      ))}
    </ul>
  )
}
