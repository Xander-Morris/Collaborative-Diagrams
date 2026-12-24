import { useState, type FormEvent } from 'react'
import { Popover } from '@base-ui/react/popover'
import { useDeleteAccount, useLogOut, useMe } from '@/src/api/auth'
import { Avatar } from './Avatar'
import { ErrorNote } from './ErrorNote'
import { Field } from './Field'
import { Button } from './ui/button'

/** Who is logged in, and the ways out. */
export function AccountMenu() {
  const me = useMe()
  const logOut = useLogOut()
  const [deleting, setDeleting] = useState(false)
  return (
    <Popover.Root onOpenChange={() => setDeleting(false)}>
      <Popover.Trigger
        aria-label="Account"
        title={me.displayName}
        className="rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <Avatar name={me.displayName} color={me.color} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={8} className="z-20">
          <Popover.Popup className="w-60 rounded-xl border bg-popover p-4 text-sm shadow-md outline-none">
            <Popover.Title className="truncate font-medium text-heading">{me.displayName}</Popover.Title>
            <p className="truncate text-muted-foreground">{me.email}</p>
            {deleting ? (
              <DeleteAccount onCancel={() => setDeleting(false)} />
            ) : (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3 w-full"
                  disabled={logOut.isPending}
                  onClick={() => logOut.mutate()}
                >
                  Log out
                </Button>
                <ErrorNote error={logOut.error} />
                <Button variant="ghost" size="sm" className="mt-1 w-full" onClick={() => setDeleting(true)}>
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

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    remove.mutate({ password: String(new FormData(event.currentTarget).get('password')) })
  }

  return (
    <form onSubmit={onSubmit} className="mt-3 space-y-3 border-t pt-3">
      <p>
        This deletes your account and every board you own, for everyone on them. What you drew on other people's boards
        stays, credited to “Deleted user”. This can't be undone.
      </p>
      <Field
        label="Password"
        name="password"
        type="password"
        autoComplete="current-password"
        maxLength={72}
        autoFocus
      />
      <ErrorNote error={remove.error} />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={remove.isPending}>
          Cancel
        </Button>
        <Button type="submit" variant="destructive" size="sm" disabled={remove.isPending}>
          Delete my account
        </Button>
      </div>
    </form>
  )
}
