package com.collabdiagrams.sync;

import java.util.List;
import java.util.UUID;

import com.collabdiagrams.web.ApiException;
import org.springframework.stereotype.Component;
import tools.jackson.databind.node.ObjectNode;

/** Reads a board as it was at any point, without opening a room for it. */
@Component
public class BoardReader {

	private final OperationLog log;

	private final Snapshots snapshots;

	BoardReader(OperationLog log, Snapshots snapshots) {
		this.log = log;
		this.snapshots = snapshots;
	}

	/** Everything on the board now. */
	public List<ObjectNode> elements(UUID boardId) {
		var snapshot = snapshots.find(boardId);
		var state = snapshot.map(found -> BoardState.of(found.elements())).orElseGet(BoardState::new);
		log.after(boardId, snapshot.map(Snapshots.Snapshot::seq).orElse(0L)).forEach(op -> state.apply(op.changes()));
		return List.copyOf(state.elements());
	}

	/** Everything on the board right after an operation. */
	public List<ObjectNode> elementsAt(UUID boardId, long seq) {
		var snapshot = snapshots.find(boardId, seq);
		var state = snapshot.map(found -> BoardState.of(found.elements())).orElseGet(BoardState::new);
		long reached = snapshot.map(Snapshots.Snapshot::seq).orElse(0L);
		while (reached < seq) {
			// A part at a time, so that a long history is never in memory all at once.
			var ops = log.between(boardId, reached, Math.min(seq, reached + snapshots.spacing()));
			if (ops.isEmpty()) {
				throw ApiException.notFound("Version not found");
			}
			ops.forEach(op -> state.apply(op.changes()));
			reached = ops.getLast().seq();
			if (ops.size() == snapshots.spacing()) {
				// Boards from before these were kept get theirs here, so this is only slow once.
				snapshots.save(boardId, reached, state.elements());
			}
		}
		return List.copyOf(state.elements());
	}
}
