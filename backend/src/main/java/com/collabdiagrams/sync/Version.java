package com.collabdiagrams.sync;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

/** A board as it was after operation {@code seq}, the last of a stretch of editing. */
record Version(long seq, OffsetDateTime savedAt, long edits, List<Editor> people) {

	/** Someone who edited during that stretch. */
	record Editor(UUID id, String displayName, String color) {
	}
}
