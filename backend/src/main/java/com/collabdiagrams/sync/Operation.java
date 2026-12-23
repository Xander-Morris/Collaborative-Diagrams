package com.collabdiagrams.sync;

import java.util.List;
import java.util.UUID;

/** A committed operation: {@code changes} are already resolved, and {@code seq} is its place in the board's log. */
record Operation(long seq, UUID opId, UUID actor, List<Change> changes) {
}
