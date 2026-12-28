package com.collabdiagrams.sync;

import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Consumer;

import com.collabdiagrams.auth.LoggedOut;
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

	private final Peers peers;

	/** Signalled whenever a room may have opened. */
	private final Object opened = new Object();

	RoomManager(BoardRepository boards, UserRepository users, OperationLog log, Snapshots snapshots,
			OperationCommitter committer, Messages messages, Peers peers) {
		this.boards = boards;
		this.users = users;
		this.log = log;
		this.snapshots = snapshots;
		this.committer = committer;
		this.messages = messages;
		this.peers = peers;
	}

	/** Every acquire needs exactly one {@link #release}. */
	Room acquire(UUID boardId) {
		var room = leases.compute(boardId, (_, lease) -> lease == null
				? new Lease(new Room(boardId, boards, users, log, snapshots, committer, messages, peers), 1)
				: new Lease(lease.room(), lease.holders() + 1))
			.room();
		synchronized (opened) {
			opened.notifyAll();
		}
		return room;
	}

	/** Waits until at least one room is open. */
	void awaitOpen() throws InterruptedException {
		synchronized (opened) {
			while (!anyOpen()) {
				opened.wait();
			}
		}
	}

	boolean anyOpen() {
		return !leases.isEmpty();
	}

	void forEach(Consumer<Room> action) {
		leases.keySet().forEach(boardId -> with(boardId, action));
	}

	/** Does nothing if the board has no room here. */
	void with(UUID boardId, Consumer<Room> action) {
		// Inside compute, so the room can't shut down in between.
		leases.computeIfPresent(boardId, (_, lease) -> {
			action.accept(lease.room());
			return lease;
		});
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

	/** Passes on what another server said. */
	void hear(PeerMessage message) {
		switch (message) {
			case PeerMessage.AboutBoard about -> with(about.board(), room -> room.hear(about));
			case PeerMessage.LoggedOut loggedOut -> forEach(room -> room.recheckLogin(loggedOut.user()));
		}
	}

	@TransactionalEventListener
	void onLoggedOut(LoggedOut event) {
		forEach(room -> room.recheckLogin(event.userId()));
	}

	/** Rooms on other servers hear about it through {@link Peers}. */
	@TransactionalEventListener
	void onAccessChanged(BoardService.AccessChanged event) {
		with(event.boardId(), Room::recheckAccess);
	}

	@TransactionalEventListener
	void onDetailsChanged(BoardService.DetailsChanged event) {
		with(event.boardId(), Room::announceDetails);
	}
}
