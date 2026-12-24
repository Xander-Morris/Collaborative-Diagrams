package com.collabdiagrams.sync;

import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import com.collabdiagrams.auth.UserRepository;
import com.collabdiagrams.board.BoardRepository;
import com.collabdiagrams.board.BoardService;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;

/** Keeps a room open for each board that has someone connected. */
@Component
class RoomManager {

	private record Lease(Room room, int holders) {
	}

	private final ConcurrentHashMap<UUID, Lease> leases = new ConcurrentHashMap<>();

	private final BoardRepository boards;

	private final UserRepository users;

	private final OperationLog log;

	private final Snapshots snapshots;

	private final OperationCommitter committer;

	private final Messages messages;

	RoomManager(BoardRepository boards, UserRepository users, OperationLog log, Snapshots snapshots,
			OperationCommitter committer, Messages messages) {
		this.boards = boards;
		this.users = users;
		this.log = log;
		this.snapshots = snapshots;
		this.committer = committer;
		this.messages = messages;
	}

	/** Every acquire needs exactly one {@link #release}. */
	Room acquire(UUID boardId) {
		return leases.compute(boardId, (_, lease) -> lease == null
				? new Lease(new Room(boardId, boards, users, log, snapshots, committer, messages), 1)
				: new Lease(lease.room(), lease.holders() + 1))
			.room();
	}

	void release(UUID boardId) {
		leases.computeIfPresent(boardId, (_, lease) -> {
			if (lease.holders() > 1) {
				return new Lease(lease.room(), lease.holders() - 1);
			}
			lease.room().shutdown();
			return null;
		});
	}

	@TransactionalEventListener
	void onAccessChanged(BoardService.AccessChanged event) {
		// Inside compute, so the room can't shut down in between.
		leases.computeIfPresent(event.boardId(), (_, lease) -> {
			lease.room().recheckAccess();
			return lease;
		});
	}
}
