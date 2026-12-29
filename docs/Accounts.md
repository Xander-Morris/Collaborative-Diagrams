# Accounts and sharing

## Accounts

Everyone needs an account, which they get by choosing "Sign up with Google" or "Sign up with GitHub". There are no
passwords, and the app never sends email. Opening a board or the board list while logged out leads to the log in page,
and then back to where the person was going.

The name and email come from Google or GitHub when the account is made, and don't follow later changes there. Names can
be shared by several people; only the email has to be unique. Someone without a name on GitHub gets their username.

Signing up and logging in are the same thing on the server: the first time makes the account. The two pages only differ
in their wording.

## How logging in works

1. The button leads to `/api/auth/start/google`, which sends the browser to Google.
2. Google asks the person, and sends the browser back to `/api/auth/finish/google` with a code.
3. The server trades the code for a token, and uses that to read the person's name and email. It then forgets the token.
4. The browser gets a session cookie and goes on to where it was going. The session is kept in Postgres, so it survives
   a restart.

Spring Security does most of this, including checking that the browser that comes back is the one that left. Someone who
cancels, or whose login fails, returns to the log in page, which says why.

## Whose account it is

An account remembers the id that Google or GitHub has for its owner, in `google_id` and `github_id`. An id never changes,
so it is looked for first.

An id the app hasn't seen is matched by email, so someone who signed up with Google can also log in with GitHub if both
have the same email. This is safe only because the email is proven:

- **Google** has to say that the email is verified.
- **GitHub** accounts can have several. Only the primary one counts, and it has to be verified.
- **Every other browser is logged out** when an account gets a new way to log in, and boards open there disconnect.
  Accounts from the app's earliest days had emails nobody checked, so whoever made one may not be the owner of the email.
- **An account already tied to a different id is refused**, even with the same email. Companies give old addresses to new
  people, who shouldn't get the previous person's boards.

Each account has a number, `login_version`, that goes up whenever its logins have to end. Sessions and the tickets that
open boards carry the number from when they were made. The server refuses any that don't match, on every request and
whenever a board is opened. The old sessions are deleted too, but a login has ended even if that fails.

## Accounts from when there were passwords

People used to sign up with an email, a password, and an emailed code. Those accounts still work: logging in with Google
or GitHub opens the one with the same email. Someone whose email is with neither can add it to a GitHub account and make
it the primary one there. The migration `V15__google_and_github.sql` deleted the passwords.

## Staying logged in

People stay logged in until they log out, or don't visit for 90 days. There is no "remember me" box, because it always
does.

Both halves of a login last 90 days: the session in Postgres and the cookie in the browser. The app asks `/api/me` who
is logged in each time it opens, and the reply sends the cookie again, so every visit starts the 90 days over. Someone
who is remembered goes from the home page straight to their boards.

Logging out ends the session on the server, so a copied cookie stops working too. It doesn't log out of Google or GitHub.

Someone who leaves for Google or GitHub and never comes back has a session too, which is deleted after 15 minutes.

## Deleting an account

"Delete account" in the account menu explains what will happen and asks again.

- **Boards they own are deleted for everyone**, and close at once for anyone who has them open.
- **They leave everyone else's boards, but what they drew stays.** A board is stored as the list of its edits, so
  taking theirs out would break it. History credits those edits to "Deleted user".
- **Every login ends**, on every browser and server.
- **The name, email, and Google and GitHub ids are erased.** The empty `app_user` row stays, because the edits refer to
  it. The same person can sign up again, which makes a new account with nothing in it.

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
| Editor | Also draw, and rename or describe the board    |
| Owner  | Also share and delete it. A board has only one |

Everyone but the owner can leave a board from their list.

A private board looks the same as a missing one, so its address reveals nothing.

## Working together

The header shows who else has the board open. Everyone sees each other's named pointer, and shapes move on every screen
while they are dragged or resized. Text appears when someone finishes typing.

Click the title of an open board to rename it. The button beside it has the description, and when the board was made and
last edited. Everyone on the board sees a new title or description at once. Search covers titles, but not descriptions.

Role changes reach open boards at once.

Pointers and half-finished drags travel over the same connection as edits, but are never saved. Each update replaces the
last, so the server skips them for anyone whose connection is falling behind. `sync/presence.ts` handles them in the
browser, and `sync/Room` on the server. All of this also works between people connected to different servers, as
[SeveralServers.md](SeveralServers.md) explains.

## Without a connection

An open board can still be edited when the connection drops. The edits are sent once it is back.

**Closing the tab doesn't lose them.** Each edit is stored in the browser (in IndexedDB) until the server answers it. The
next time that person opens the board, the edits from before are loaded first, and then sent along with any new ones. Until
then, the board is marked "Unsent changes" in their list.

- **Sending an edit twice is safe.** Each has an id made in the browser, and the server saves an id only once. So it doesn't
  matter if the tab closed just before the answer came, or if two tabs send the same edit.
- **Clashes are settled as always.** Edits are applied in the order the server gets them, and one that no longer makes
  sense is refused.
- **They belong to one account.** Someone else who logs in on the same browser doesn't get them. Logging out deletes them,
  after asking. A login that ends by itself leaves them.
- **If the browser can't store them**, such as when the disk is full, they last as long as the tab does, and closing it
  gives a warning.

`sync/unsent.ts` stores them, and `sync/engine.ts` decides when.

Some limits:

- Opening the app or a board needs a connection. Only a board that is already open works without one.
- Edits are sent only when that board is opened again, not from the board list.
- An old edit can replace a newer one, if both changed the same property of the same shape.
- Undo doesn't cover edits from before the board was opened again. The board's [history](History.md) does.
- A board can be marked although the server has everything, if it was closed before the answer came. Opening it clears that.

## Where the code is

- Backend: `auth/SecurityConfig` sends people to Google or GitHub and back, `auth/ProviderProfiles` asks who they are, and
  `auth/AuthService` finds or makes their account, and deletes accounts. `auth/AuthController` keeps them logged in.
  `board/BoardService` checks every role. It also removes the boards of a deleted account.
- Frontend: `requireUser` in `api/auth.ts` guards the pages that need an account. The rest is in `components/SignIn`,
  `AccountMenu`, and `ShareMenu`.
