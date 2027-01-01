# Search

The search box above your boards finds boards by their title and by the text on them. Clicking a piece of text opens the
board with that shape selected and in view.

| Request              | Answer                                                                         |
| -------------------- | ------------------------------------------------------------------------------ |
| `GET /api/search?q=` | Up to 20 boards, those edited last first, with up to 3 matching texts from each |

- **Each word matches from its start**, so `retr pay` finds "Payment retries". A text has to have all the words.
- **Titles match anywhere in them**, and a new title can be found at once.
- **Only boards on your list are searched.** That is checked during the search, so someone who loses access to a board
  stops finding it right away.

Searching itself is done by Postgres, in a table with the text on every board, `board_text`. Most of this page is about
how edits get into that table, which is what Kafka is for.

## Why Kafka

Kafka is used here to store a log of messages containing edit information. Programs add to the end of it, and others read it in order, each at its own pace. It suits this for four reasons:

- **Search may be a moment behind, but editing may not wait.** With Kafka in between, saving an edit doesn't depend on
  search. If search is slow or down, its edits wait in Kafka, and people drawing don't notice.
- **The order of edits matters, but only within a board.** If a shape is renamed twice, the second name has to win. Kafka
  keeps messages with the same key in order, and the key here is the board. Different boards are handled at the same time.
- **Servers can share the work.** Kafka divides the boards between however many servers there are, and gives a crashed
  server's boards to the others.
- **More can be built on the same edits.** A list of recent activity, for example, could read them too, without a change
  to editing or search, and neither would slow down the other.

**This app doesn't need Kafka at its size.** Postgres alone does the job, and [that is how the live site runs](#without-kafka).
Kafka starts to pay off with several readers and more edits than one server can index. It is here to show how that would
work, and the app is built so that the choice is one setting.

## Why not something simpler

| Instead of Kafka                                 | Why not                                                                                                                 |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Updating search in the same step as the edit     | Every edit would take longer, and a problem with search would stop people from drawing                                  |
| `LISTEN` and `NOTIFY`, as between servers        | A message is lost when nobody is listening. That is fine for [live edits](SeveralServers.md), which have another way to catch up |
| A table of jobs, as for [exports](Exports.md)    | A job is done once, by one worker. Edits have to stay in order, and several programs may want each one                   |
| Reading the saved edits straight from Postgres   | This is the best alternative, and what happens without Kafka. Sharing the work and adding readers would be ours to build |

**Live editing doesn't go through Kafka either.** Edits already have one order, from the lock on their board in Postgres,
and reach other people within milliseconds. Kafka would add a step without solving anything.

## How it works

Say someone renames a shape to "Payment retries", and it is edit 812 on that board.

1. **The edit is saved** in `board_op`, as always, and everyone on the board sees it. The server makes a note that this
   board has something new. That is all editing has to do with search.
2. **`SearchFeed` picks up the note** on a thread of its own. `KafkaDelivery` reads the edits after the last one it sent,
   adds them to the Kafka topic `board-edits`, and waits until Kafka has them. Then it saves 812 as the last one sent.
3. **`EditConsumer` receives the edit** from Kafka, perhaps on another server, and hands it to `SearchIndex`.
4. **`SearchIndex` updates the text of that shape**, and saves 812 as the last edit in the index. Both happen in one
   transaction, so the text and the number always agree.

**No edit can be missed in step 2**, because the list that is sent from is `board_op` itself. A common mistake is to save
something and then send a message about it. If the server stops in between, the message never goes out. Here, what is saved
is also what is still to be sent. This is known as the outbox pattern.

**Edits never wait for the index**, not even for a lock. `board_text` refers to `board_search`, which has the two numbers
for each board, and not to `board`. Otherwise Postgres would lock the board while adding text, and that is the same lock
that every edit takes.

## When something goes wrong

Kafka promises to deliver every message at least once, so some can come twice. The number of each edit takes care of that:

| The next edit in the index should be 812, and what arrives is | What happens                                                |
| ------------------------------------------------------------- | ----------------------------------------------------------- |
| 812                                                           | It is added                                                 |
| 811 or lower                                                  | It is in the index already, so it is skipped                |
| 815                                                           | Edits 812 to 814 are read from `board_op` first, then added |

- **Kafka is down:** editing goes on. The server tries again after 1 second, then 2, and so on up to a minute, or as soon
  as there is another edit.
- **The database is down** while indexing: the same edits are tried until it works. Kafka keeps the rest for 7 days.
- **A server stops** before it has sent everything: when any server starts, and every hour, it looks for boards with
  edits that were never sent.
- **A server crashes** while indexing: after 10 seconds, Kafka gives its boards to another. What was half done is done again.
- **A message can't be read:** it is logged and skipped. The board's next edit shows that one is missing, as in the table.
- **The index is wrong or lost:** run `TRUNCATE board_search CASCADE` and restart the server. The index is only a copy, so
  it is made again from `board_op`.

`SearchTest` repeats, drops, and shuffles messages at random, and then checks that the index has exactly the text that is
on the board. `KafkaSearchTest` goes the whole way through a real Kafka.

## Without Kafka

Free Kafka hosting is hard to find, and [the live site has to be free](Deploying.md). So Kafka is off unless the `kafka`
profile is on. `DirectDelivery` then takes the place of `KafkaDelivery` and hands edits straight to `SearchIndex`.

Everything else is the same: the background thread, the numbers, and catching up after a crash. Edits wait in `board_op`
instead of in Kafka. Kafka can be turned on later, and only edits that aren't in the index yet are sent.

[RunningInstructions.md](RunningInstructions.md#search-with-kafka) shows how to turn it on.

## How long it takes

From when an edit is saved until a search finds it, on the computer described in
[Performance.md](Performance.md#reading-these-numbers):

| Other edits per second | Kafka | Median | 95th percentile | 99th percentile |
| ---------------------- | ----- | ------ | --------------- | --------------- |
| None                   | No    | 5 ms   | 8 ms            | 10 ms           |
| None                   | Yes   | 9 ms   | 12 ms           | 13 ms           |
| 1,000 on 50 boards     | No    | 30 ms  | 64 ms           | 73 ms           |
| 1,000 on 50 boards     | Yes   | 94 ms  | 199 ms          | 230 ms          |

Kafka is slower here, since it is an extra step. What it gives is above, and isn't speed.

**With the only server killed** right after saving an edit, it could be found about 12 seconds after the server was
started again. Most of that is Kafka waiting to be sure that the old one is gone.

`node scripts/load-test.mjs search` measures the table. For the rows with other edits, run `live` at the same time.

### Losing Kafka

500 people on 50 boards made 1,000 edits a second the whole time, while Kafka went away and came back. From sending an edit
until its sender heard that it was saved, in four runs:

| Kafka        | Median        | 99th percentile |
| ------------ | ------------- | --------------- |
| Running      | 1.8 to 1.9 ms | 5 to 83 ms      |
| Gone         | 1.8 ms        | 4 to 13 ms      |
| Catching up  | 1.9 to 2.3 ms | 8 to 115 ms     |

Saving is no slower without Kafka. The 99th percentiles differ a lot from run to run, also while Kafka is running, so they
don't show more than that. No edit was lost.

Then, how long until the last text written during the outage could be found on all 50 boards, in two runs of each:

| Kafka was                          | Ready after being started | Everything found after that |
| ---------------------------------- | ------------------------- | --------------------------- |
| Shut down properly (`stop`)        | 3.4 and 3.8 s             | 3.4 and 1.6 s               |
| Killed, as in a crash (`kill`)     | 13.2 and 13.3 s           | 3.4 and 3.8 s               |

Catching up takes a few seconds, most of it the servers dividing the boards between them again. After a crash, Kafka itself
needs about 10 seconds more, because it waits until it is sure that its earlier self is gone. With several Kafka servers,
another would take over instead, but that hasn't been measured.

`node scripts/load-test.mjs outage` measures this. See [Performance.md](Performance.md#measuring-it-yourself).

## Limits

- Words match only from their start. That includes languages written without spaces, such as Chinese, where a whole phrase
  counts as one word.
- There is no allowance for typing mistakes.
- A deleted text is gone from search in a moment, but stays in Kafka for up to 7 days.
- Kafka has 6 partitions, so at most 6 threads can index at once. Each server uses 3.
