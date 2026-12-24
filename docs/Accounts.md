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
- A network address can cause at most 20 codes an hour, so one visitor can't send mail to many strangers. Finished sign
  ups don't count, so an office or a class can share an address.
- A request over a limit is refused before its password and code are hashed. Hashing is slow on purpose, so a stranger
  could otherwise keep the server busy with requests that get nowhere.
- Reloading the page loses the sign up, so the person starts again.
- Accounts made before this existed were never checked, and still work.

Without a mail server, emails are saved in `.local/mail` and printed in the backend's log.
[RunningInstructions.md](RunningInstructions.md) shows how to send real ones.

## Forgetting a password

"Forgot your password?" on the log in page emails an 8-digit code. Entering it with a new password changes the password
and logs in.

- **The limits are the ones for sign-up codes**: 15 minutes, 5 guesses, 5 codes an hour for an email, and 20 for a
  network address. The code is longer because there is an existing account to win by guessing for months.
- **The page doesn't say whether an email has an account.** Without one, no email is sent, but the answer is the same.
  Signing up does say when an email is taken, so this isn't a secret from someone determined.
- **Every other browser is logged out**, because whoever made the reset necessary may still be logged in. Boards they
  have open disconnect at once, on every server, and ask them to log in again. Changes they hadn't saved wait in the tab.
- **It ends a login lock** on that email, so guessing at someone's password can't keep them out for long.
- Codes sent earlier stop working once one has been used.

Each account has a number that goes up with every reset, `login_version`. Sessions and the tickets that open boards carry
the number from when they were made, and a board refuses any that don't match. So a ticket fetched just before a reset is
useless after it.

## Guessing passwords

Wrong passwords are counted for 15 minutes from the first one. After too many, every login is refused until the 15
minutes are over, even with the right password. Logging in successfully doesn't count.

| Counted per     | Limit | Stops                                                              |
| --------------- | ----- | ------------------------------------------------------------------ |
| Email           | 10    | Guessing one person's password, even from many computers           |
| Network address | 50    | Trying common passwords on many accounts. Offices share an address |

- An email without an account is limited in the same way, so the limit doesn't reveal who has one.
- The attempt is counted before the password is checked, so sending many guesses at once doesn't help.
- The counts are in the `login_attempts` table, so several servers share them and a restart doesn't clear them.
- Someone could lock another person out on purpose by guessing at their email. It only stops new logins: browsers that
  are already logged in keep working.

Behind a proxy, the visitor's address is the last public one in the `X-Forwarded-For` header, because anything before it
could be made up. This expects one proxy on a private network. With another public proxy in front, such as Cloudflare,
its addresses must be added to `server.tomcat.remoteip.internal-proxies`, or its visitors share a limit.
The limit on sign-up codes uses the same address.

## Staying logged in

People stay logged in until they log out, or don't visit for 90 days. There is no "remember me" box, because it always
does.

Both halves of a login last 90 days: the session in Postgres and the cookie in the browser. The app asks `/api/me` who
is logged in each time it opens, and the reply sends the cookie again, so every visit starts the 90 days over. Someone
who is remembered goes from the home page straight to their boards.

Logging out ends the session on the server, so a copied cookie stops working too.

## Deleting an account

"Delete account" in the account menu asks for the password again, in case the computer was left logged in. Wrong ones
count towards the same limit as logging in.

- **Boards they own are deleted for everyone**, and close at once for anyone who has them open.
- **They leave everyone else's boards, but what they drew stays.** A board is stored as the list of its edits, so
  taking theirs out would break it. History credits those edits to "Deleted user".
- **Every login ends**, on every browser and server.
- **The name, email, and password are erased.** The empty `app_user` row stays, because the edits refer to it. The email
  can be used to sign up again, which makes a new account with nothing in it. A sign up for that email that was never
  finished may hold it until codes are next cleaned up, an hour or more later.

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

## Where the code is

- Backend: `auth/AuthService` signs people up, checks passwords, and deletes accounts, and `auth/AuthController` keeps them logged in.
  `auth/LoginAttempts` limits password guesses, `auth/PendingSignUps` and `auth/PasswordResets` hold the codes,
  `auth/CodeLimits` limits them, and `web/Mailer` sends them. `board/BoardService` checks every role.
  It also removes the boards of a deleted account.
- Frontend: `requireUser` in `api/auth.ts` guards the pages that need an account. The rest is in `components/AuthForm`,
  `ResetPassword`, `AccountMenu`, and `ShareMenu`.
