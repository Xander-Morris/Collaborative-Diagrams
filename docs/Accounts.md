# Accounts and sharing

## Accounts

Everyone needs an account: a username, an email, and a password. Usernames can contain spaces and be shared by several
people; only the email has to be unique. Opening a board or the board list while logged out leads to the log in page, and then
back to where the person was going.

Passwords are stored as BCrypt hashes. The login itself is a session cookie, kept in Postgres, so it survives a backend
restart.

## Proving an email is yours

Signing up sends a 6-digit code to the email, and the account is only created once that code is entered. Until then the
sign up waits in the `pending_sign_up` table, where it can't log in, be invited to a board, or stop anyone else from
using the address.

It is a code rather than a link so that nobody can be tricked into finishing someone else's sign up. If a stranger signs
up with your email and their password, the code reaches you, but it only works on the stranger's page.

- A code works for 15 minutes and allows 5 guesses.
- An email is sent at most 5 codes an hour. This limits guessing, and unwanted mail.
- Reloading the page loses the sign up, so the person starts again.
- Accounts made before this existed were never checked, and still work.

Without a mail server, emails are saved in `.local/mail` and printed in the backend's log.
[RunningInstructions.md](RunningInstructions.md) shows how to send real ones.

## Staying logged in

People stay logged in until they log out, or don't visit for 90 days. There is no "remember me" box, because it always
does.

Both halves of a login last 90 days: the session in Postgres and the cookie in the browser. The app asks `/api/me` who
is logged in each time it opens, and the reply sends the cookie again, so every visit starts the 90 days over. Someone
who is remembered goes from the home page straight to their boards.

Logging out ends the session on the server, so a copied cookie stops working too.

## The old guest mode

People used to be able to draw without an account, on boards that lasted 24 hours. The migration `V4__remove_guests.sql`
logs every guest out and deletes the boards that had already expired. Other guest boards stay for anyone with an account
who had joined them. Nobody can log in as their owner any more.

## Sharing a board

The Share button on a board shows who is on it. The owner can also:

- **Invite by email.** The person must already have an account. The board appears in their list. No email is sent.
- **Share a link** that lets anyone view or edit. Whoever opens it joins the board, and keeps their access if the link is
  later turned off. Someone without an account signs up first.
- **Change a role or remove someone.**

| Role   | Can do                                         |
| ------ | ---------------------------------------------- |
| Viewer | See the board and who is on it                 |
| Editor | Also draw, and rename the board                |
| Owner  | Also share and delete it. A board has only one |

Everyone but the owner can leave a board from their list.

A private board looks the same as a missing one, so its address reveals nothing.

## Working together

The header shows who else has the board open. Everyone sees each other's named pointer, and shapes move on every screen
while they are dragged or resized. Text appears when someone finishes typing.

Edits made offline are sent on reconnecting. Role changes reach open boards at once.

Pointers and half-finished drags travel over the same connection as edits, but are never saved. Each update replaces the
last, so the server skips them for anyone whose connection is falling behind. `sync/presence.ts` handles them in the
browser, and `sync/Room` on the server. All of this also works between people connected to different servers, as
[SeveralServers.md](SeveralServers.md) explains.

## Not there yet

- There is no password reset.
- Login attempts aren't limited.

Login attempts need a limit before the app is public.

## Where the code is

- Backend: `auth/AuthService` signs people up and checks passwords, and `auth/AuthController` keeps them logged in.
  `auth/PendingSignUps` holds the limits on codes, and `web/Mailer` sends them.
  `board/BoardService` checks every role.
- Frontend: `requireUser` in `api/auth.ts` guards the pages that need an account. The rest is in `components/AuthForm`,
  `AccountMenu`, and `ShareMenu`.
