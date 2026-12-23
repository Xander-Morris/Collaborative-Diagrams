# Accounts and sharing

## Guests and accounts

Nobody has to sign up. Opening the boards page creates a guest, whose boards last 24 hours.

Signing up adds a name, email, and password to that guest, so they keep their boards and nothing expires. Logging in to
an existing account moves the guest's boards into it. Where both were already on a board, the stronger role wins.

Passwords are stored as BCrypt hashes. The login itself is a session cookie, kept in Postgres, so it survives a backend
restart.

## Sharing a board

The Share button on a board shows who is on it. The owner can also:

- **Invite by email.** The person must already have an account. The board appears in their list. No email is sent.
- **Share a link** that lets anyone view or edit. Whoever opens it joins the board, and keeps their access if the link is
  later turned off. Guests can join this way.
- **Change a role or remove someone.**

| Role   | Can do                                         |
| ------ | ---------------------------------------------- |
| Viewer | See the board and who is on it                 |
| Editor | Also draw, and rename the board                |
| Owner  | Also share and delete it. A board has only one |

Everyone but the owner can leave a board from their list.

A private board looks the same as a missing one, so its address reveals nothing. Someone who is logged out sees "Board
not found" too, with a link to log in and come back.

## Working together

The header shows who else has the board open. Everyone sees each other's named pointer, and shapes move on every screen
while they are dragged or resized. Text appears when someone finishes typing.

Edits made offline are sent on reconnecting. Role changes reach open boards at once.

Pointers and half-finished drags travel over the same connection as edits, but are never saved. Each update replaces the
last, so the server skips them for anyone whose connection is falling behind. They only reach people connected to the
same server, which matters if the backend ever runs as several. `sync/presence.ts` handles them in the browser, and
`sync/Room` on the server.

## Not there yet

- Emails aren't verified, so someone could sign up with an address that isn't theirs and receive its invites.
- There is no password reset.
- Login attempts aren't limited.

The first and last need solving before the app is public.

## Where the code is

- Backend: `auth/AuthService` signs people up and in. When a guest gets an account it publishes `GuestSignedIn`, which
  `board/BoardService` uses to move their boards. `BoardService` also checks every role.
- Frontend: `components/AuthForm`, `AccountMenu`, and `ShareMenu`.
