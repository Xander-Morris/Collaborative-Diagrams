# Running several servers

Any number of backends can share one database, and people on the same board can be connected to different ones. They see
each other's edits, pointers, and names as if they were on the same server. This also covers deploys, when an old and a
new server briefly run side by side.

Give every server the same `TICKET_SECRET`. Otherwise a ticket from one won't open a connection on another.

## Edits are safe without any messages

Each edit takes a lock on its board in Postgres and gets the next number in the board's log, so two servers can never
disagree about the order. Before adding an edit, a server first reads any from the log that it hasn't seen.

What was missing is that a server only looked at the log when someone connected to it did something. Someone just
watching could be left behind.

## How servers tell each other

They use Postgres `LISTEN` and `NOTIFY`, which need nothing beyond the database that is already there. `sync/Peers` sends
and `sync/PeerListener` receives.

| Message   | Meaning                                                                              |
| --------- | ------------------------------------------------------------------------------------ |
| committed | The log of this board now goes up to this number. The other servers read what is new |
| people    | Everyone who has this board open on this server, and the newest edit it has          |
| pointer   | Where someone is pointing, or what they are dragging                                 |
| access    | Someone may have gained or lost access, so check everyone who is connected           |
| details   | The title, description, or sharing changed, so have browsers ask for them again       |
| loggedOut | Someone's earlier logins ended, so disconnect those from every board                 |

**A lost message does no lasting harm.** Every 10 seconds, each server reads what is new in the log of its open boards
and repeats who it has. That makes up for a dropped message, a cut connection, or a server that stopped right after saving
an edit. If a server isn't heard from for three check-ins, its people are taken off the board. `PEER_INTERVAL` changes the
10 seconds.

**Access changes and resets are the exception.** They are sent as part of the transaction that makes the change, so
they go out exactly when it is saved. A server that was cut off checks everyone when it reconnects.

## Keeping it cheap

- Postgres lets only one transaction with a `NOTIFY` commit at a time, across the whole database. Sending one with every
  edit would make all boards wait for each other. Edits are announced just after they are saved instead, by one thread
  that sends everything waiting as a single batch.
- Edits and pointers are only announced when another server has the same board open. A single server sends almost nothing.
- A server listens only while someone has a board open, so a database that scales to zero can still go idle. Listening
  uses one connection from the pool.

## Limits

- `LISTEN` needs a direct connection to Postgres. It doesn't work through a pooler in transaction mode, such as PgBouncer
  or the pooled address some hosts give you.
- Every server receives every message, and pointers are sent many times a second. With many servers and boards spread
  across all of them, pointers would be the first thing to move to something like Redis. Sending everyone on a board to the
  same server would avoid the problem.
- All edits still go through one database.
