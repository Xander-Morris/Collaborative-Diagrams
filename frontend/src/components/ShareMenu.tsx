import { useState, type ComponentProps, type FormEvent } from 'react'
import { Popover } from '@base-ui/react/popover'
import { useQuery } from '@tanstack/react-query'
import { Users, X } from 'lucide-react'
import { useMe } from '@/src/api/auth'
import {
  membersQuery,
  useInvite,
  useRemoveMember,
  useSetLinkAccess,
  useSetRole,
  type Board,
  type InviteRole,
  type LinkAccess
} from '@/src/api/boards'
import { cn } from '@/src/lib/utils'
import { Avatar } from './Avatar'
import { ErrorNote } from './ErrorNote'
import { Button } from './ui/button'
import { Input } from './ui/input'

/** Everyone on a board sees who else is. Only the owner can change it. */
export function ShareMenu({ board }: { board: Board }) {
  return (
    <Popover.Root>
      <Popover.Trigger render={<Button size="sm" />}>
        <Users /> <span className="max-sm:sr-only">Share</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={8} className="z-20">
          <Popover.Popup className="w-96 max-w-[calc(100vw-1rem)] space-y-4 rounded-xl border bg-popover p-4 text-sm shadow-md outline-none popup">
            <Popover.Title className="font-medium text-heading">Share this board</Popover.Title>
            {board.role === 'owner' && <InviteForm boardId={board.id} />}
            <People board={board} />
            <ShareLink board={board} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

function InviteForm({ boardId }: { boardId: string }) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<InviteRole>('editor')
  const invite = useInvite(boardId)

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    invite.mutate({ email, role }, { onSuccess: () => setEmail('') })
  }

  return (
    <form onSubmit={onSubmit}>
      <div className="flex gap-2">
        <Input
          type="email"
          required
          maxLength={254}
          aria-label="Email to invite"
          placeholder="Email address"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <RoleSelect label="Role for the invite" value={role} onChange={setRole} />
        <Button type="submit" disabled={invite.isPending}>
          Invite
        </Button>
      </div>
      <ErrorNote error={invite.error} />
      {invite.isSuccess && (
        <p className="mt-2 text-muted-foreground">
          {invite.data.displayName} now has access. The board is in their list, but no email is sent.
        </p>
      )}
    </form>
  )
}

function People({ board }: { board: Board }) {
  const me = useMe()
  const members = useQuery(membersQuery(board.id))
  const setRole = useSetRole(board.id)
  const remove = useRemoveMember(board.id)

  return (
    <div>
      <ul aria-label="People on this board" className="max-h-60 space-y-2 overflow-y-auto">
        {members.data?.map(({ userId, displayName, color, role }) => (
          <li key={userId} className="flex min-h-8 items-center gap-2">
            <Avatar name={displayName} color={color} />
            <span className="min-w-0 flex-1 truncate text-heading">
              {displayName}
              {userId === me.id && ' (you)'}
            </span>
            {board.role === 'owner' && role !== 'owner' ? (
              <>
                <RoleSelect
                  label={`Role for ${displayName}`}
                  value={role}
                  onChange={(next) => setRole.mutate({ userId, role: next })}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${displayName}`}
                  onClick={() => remove.mutate(userId)}
                >
                  <X />
                </Button>
              </>
            ) : (
              <span className="text-muted-foreground capitalize">{role}</span>
            )}
          </li>
        ))}
      </ul>
      <ErrorNote error={members.error ?? setRole.error ?? remove.error} />
    </div>
  )
}

function ShareLink({ board }: { board: Board }) {
  const setAccess = useSetLinkAccess(board.id)
  const [copied, setCopied] = useState(false)
  const url = `${window.location.origin}/boards/${board.id}`

  const copy = async () => {
    await navigator.clipboard.writeText(url)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="space-y-2 border-t pt-4">
      {board.role === 'owner' && (
        <label className="flex items-center justify-between gap-2">
          Anyone with the link
          <Select
            value={board.linkAccess}
            disabled={setAccess.isPending}
            onChange={(event) => setAccess.mutate(event.target.value as LinkAccess)}
          >
            <option value="none">No access</option>
            <option value="viewer">Can view</option>
            <option value="editor">Can edit</option>
          </Select>
        </label>
      )}
      <div className="flex gap-2">
        <Input readOnly aria-label="Board link" value={url} onFocus={(event) => event.target.select()} />
        <Button variant="outline" onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {board.linkAccess === 'none'
          ? 'Only the people above can open this link.'
          : 'People who open the link join the board, and keep their access if you turn the link off.'}
      </p>
      <ErrorNote error={setAccess.error} />
    </div>
  )
}

type RoleSelectProps = { label: string; value: InviteRole; onChange: (role: InviteRole) => void }

function RoleSelect({ label, value, onChange }: RoleSelectProps) {
  return (
    <Select aria-label={label} value={value} onChange={(event) => onChange(event.target.value as InviteRole)}>
      <option value="editor">Can edit</option>
      <option value="viewer">Can view</option>
    </Select>
  )
}

function Select({ className, ...props }: ComponentProps<'select'>) {
  return (
    <select
      className={cn(
        'h-9 shrink-0 rounded-lg border border-input bg-card px-2 text-heading outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
        className
      )}
      {...props}
    />
  )
}
