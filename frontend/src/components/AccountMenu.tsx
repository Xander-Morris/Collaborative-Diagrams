import { Popover } from '@base-ui/react/popover'
import { useLogOut, useMe } from '@/src/api/auth'
import { Avatar } from './Avatar'
import { ErrorNote } from './ErrorNote'
import { Button } from './ui/button'

/** Who is logged in, and a way out. */
export function AccountMenu() {
  const me = useMe()
  const logOut = useLogOut()
  return (
    <Popover.Root>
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
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
