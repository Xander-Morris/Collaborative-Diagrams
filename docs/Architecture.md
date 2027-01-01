# Architecture

This page is a map of the system. The linked pages explain each part in more detail.

## Pieces and data flow

```mermaid
flowchart LR
    Browser[React browser]
    Backend[Spring Boot backend]
    DB[(PostgreSQL)]
    Peers[Other backend instances]
    Kafka[Kafka, optional]

    Browser -->|HTTP: accounts, boards, search| Backend
    Browser <-->|WebSocket: edits and presence| Backend
    Backend <-->|boards, operation log, snapshots, sessions| DB
    Backend <-->|LISTEN / NOTIFY: committed edits and presence| Peers
    Backend -->|saved edits for indexing| Kafka
    Kafka -->|board edits| Backend
    Backend -->|search index| DB
```

Postgres is the source of truth for boards. `board_op` stores the ordered edit log; `board_snapshot` stores replaceable
checkpoints so opening a long-running board does not replay its entire history. Accounts and sharing live in the same
database. See [Accounts](Accounts.md), [History](History.md), and [Performance](Performance.md).

## Live synchronization

Each open board has a room on each backend instance that currently serves it. A room processes its work in order. When
an edit is committed, a transaction locks the board row, checks the edit against current state, assigns the next sequence
number, and saves the edit. That database lock is the ordering point across instances. The edit is broadcast only after
it is saved.

The browser applies local edits immediately and keeps them pending until acknowledged. When confirmed edits arrive, it
applies them in sequence and reapplies its pending edits on top. A retry carries the same operation ID, so the server can
acknowledge an edit that was saved before a connection dropped without saving it twice. After reconnecting, a client
gets the missing operations when it is close enough to the current sequence, or a snapshot otherwise. Pending edits
are kept in browser storage when available.

This provides one durable order per board and eventual convergence for connected clients whose edits are accepted.
Conflicting edits are resolved by applying them in that order using the rules in [protocol/resolve.json](../protocol/resolve.json).
It is not a CRDT: there is no guarantee that every user's intent survives a conflict. A rejected edit is reported to its
sender. If a client loses its local storage or is permanently denied access, its unacknowledged edits cannot be recovered
from the server.

For multiple backends, Postgres `LISTEN` / `NOTIFY` lets rooms exchange committed sequence numbers, presence, and access
changes. Periodic check-ins repair missed notifications and remove stale peers. Notifications make delivery prompt;
the durable operation log and periodic catch-up provide recovery. This requires a direct Postgres connection, not a
transaction-pooling proxy. See [SeveralServers](SeveralServers.md).

## Search pipeline

Search indexes board text in Postgres. By default, saved edits go directly to the indexer. With the `kafka` Spring
profile, an asynchronous feed publishes saved edits to Kafka and consumers update the same index. Kafka is optional and
does not participate in live collaboration or the edit transaction. The database log lets the feed retry after outages.
See [Search](Search.md).

## Running and measuring

The local setup, environment variables, and login options are in [Running the app](RunningInstructions.md). Deployment
and health probes are described in [Deploying](Deploying.md). The benchmark script and its measured results are in
[Performance](Performance.md); its reported latencies include the benchmark process and local network path, so they are
not server-only timings.

The backend includes Spring Boot Actuator. Only health endpoints are exposed over HTTP by default. Application logs use
SLF4J with structured parameters for IDs and failure context; there is not currently a Prometheus scrape endpoint or
distributed tracing setup.
