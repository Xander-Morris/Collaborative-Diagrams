package com.collabdiagrams.sync;

import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import com.collabdiagrams.board.Board;
import com.collabdiagrams.board.BoardRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.socket.CloseStatus;

/**
 * The live copy of one board on this server. Everything runs on the room's own virtual thread in arrival order, so
 * fields need no locks and every subscriber sees operations in sequence. Correctness across servers, or across two
 * rooms briefly open for one board, comes from the database lock in {@link OperationCommitter}.
 */
final class Room implements OperationCommitter.Replica {

	/** A returning client that missed more than this gets the whole board instead. */
	private static final int MAX_CATCH_UP = 500;

	private static final Logger logger = LoggerFactory.getLogger(Room.class);

	private final UUID boardId;

	private final BoardRepository boards;

	private final OperationLog log;

	private final OperationCommitter committer;

	private final Messages messages;

	private final ExecutorService thread = Executors.newSingleThreadExecutor(Thread.ofVirtual().name("room").factory());

	private final Set<Subscriber> subscribers = new HashSet<>();

	private final BoardState state = new BoardState();

	private long seq;

	Room(UUID boardId, BoardRepository boards, OperationLog log, OperationCommitter committer, Messages messages) {
		this.boardId = boardId;
		this.boards = boards;
		this.log = log;
		this.committer = committer;
		this.messages = messages;
	}

	/** @param lastSeq the newest operation the client already has, or null if it is new here */
	void join(Subscriber subscriber, Long lastSeq) {
		run(subscriber, () -> {
			var board = boards.find(boardId, subscriber.userId());
			if (board.isEmpty()) {
				subscriber.close(Subscriber.NOT_FOUND);
				return;
			}
			log.after(boardId, seq).forEach(this::deliver);
			var role = board.get().role();
			subscriber.role(role);
			if (lastSeq != null && lastSeq <= seq && seq - lastSeq <= MAX_CATCH_UP) {
				List<Operation> missed = lastSeq == seq ? List.of() : log.after(boardId, lastSeq);
				// Another server may have committed since we caught up. Those arrive as normal deliveries later.
				subscriber.send(messages.welcomeBack(role, missed.stream().filter(op -> op.seq() <= seq).toList()));
			}
			else {
				subscriber.send(messages.welcomeNew(role, seq, state));
			}
			subscribers.add(subscriber);
		});
	}

	void leave(Subscriber subscriber) {
		run(subscriber, () -> subscribers.remove(subscriber));
	}

	void submit(Subscriber subscriber, UUID opId, List<Change> requested) {
		run(subscriber, () -> {
			try {
				var op = committer.commit(boardId, subscriber.userId(), opId, requested, this);
				if (op.seq() > seq) {
					deliver(op);
				}
				else {
					subscriber.send(messages.committed(op)); // A retry of something already delivered.
				}
			}
			catch (OpRejected rejection) {
				subscriber.send(messages.rejected(opId, rejection));
			}
		});
	}

	/** Disconnects everyone whose access is no longer what they were told. */
	void recheckAccess() {
		thread.execute(() -> {
			for (var subscriber : List.copyOf(subscribers)) {
				var role = boards.find(boardId, subscriber.userId()).map(Board::role).orElse(null);
				if (role != subscriber.role()) {
					subscribers.remove(subscriber);
					subscriber.close(role == null ? Subscriber.NOT_FOUND : Subscriber.ACCESS_CHANGED);
				}
			}
		});
	}

	/** Finishes queued work, then stops. */
	void shutdown() {
		thread.shutdown();
	}

	@Override
	public long seq() {
		return seq;
	}

	@Override
	public BoardState state() {
		return state;
	}

	@Override
	public void deliver(Operation op) {
		if (op.seq() != seq + 1) {
			throw new IllegalStateException("Expected operation " + (seq + 1) + " but got " + op.seq());
		}
		state.apply(op.changes());
		seq = op.seq();
		var message = messages.committed(op);
		subscribers.forEach(subscriber -> subscriber.send(message));
	}

	private void run(Subscriber subscriber, Runnable task) {
		thread.execute(() -> {
			try {
				task.run();
			}
			catch (RuntimeException ex) {
				// Usually the database. The client reconnects and sends its unacknowledged operations again.
				logger.error("Room {} failed", boardId, ex);
				subscribers.remove(subscriber);
				subscriber.close(CloseStatus.SERVER_ERROR);
			}
		});
	}
}
