package com.collabdiagrams.sync;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.stream.Stream;

import com.collabdiagrams.auth.UserRepository;
import com.collabdiagrams.board.Board;
import com.collabdiagrams.board.BoardRepository;
import com.collabdiagrams.board.Role;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.socket.CloseStatus;

/**
 * The live copy of one board on this server. Everything runs on the room's own virtual thread in arrival order, so
 * fields need no locks and every subscriber sees operations in sequence. Correctness across servers, or across two
 * rooms briefly open for one board, comes from the database lock in {@link OperationCommitter}. {@link Peers} only makes
 * other servers notice sooner.
 */
final class Room implements OperationCommitter.Replica {

	/** A server that misses this many check-ins has probably crashed. */
	private static final int MISSED_CHECK_INS = 3;

	/** A returning client that missed more than this gets the whole board instead. */
	private static final int MAX_CATCH_UP = 500;

	private static final Logger logger = LoggerFactory.getLogger(Room.class);

	private final UUID boardId;

	private final BoardRepository boards;

	private final UserRepository users;

	private final OperationLog log;

	private final Snapshots snapshots;

	private final OperationCommitter committer;

	private final Messages messages;

	private final Peers peers;

	private final ExecutorService thread = Executors.newSingleThreadExecutor(Thread.ofVirtual().name("room").factory());

	/** Everyone connected, in the order they came. */
	private final Map<Subscriber, Person> subscribers = new LinkedHashMap<>();

	/** Who has the board open on each other server. */
	private final Map<UUID, Elsewhere> elsewhere = new LinkedHashMap<>();

	private record Elsewhere(List<Person> people, long heardAt) {
	}

	private BoardState state = new BoardState();

	private long seq;

	/** Where the newest snapshot this room knows of was taken. */
	private long snapshotSeq;

	Room(UUID boardId, BoardRepository boards, UserRepository users, OperationLog log, Snapshots snapshots,
			OperationCommitter committer, Messages messages, Peers peers) {
		this.boardId = boardId;
		this.boards = boards;
		this.users = users;
		this.log = log;
		this.snapshots = snapshots;
		this.committer = committer;
		this.messages = messages;
		this.peers = peers;
	}

	/** @param lastSeq the newest operation the client already has, or null if it is new here */
	void join(Subscriber subscriber, Long lastSeq) {
		run(subscriber, () -> {
			var board = boards.find(boardId, subscriber.userId());
			var user = users.find(subscriber.userId());
			if (board.isEmpty() || user.isEmpty()) {
				subscriber.close(Subscriber.NOT_FOUND);
				return;
			}
			catchUp();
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
			subscribers.put(subscriber, new Person(UUID.randomUUID(), subscriber.userId(), user.get().displayName(),
					user.get().color()));
			announcePeople();
			// The first person here has yet to learn who is on other servers.
			publishPeople(subscribers.size() == 1);
		});
	}

	void leave(Subscriber subscriber) {
		run(subscriber, () -> remove(subscriber));
	}

	/** Tells everyone else where someone is pointing. Only people who can edit can show a drag. */
	void presence(Subscriber subscriber, Presence presence) {
		run(subscriber, () -> {
			var person = subscribers.get(subscriber);
			if (person == null) {
				return;
			}
			var allowed = subscriber.role().atLeast(Role.EDITOR) ? presence : presence.withoutDrag();
			var message = messages.presence(person, allowed);
			subscribers.keySet().stream().filter(other -> other != subscriber)
				.forEach(other -> other.sendIfKeepingUp(message));
			if (!elsewhere.isEmpty()) {
				peers.publish(new PeerMessage.Pointer(boardId, peers.server(), message));
			}
		});
	}

	void submit(Subscriber subscriber, UUID opId, List<Change> requested) {
		run(subscriber, () -> {
			try {
				var op = committer.commit(boardId, subscriber.userId(), opId, requested, this);
				if (op.seq() > seq) {
					deliver(op);
					saveSnapshotIfDue();
					if (!elsewhere.isEmpty()) {
						peers.publish(new PeerMessage.Committed(boardId, seq));
					}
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
		background(this::removeOutdated);
	}

	private void removeOutdated() {
		for (var subscriber : List.copyOf(subscribers.keySet())) {
			var role = boards.find(boardId, subscriber.userId()).map(Board::role).orElse(null);
			if (role != subscriber.role()) {
				remove(subscriber);
				subscriber.close(role == null ? Subscriber.NOT_FOUND : Subscriber.ACCESS_CHANGED);
			}
		}
	}

	/** Takes in what another server said. */
	void hear(PeerMessage message) {
		background(switch (message) {
			case PeerMessage.Committed committed -> () -> catchUpTo(committed.seq());
			case PeerMessage.People people -> () -> hearPeople(people);
			case PeerMessage.Pointer pointer -> () -> hearPointer(pointer);
			case PeerMessage.Access _ -> this::removeOutdated;
		});
	}

	private void hearPointer(PeerMessage.Pointer pointer) {
		// Otherwise a pointer could outlive the person it belongs to.
		if (elsewhere.containsKey(pointer.server())) {
			subscribers.keySet().forEach(subscriber -> subscriber.sendIfKeepingUp(pointer.message()));
		}
	}

	private void hearPeople(PeerMessage.People said) {
		var before = elsewhere.remove(said.server());
		if (!said.people().isEmpty()) {
			elsewhere.put(said.server(), new Elsewhere(said.people(), System.nanoTime()));
		}
		if (!said.people().equals(before == null ? List.of() : before.people())) {
			announcePeople();
		}
		if (said.ask()) {
			publishPeople(false);
		}
		catchUpTo(said.seq());
	}

	/** Makes up for anything other servers said while this one couldn't hear them. */
	void rejoinPeers() {
		recheckAccess();
		background(() -> {
			catchUp();
			publishPeople(true);
		});
	}

	/** Runs regularly, to make up for lost messages and notice servers that have gone. */
	void checkIn() {
		background(() -> {
			publishPeople(false);
			var expiry = peers.interval().multipliedBy(MISSED_CHECK_INS).toNanos();
			if (elsewhere.values().removeIf(server -> System.nanoTime() - server.heardAt() > expiry)) {
				announcePeople();
			}
			catchUp();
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
		subscribers.keySet().forEach(subscriber -> subscriber.send(message));
	}

	private void catchUpTo(long newest) {
		if (newest > seq) {
			catchUp();
		}
	}

	/** Delivers everything committed that this room doesn't have yet. */
	private void catchUp() {
		if (seq == 0) {
			loadSnapshot();
		}
		log.after(boardId, seq).forEach(this::deliver);
		saveSnapshotIfDue();
	}

	private void loadSnapshot() {
		snapshots.find(boardId).ifPresent(snapshot -> {
			state = BoardState.of(snapshot.elements());
			seq = snapshot.seq();
			snapshotSeq = seq;
		});
	}

	private void saveSnapshotIfDue() {
		if (seq - snapshotSeq < snapshots.interval()) {
			return;
		}
		snapshotSeq = seq;
		var savedSeq = seq;
		// Elements are replaced rather than modified, so copying the list is enough to save it while editing goes on.
		var elements = List.copyOf(state.elements());
		Thread.startVirtualThread(() -> {
			try {
				snapshots.save(boardId, savedSeq, elements);
			}
			catch (RuntimeException ex) {
				// Nothing is lost. The next one covers these operations too.
				logger.warn("Could not save a snapshot of board {}", boardId, ex);
			}
		});
	}

	private void remove(Subscriber subscriber) {
		if (subscribers.remove(subscriber) != null) {
			announcePeople();
			publishPeople(false);
		}
	}

	/** Tells everyone here who else has the board open, on any server. */
	private void announcePeople() {
		var everyone = Stream
			.concat(subscribers.values().stream(), elsewhere.values().stream().flatMap(server -> server.people().stream()))
			.toList();
		subscribers.forEach((subscriber, self) -> subscriber
			.send(messages.people(everyone.stream().filter(person -> person != self).toList())));
	}

	private void publishPeople(boolean ask) {
		peers.publish(
				new PeerMessage.People(boardId, peers.server(), List.copyOf(subscribers.values()), seq, ask));
	}

	/** Runs something that no one subscriber asked for. */
	private void background(Runnable task) {
		thread.execute(() -> {
			try {
				task.run();
			}
			catch (RuntimeException ex) {
				// Usually the database. The next check-in tries again.
				logger.warn("Room {} could not keep up with other servers", boardId, ex);
			}
		});
	}

	private void run(Subscriber subscriber, Runnable task) {
		thread.execute(() -> {
			try {
				task.run();
			}
			catch (RuntimeException ex) {
				// Usually the database. The client reconnects and sends its unacknowledged operations again.
				logger.error("Room {} failed", boardId, ex);
				remove(subscriber);
				subscriber.close(CloseStatus.SERVER_ERROR);
			}
		});
	}
}
