# Performance

## Opening a board

A board is stored as the list of every edit ever made to it, in `board_op`. The first person to open a board makes the
server rebuild it from that list and keep it in memory until the last person leaves. Rebuilding from the start would get
slower with every edit.

So the server saves a snapshot of the board every 500 edits, in `board_snapshot`. Opening a board loads the snapshot and
replays only the edits after it.

- **Snapshots are only a shortcut.** The edits are still the source of truth. If a snapshot is missing or old, the
  server replays more edits and saves a new one, which is how boards from before snapshots get theirs.
- **Editing doesn't wait for them.** They are saved in the background, and a failed save is only logged.
- **Servers can overlap.** A snapshot never replaces a newer one.

`SNAPSHOT_INTERVAL` changes the 500. A lower number means less to replay but more writing.

### Results

Median time from asking for a board that nobody has open to receiving it. The board has 200 shapes.

| Edits in its history | Without snapshots | With, nothing to replay | With, 499 edits to replay |
| -------------------- | ----------------- | ----------------------- | ------------------------- |
| 1,000                | 8.9 ms            | 3.3 ms                  | 6.3 ms                    |
| 10,000               | 52.8 ms           | 2.9 ms                  | 5.0 ms                    |
| 50,000               | 255.3 ms          | 2.7 ms                  | 5.2 ms                    |

The last column is the worst case, and those boards have 499 more edits than the first column says.

## Many people at once

500 people on 50 boards, each moving a shape on a steady schedule for 15 seconds. The time runs from when an edit was due
to when another person on the board received it, after it was saved.

| Edits per second | Messages delivered per second | Median | 95th percentile | 99th percentile |
| ---------------- | ----------------------------- | ------ | --------------- | --------------- |
| 1,000            | 10,000                        | 4.7 ms | 15 ms           | 19 ms           |
| 2,000            | 20,000                        | 4.2 ms | 21 ms           | 41 ms           |
| 2,500            | 25,000                        | 600 ms | 771 ms          | 799 ms          |

Nothing was lost, rejected, or disconnected in any run. Somewhere between 2,000 and 2,500 edits a second, the server
stops keeping up and edits wait in line. More database connections don't help: with 30 instead of 10, the median at 2,500
rose to 879 ms. What does limit it hasn't been found yet.

### On two servers

The same test with two servers sharing one database, and the people on each board split evenly between them. The times are
for edits that crossed from one server to the other. [SeveralServers.md](SeveralServers.md) explains how they get there.

| Edits per second | Messages delivered per second | Median  | 95th percentile | 99th percentile |
| ---------------- | ----------------------------- | ------- | --------------- | --------------- |
| 1,000            | 10,000                        | 6.4 ms  | 15 ms           | 20 ms           |
| 2,000            | 20,000                        | 11.7 ms | 29 ms           | 40 ms           |

Nothing was lost here either. This shows what crossing servers costs, not that two servers can do twice as much: they
shared one computer, and every edit still goes through the same database.

The table for one server is from before servers talked to each other. Repeated afterwards, its medians were 4.9 ms and
6.0 ms, and its 99th percentiles 40 ms and 26 ms, which is about how much runs differ anyway.

## Reading these numbers

They come from one machine, a Ryzen 9 5900X running Windows, with the server, Postgres, and the load test all on it.
There was no network delay, and they competed for the processor. Postgres had its normal durable settings. Each live row
is one run of 15 seconds, so expect other runs to differ a little.

The load test's own timers are up to about 20 ms late on Windows, which counts against the server in the 95th and 99th
percentiles.

## Measuring it yourself

Start the backend with `MAIL_HOST` set to a space, so that the script can read its sign-up code. It makes an account and
its own boards, and deletes the boards afterwards. Use a database you don't mind testing in, and don't run it against a
server other people are using.

```powershell
$env:API_URL = "http://localhost:8081"
node scripts/load-test.mjs cold   # opening boards, about a minute
node scripts/load-test.mjs live   # many people at once
```

| Setting                               | Default          | Meaning                                                                                |
| ------------------------------------- | ---------------- | -------------------------------------------------------------------------------------- |
| `SIZES`                               | 1000,10000,50000 | `cold`: edits in each board's history                                                  |
| `TRIALS`                              | 9                | `cold`: times each board is opened                                                     |
| `BOARDS`, `PEOPLE`, `RATE`, `SECONDS` | 50, 10, 2, 20    | `live`: boards, people on each, edits a second by each person, and how long to measure |

To test several servers that share a database, list them all in `API_URL`, separated by commas.

To see the time without snapshots, start the backend with `$env:SNAPSHOT_INTERVAL = "1000000000"`.
