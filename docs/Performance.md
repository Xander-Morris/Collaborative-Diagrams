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
- **Servers can overlap.** The newest snapshot is always the one used, even if an older one is saved after it.
- **A few old ones are kept.** One from every 5,000 edits (ten times the interval) stays, for opening
  [earlier versions](History.md#earlier-versions). The rest are deleted as newer ones are saved.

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

Nothing was lost, rejected, or disconnected in any run. The jump at 2,500 turned out to be the load test, not the server:
one process couldn't read the messages fast enough. With the same 500 people spread over five processes, for 6 seconds:

| Edits per second | Messages delivered per second | Median | 95th percentile | 99th percentile |
| ---------------- | ----------------------------- | ------ | --------------- | --------------- |
| 3,500            | 35,000                        | 5 ms   | 15 ms           | 19 ms           |
| 6,000            | 60,000                        | 4 ms   | 15 ms           | 19 ms           |

These are from before search was added, which also reads every edit, and before the change below. Repeating the last row
with search but without that change gave 99th percentiles of 35 to 71 ms.

## Messages aren't compressed

Browsers offer to compress WebSocket messages, and Tomcat accepts whenever they do. But it compresses a message again for
each person it goes to, and takes new memory each time. With 10 people on a board, one edit is compressed 10 times. In a
profile, this was 94% of all the memory the server allocated, to shorten messages of only a few hundred bytes.

So `sync/WebSocketConfig` hides the offer from Tomcat. The cost is that opening a large board sends more data, because
that first message would have gained from it.

### Results

Search was on, and the load test was split over 5 or 10 processes. Nothing was lost, rejected, or disconnected.

| People | Edits per second | Compressed | Seconds | Median | 95th percentile | 99th percentile |
| ------ | ---------------- | ---------- | ------- | ------ | --------------- | --------------- |
| 500    | 10,000           | Yes        | 6       | 4.6 s  | 6.1 s           | 6.4 s           |
| 500    | 10,000           | No         | 6       | 7 ms   | 13 ms           | 16 ms           |
| 500    | 10,000           | No         | 20      | 8 ms   | 15 ms           | 39 ms           |
| 1,000  | 10,000           | No         | 30      | 18 ms  | 35 ms           | 49 ms           |
| 1,000  | 15,000           | No         | 6       | 25 ms  | 45 ms           | 60 ms           |

At 15,000 edits a second, 150,000 messages a second are delivered. The compressed row is a server that can't keep up, so
its times only grow the longer it runs.

## Many edits on one board

Edits to one board are saved one after another, because each builds on the one before. If each had its own transaction, a
busy board would have to wait for the database every time.

So edits that arrive while the database is busy with their board are saved together, up to 100 in one transaction. Nobody
waits for a batch to fill: on a quiet board, each edit is still saved at once.

- **Refusing one edit leaves the others.** Each is checked in order, against the board as the edits before it left it.
- **Nobody sees an edit before it is saved**, as before.
- **If saving a batch fails, each edit is tried alone**, so one that can't be saved disconnects only its sender.

`sync/Room` collects the edits and `sync/OperationCommitter` saves them.

### Results

20 people on each of 5 boards, spread over five processes, for 6 seconds. The figures are averages of the five boards.

| Edits per second on each board | Batches | Median | 95th percentile | 99th percentile |
| ------------------------------ | ------- | ------ | --------------- | --------------- |
| 600                            | No      | 6 ms   | 14 ms           | 16 ms           |
| 600                            | Yes     | 5 ms   | 14 ms           | 20 ms           |
| 900                            | No      | 9 ms   | 52 ms           | 64 ms           |
| 900                            | Yes     | 5 ms   | 17 ms           | 29 ms           |

At 900, batches also cut the database's transactions from about 50,000 to 24,000. At 600 or fewer edits a second on one
board, they make no real difference here. A database on another computer takes longer to answer, so they should start to
help sooner there, but that hasn't been measured.

### When people fight over one shape

In the other tests, each person moves a shape of their own. Here, all 10 people on a board drag the same one. 500 people
on 50 boards, 2,000 edits a second, three runs of 6 seconds each:

| Shapes on each board | Median          | 95th percentile | 99th percentile |
| -------------------- | --------------- | --------------- | --------------- |
| 10, one each         | 1.8 to 2.3 ms   | 12 to 13 ms     | 15 to 18 ms     |
| 1, shared by all     | 1.7 to 2.4 ms   | 12 to 13 ms     | 16 to 19 ms     |

Clashing costs nothing extra, because edits are put in order by board and not by shape. The price is paid by every busy
board instead: two people editing different corners wait for each other just the same.

Nothing was rejected, and every person ended with the shape exactly where someone opening the board afterwards sees it.
That place is where the last saved edit put it. The moves before it are in the history, but nobody's moves are combined.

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

Percentiles from several processes can't be averaged into one. Only a run from a single process gives exact figures for
everybody in it. The runs with shared shapes, and those in [Search.md](Search.md#losing-kafka), are from one process.

## Measuring it yourself

Start the backend with `SPRING_PROFILES_ACTIVE` set to `fake-login`, and run `node scripts/fake-login.mjs` beside it, so
that the script can log in. It makes an account and its own boards, and deletes the boards afterwards. Use a database you don't mind testing in, and don't run it against a
server other people are using.

The script does everything as one person, so start the backend without [rate limits](RateLimiting.md) too. Otherwise it
measures those:

```powershell
$env:EDITS_PER_SECOND = "1000000"; $env:EDIT_BURST = "1000000"
$env:REQUESTS_PER_SECOND = "1000000"; $env:REQUEST_BURST = "1000000"
```

Then run it:

```powershell
$env:API_URL = "http://localhost:8081"
node scripts/load-test.mjs cold   # opening boards, about a minute
node scripts/load-test.mjs live   # many people at once
node scripts/load-test.mjs search # how soon new text can be found, see Search.md
node scripts/load-test.mjs outage # many people at once while Kafka is gone, see Search.md
```

| Setting                               | Default          | Meaning                                                                                |
| ------------------------------------- | ---------------- | -------------------------------------------------------------------------------------- |
| `SIZES`                               | 1000,10000,50000 | `cold`: edits in each board's history                                                  |
| `TRIALS`                              | 9                | `cold`: times each board is opened                                                     |
| `PEOPLE`, `SECONDS`                   | 5, 20            | `search`: people who each write on their own board and search for it, and for how long  |
| `BOARDS`, `PEOPLE`, `RATE`, `SECONDS` | 50, 10, 2, 20    | `live`, `outage`: boards, people on each, edits a second by each person, and how long to measure |
| `SHAPES`                              | same as `PEOPLE` | `live`, `outage`: shapes on each board. With fewer than people, they move the same ones |
| `KAFKA_END`                           | kill             | `outage`: `kill` crashes Kafka, and `stop` shuts it down properly                      |

`outage` stops and starts the Kafka container from `compose.yaml`, so the backend needs the `kafka` profile and that
Kafka. `SECONDS` is how long it measures before the outage, and again during it.

`live` and `outage` also check the boards themselves. `outOfOrder` counts edits that arrived out of turn, and
`peopleWithADifferentBoard` counts people who ended with a shape somewhere else than a newcomer sees it. Both should be 0.
"Own edit confirmed" counts from when an edit was due, and "same, from sending" leaves out the script's own late timers.

One process can keep up with about 25,000 messages a second. Beyond that it measures itself, so start several at the same
time, each with fewer `BOARDS`.

To test several servers that share a database, list them all in `API_URL`, separated by commas.

To see the time without snapshots, start the backend with `$env:SNAPSHOT_INTERVAL = "1000000000"`.
