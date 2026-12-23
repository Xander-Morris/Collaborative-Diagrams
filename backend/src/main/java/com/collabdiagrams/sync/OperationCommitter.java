package com.collabdiagrams.sync;

import java.util.List;
import java.util.UUID;

import com.collabdiagrams.board.BoardRepository;
import com.collabdiagrams.board.Role;
import com.collabdiagrams.sync.OpRejected.Reason;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/** Turns a requested operation into a committed one. */
@Component
class OperationCommitter {

	private final BoardRepository boards;

	private final OperationLog log;

	private final TransactionTemplate transaction;

	OperationCommitter(BoardRepository boards, OperationLog log, TransactionTemplate transaction) {
		this.boards = boards;
		this.log = log;
		this.transaction = transaction;
	}

	/** A copy of the board that the committer can bring up to date. */
	interface Replica {

		long seq();

		BoardState state();

		/** Takes in an operation committed elsewhere, always the one right after {@link #seq()}. */
		void deliver(Operation op);
	}

	/**
	 * Commits an operation, or returns the original if it was committed before. The caller delivers the result to the
	 * replica only after this returns, so a rolled back transaction never leaks into memory.
	 */
	Operation commit(UUID boardId, UUID actor, UUID opId, List<Change> requested, Replica replica) {
		return transaction.execute(_ -> {
			var head = boards.lockHead(boardId).orElseThrow(OperationCommitter::forbidden);
			// Checked under the lock on every write, because access can be revoked at any time.
			boards.find(boardId, actor)
				.filter(board -> board.role().atLeast(Role.EDITOR))
				.orElseThrow(OperationCommitter::forbidden);
			if (replica.seq() < head) {
				// Already committed by someone else, so these stay valid even if this transaction fails.
				log.after(boardId, replica.seq()).forEach(replica::deliver);
			}
			var duplicate = log.find(boardId, opId);
			if (duplicate.isPresent()) {
				return duplicate.get();
			}
			var op = new Operation(head + 1, opId, actor, replica.state().resolve(requested));
			log.append(boardId, op);
			boards.advanceHead(boardId, op.seq());
			return op;
		});
	}

	private static OpRejected forbidden() {
		return new OpRejected(Reason.FORBIDDEN, "You can't edit this board");
	}
}
