import { Popover } from '@base-ui/react/popover'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation } from '@tanstack/react-router'
import { meQuery, useLogOut } from '@/src/api/auth'
import { Avatar } from './Avatar'
import { ErrorNote } from './ErrorNote'
import { Button, buttonVariants } from './ui/button'

/** Log in and sign up for guests, or who is logged in and a way out. */
export function AccountMenu() {
  const { data: me } = useQuery(meQuery)
  const { pathname } = useLocation()
  const logOut = useLogOut()
  if (!me) return null

  if (me.guest) {
    return (
      <>
        <Link to="/login" search={{ redirect: pathname }} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
          Log in
        </Link>
        <Link
          to="/signup"
          search={{ redirect: pathname }}
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
        >
          Sign up
        </Link>
      </>
    )
  }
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
