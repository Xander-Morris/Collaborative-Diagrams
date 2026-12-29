import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Popover } from '@base-ui/react/popover'
import { confirmLogOut, useDeleteAccount, useLogOut, useMe } from '@/src/api/auth'
import { Avatar } from './Avatar'
import { ErrorNote } from './ErrorNote'
import { Button, buttonVariants } from './ui/button'

/** Who is logged in, and the ways out. */
export function AccountMenu() {
  const me = useMe()
  const logOut = useLogOut()
  const [page, setPage] = useState<'menu' | 'delete'>('menu')
  return (
    <Popover.Root onOpenChange={() => setPage('menu')}>
      <Popover.Trigger
        aria-label="Account"
        title={me.displayName}
        className="rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <Avatar name={me.displayName} color={me.color} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={8} className="z-20">
          <Popover.Popup className="w-60 rounded-xl border bg-popover p-4 text-sm shadow-md outline-none popup">
            <Popover.Title className="truncate font-medium text-heading">{me.displayName}</Popover.Title>
            <p className="truncate text-muted-foreground">{me.email}</p>
            {page === 'delete' && <DeleteAccount onCancel={() => setPage('menu')} />}
            {page === 'menu' && (
              <>
                <Link
                  to="/connect"
                  className={buttonVariants({ variant: 'outline', size: 'sm', className: 'mt-3 w-full' })}
                >
                  Connect an AI
                </Link>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-1 w-full"
                  disabled={logOut.isPending}
                  onClick={async () => (await confirmLogOut(me.id)) && logOut.mutate()}
                >
                  Log out
                </Button>
                <ErrorNote error={logOut.error} />
                <Button variant="ghost" size="sm" className="mt-1 w-full" onClick={() => setPage('delete')}>
                  Delete account
                </Button>
              </>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

function DeleteAccount({ onCancel }: { onCancel: () => void }) {
  const remove = useDeleteAccount()

  return (
    <div className="mt-3 space-y-3 border-t pt-3">
      <p>
        This deletes your account and every board you own, for everyone on them. What you drew on other people's boards
        stays, credited to “Deleted user”. This can't be undone.
      </p>
      <ErrorNote error={remove.error} />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={remove.isPending}>
          Cancel
        </Button>
        <Button variant="destructive" size="sm" onClick={() => remove.mutate()} disabled={remove.isPending}>
          Delete my account
        </Button>
      </div>
    </div>
  )
}
