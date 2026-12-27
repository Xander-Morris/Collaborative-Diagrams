package com.collabdiagrams.sync;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.UUID;

import com.collabdiagrams.board.BoardRepository;
import com.collabdiagrams.board.Role;
import com.collabdiagrams.sync.OpRejected.Reason;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/** Turns requested operations into committed ones. */
@Component
class OperationCommitter {

	private final BoardRepository boards;

	private final OperationLog log;

	private final TransactionTemplate transaction;

	private final ApplicationEventPublisher events;

	OperationCommitter(BoardRepository boards, OperationLog log, TransactionTemplate transaction,
			ApplicationEventPublisher events) {
		this.boards = boards;
		this.log = log;
		this.transaction = transaction;
		this.events = events;
	}

	/** A copy of the board that the committer can bring up to date. */
	interface Replica {

		long seq();

		BoardState state();

		/** Takes in an operation committed elsewhere, always the one right after {@link #seq()}. */
		void deliver(Operation op);
	}

	/** An operation someone asked for. */
	record Edit(UUID actor, UUID opId, List<Change> requested) {
	}

	/** What became of an {@link Edit}. Has the rejection, or else the operation, which is the original for a retry. */
	record Result(Operation op, OpRejected rejection) {
	}

	/**
	 * Commits edits in order, in one transaction, and returns what became of each. Refusing one leaves the others. The
	 * caller delivers the results to the replica only after this returns, so a rolled back transaction never leaks into
	 * memory.
	 */
	List<Result> commit(UUID boardId, List<Edit> edits, Replica replica) {
		return transaction.execute(_ -> {
			var locked = boards.lockHead(boardId);
			if (locked.isEmpty()) {
				return edits.stream().map(_ -> new Result(null, forbidden())).toList();
			}
			long head = locked.get();
			if (replica.seq() < head) {
				// Already committed by someone else, so these stay valid even if this transaction fails.
				log.after(boardId, replica.seq()).forEach(replica::deliver);
			}
			var known = new HashMap<UUID, Operation>();
			log.find(boardId, edits.stream().map(Edit::opId).toList()).forEach(op -> known.put(op.opId(), op));
			var canEdit = new HashMap<UUID, Boolean>();
			var draft = replica.state().copy();
			var added = new ArrayList<Operation>();
			var results = new ArrayList<Result>(edits.size());
			for (var edit : edits) {
				// Checked under the lock in every transaction, because access can be revoked at any time.
				if (!canEdit.computeIfAbsent(edit.actor(), actor -> canEdit(boardId, actor))) {
					results.add(new Result(null, forbidden()));
					continue;
				}
				var op = known.get(edit.opId());
				if (op == null) {
					try {
						op = new Operation(head + added.size() + 1, edit.opId(), edit.actor(),
								draft.resolve(edit.requested()));
					}
					catch (OpRejected rejection) {
						results.add(new Result(null, rejection));
						continue;
					}
					draft.apply(op.changes());
					added.add(op);
					known.put(op.opId(), op);
				}
				results.add(new Result(op, null));
			}
			if (!added.isEmpty()) {
				log.append(boardId, added);
				boards.advanceHead(boardId, added.getLast().seq());
				events.publishEvent(new EditsSaved(boardId));
			}
			return results;
		});
	}

	private boolean canEdit(UUID boardId, UUID actor) {
		return boards.find(boardId, actor).filter(board -> board.role().atLeast(Role.EDITOR)).isPresent();
	}

	private static OpRejected forbidden() {
		return new OpRejected(Reason.FORBIDDEN, "You can't edit this board");
	}
}
