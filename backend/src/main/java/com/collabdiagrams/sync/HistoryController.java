package com.collabdiagrams.sync;

import java.util.List;
import java.util.UUID;

import com.collabdiagrams.auth.UserPrincipal;
import com.collabdiagrams.board.BoardService;
import com.collabdiagrams.board.Role;
import com.collabdiagrams.web.ApiException;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.node.ObjectNode;

/**
 * Earlier versions of a board. For editors only, since old versions can show what was deleted before a board was
 * shared. There is nothing here to restore one: the client submits the difference as an ordinary operation.
 */
@RestController
@RequestMapping("/api/boards/{id}/versions")
class HistoryController {

	private final BoardService boards;

	private final OperationLog log;

	private final Snapshots snapshots;

	HistoryController(BoardService boards, OperationLog log, Snapshots snapshots) {
		this.boards = boards;
		this.log = log;
		this.snapshots = snapshots;
	}

	/** Newest first. {@code nextBefore} asks for the next page, and is null on the last one. */
	record Page(List<Version> items, Long nextBefore) {
	}

	record Contents(long seq, List<ObjectNode> elements) {
	}

	@GetMapping
	Page list(@AuthenticationPrincipal UserPrincipal user, @PathVariable UUID id,
			@RequestParam(defaultValue = "" + Long.MAX_VALUE) long before,
			@RequestParam(defaultValue = "30") @Min(1) @Max(100) int limit) {
		boards.require(id, user.id(), Role.EDITOR);
		// One extra row says whether there is a next page.
		var rows = log.versions(id, before, limit + 1);
		if (rows.size() <= limit) {
			return new Page(rows, null);
		}
		var items = rows.subList(0, limit);
		return new Page(items, items.getLast().seq());
	}

	/** The whole board as it was right after an operation. */
	@GetMapping("/{seq}")
	Contents get(@AuthenticationPrincipal UserPrincipal user, @PathVariable UUID id, @PathVariable @Min(1) long seq) {
		boards.require(id, user.id(), Role.EDITOR);
		var snapshot = snapshots.find(id, seq);
		var state = snapshot.map(found -> BoardState.of(found.elements())).orElseGet(BoardState::new);
		long reached = snapshot.map(Snapshots.Snapshot::seq).orElse(0L);
		while (reached < seq) {
			// A part at a time, so that a long history is never in memory all at once.
			var ops = log.between(id, reached, Math.min(seq, reached + snapshots.spacing()));
			if (ops.isEmpty()) {
				throw ApiException.notFound("Version not found");
			}
			ops.forEach(op -> state.apply(op.changes()));
			reached = ops.getLast().seq();
			if (ops.size() == snapshots.spacing()) {
				// Boards from before these were kept get theirs here, so this is only slow once.
				snapshots.save(id, reached, state.elements());
			}
		}
		return new Contents(seq, List.copyOf(state.elements()));
	}
}
