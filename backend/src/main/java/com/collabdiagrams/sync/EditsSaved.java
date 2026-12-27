package com.collabdiagrams.sync;

import java.util.UUID;

/** Published in the transaction that adds edits to a board's log. */
public record EditsSaved(UUID boardId) {
}
