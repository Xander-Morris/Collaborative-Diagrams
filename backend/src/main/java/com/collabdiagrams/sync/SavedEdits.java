package com.collabdiagrams.sync;

import java.util.List;
import java.util.UUID;

import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

/** Reads the log for things that follow along behind, such as search. */
@Component
public class SavedEdits {

	private final OperationLog log;

	SavedEdits(OperationLog log) {
		this.log = log;
	}

	/** @param changes what the edit really did, as stored */
	public record Edit(long seq, JsonNode changes) {
	}

	/** The edits after {@code seq}, oldest first, and at most {@code limit} of them. */
	public List<Edit> after(UUID boardId, long seq, long limit) {
		return log.between(boardId, seq, seq + limit)
			.stream()
			.map(op -> new Edit(op.seq(), Change.toJson(op.changes())))
			.toList();
	}
}
