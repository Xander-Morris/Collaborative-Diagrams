# Rate limiting

One person can't flood the server, whether through a bug, a script, or on purpose. Each person has two limits, which all
their tabs and their [AI](AiDrawing.md) share:

| What         | At once | Then, each second | Past that                                    |
| ------------ | ------- | ----------------- | -------------------------------------------- |
| Edits        | 200     | 50                | They wait their turn. None are lost          |
| API requests | 500     | 20                | Refused with a 429 and a `Retry-After` header |

Drawing by hand stays far below this. Dragging a shape saves one edit, when it is let go. Holding down a key makes about 30
a second.

## How it works

Think of a bucket of tokens. Each edit takes one, and the bucket refills steadily until it is full. A full bucket allows a
burst, and an empty one allows only as much as it refills. [Bucket4j](https://bucket4j.com) does the counting, and
`ratelimit/RateLimitingService` keeps a bucket for each person.

- **People are told apart by their account.** That comes from the signed ticket or the login session, never from anything
  the browser could make up.
- **Edits and requests are counted apart**, so a lot of drawing never stops a page from loading.
- **Buckets are forgotten** a minute after they would have filled up again, so memory doesn't keep growing. Any sooner, and
  someone could get a full bucket early by waiting for theirs to be forgotten.

## Why edits wait instead of being refused

The browser takes back an edit that the server refuses, because that normally means it clashed with something. Refusing
one for being too fast would lose real work. It could easily happen, too: someone who comes back online sends everything
they did while offline at once.

So `sync/SyncHandler` waits before it handles the edit, and doesn't read that connection's next message until it is done.
The edits stay in order, the browser needs no special code, and nobody else is held up. Each connection's wait is on a
virtual thread, which costs very little.

Requests aren't like that. The browser can simply ask again, so they are refused at once.

## Why not Redis

Counting in Redis would give several servers one shared count, but every edit would have to wait for the network, and there
would be one more thing that can break. The live site is one server. With [several](SeveralServers.md), each counts for
itself, so someone connected to two could go twice as fast. That still stops a flood, which is all this is for.

## Limits

- Restarting the server fills every bucket.
- Pointer movements aren't limited. They are never saved, and are the first thing dropped for anyone who can't keep up.
- Logging in isn't limited, because nobody is logged in yet at that point.
- It doesn't protect against an attack from many accounts or computers. That is a job for the host.

## Settings

`EDITS_PER_SECOND`, `EDIT_BURST`, `REQUESTS_PER_SECOND`, and `REQUEST_BURST`. The load test does everything as one person,
so it needs them [raised](Performance.md#measuring-it-yourself).
