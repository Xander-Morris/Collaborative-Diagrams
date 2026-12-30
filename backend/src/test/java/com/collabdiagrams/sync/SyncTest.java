package com.collabdiagrams.sync;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.stream.LongStream;

import com.collabdiagrams.IntegrationTest;
import com.collabdiagrams.TestClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import static com.collabdiagrams.sync.Elements.connector;
import static com.collabdiagrams.sync.Elements.create;
import static com.collabdiagrams.sync.Elements.delete;
import static com.collabdiagrams.sync.Elements.node;
import static com.collabdiagrams.sync.Elements.op;
import static com.collabdiagrams.sync.Elements.update;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class SyncTest extends IntegrationTest {

	private static final JsonMapper JSON = JsonMapper.shared();

	@Autowired
	private OperationLog log;

	@Autowired
	private OperationCommitter committer;

	private TestClient owner;

	private TestClient other;

	private String board;

	@BeforeEach
	void createBoard() {
		owner = account("Owner");
		other = account("Other");
		board = owner.createBoard("Sync");
	}

	private void share(String access) {
		assertThat(owner.patch("/api/boards/" + board, Map.of("linkAccess", access)).status()).isEqualTo(200);
	}

	private SyncClient join(TestClient user, Long lastSeq) {
		return SyncClient.join(port, user, board, lastSeq);
	}

	private List<Operation> committed() {
		return log.after(UUID.fromString(board), 0);
	}

	@Test
	void everyoneReceivesCommittedOperations() {
		share("editor");
		var a = join(owner, null);
		assertThat(a.next("welcome").get("role").stringValue()).isEqualTo("owner");
		var b = join(other, null);
		assertThat(b.next("welcome").at("/snapshot/elements").size()).isZero();

		var opId = a.submit(op(create(node("a"))));
		for (var client : List.of(a, b)) {
			var message = client.next("committed");
			assertThat(message.get("seq").longValue()).isEqualTo(1);
			assertThat(message.get("opId").stringValue()).isEqualTo(opId.toString());
			assertThat(message.get("actor").stringValue()).isEqualTo(owner.userId());
		}
	}

	@Test
	void peopleSeeWhoElseIsHere() {
		share("viewer");
		var a = join(owner, null);
		assertThat(a.nextPresence().get("people").size()).isZero();
		var b = join(other, null);
		assertThat(b.nextPresence().at("/people/0/displayName").stringValue()).isEqualTo("Owner");
		assertThat(a.nextPresence().at("/people/0/userId").stringValue()).isEqualTo(other.userId());
		b.drop();
		assertThat(a.nextPresence().get("people").size()).isZero();
	}

	@Test
	void pointersAndDragsReachOthersButAreNeverStored() {
		share("viewer");
		var a = join(owner, null);
		var b = join(other, null);
		a.nextPresence();
		a.nextPresence();
		b.nextPresence();
		var frame = Map.of("id", "a", "x", 1, "y", 2, "w", 30, "h", 40);
		var bad = Map.of("id", "b", "x", "left", "y", 2, "w", 30, "h", 40);
		a.send(Map.of("type", "presence", "cursor", Map.of("x", 5, "y", 6, "extra", "no"), "drag",
				List.of(frame, bad)));
		var seen = b.nextPresence();
		assertThat(seen.get("cursor")).isEqualTo(JSON.valueToTree(Map.of("x", 5, "y", 6)));
		assertThat(seen.get("drag")).isEqualTo(JSON.valueToTree(List.of(frame)));

		// A viewer can point but not drag.
		b.send(Map.of("type", "presence", "cursor", Map.of("x", 7, "y", 8), "drag", List.of(frame)));
		seen = a.nextPresence();
		assertThat(seen.at("/cursor/x").intValue()).isEqualTo(7);
		assertThat(seen.get("drag").size()).isZero();

		b.send(Map.of("type", "presence", "cursor", "nonsense"));
		assertThat(a.nextPresence().get("cursor").isNull()).isTrue();
		assertThat(committed()).isEmpty();
	}

	@Test
	void returningClientsGetOnlyWhatTheyMissed() {
		var a = join(owner, null);
		a.next("welcome");
		a.submit(op(create(node("a"))));
		a.submit(op(update("a", "x", 10)));
		a.submit(op(update("a", "x", 20)));
		for (int i = 0; i < 3; i++) {
			a.next("committed");
		}
		var ops = join(owner, 1L).next("welcome").get("ops");
		assertThat(ops.valueStream().map(op -> op.get("seq").longValue())).containsExactly(2L, 3L);
		assertThat(join(owner, 3L).next("welcome").get("ops").size()).isZero();

		var snapshot = join(owner, null).next("welcome").get("snapshot");
		assertThat(snapshot.get("seq").longValue()).isEqualTo(3);
		assertThat(snapshot.at("/elements/0/x").intValue()).isEqualTo(20);
		// A client can't be ahead of the log, so it starts over.
		assertThat(join(owner, 99L).next("welcome").has("snapshot")).isTrue();
	}

	@Test
	void sendingAnOperationTwiceCommitsItOnce() {
		var a = join(owner, null);
		a.next("welcome");
		var opId = a.submit(op(create(node("a"))));
		var first = a.next("committed");
		a.submit(opId, op(create(node("a"))));
		assertThat(a.next("committed")).isEqualTo(first);
		assertThat(committed()).hasSize(1);
	}

	@Test
	void rejectionsGoOnlyToTheSender() {
		share("editor");
		var a = join(owner, null);
		a.next("welcome");
		var b = join(other, null);
		b.next("welcome");
		var opId = b.submit(op(create(connector("c", "x", "y"))));
		var rejection = b.next("rejected");
		assertThat(rejection.get("opId").stringValue()).isEqualTo(opId.toString());
		assertThat(rejection.get("reason").stringValue()).isEqualTo("conflict");
		b.submit(op(create(node("b"))));
		// The first thing the other client hears is the valid operation.
		assertThat(a.next("committed").at("/changes/0/element/id").stringValue()).isEqualTo("b");
	}

	@Test
	void viewersCanWatchButNotEdit() {
		share("viewer");
		var viewer = join(other, null);
		assertThat(viewer.next("welcome").get("role").stringValue()).isEqualTo("viewer");
		viewer.submit(op(create(node("a"))));
		assertThat(viewer.next("rejected").get("reason").stringValue()).isEqualTo("forbidden");
		assertThat(committed()).isEmpty();
	}

	@Test
	void changingAccessDisconnectsOnlyThoseAffected() {
		share("editor");
		var a = join(owner, null);
		a.next("welcome");
		var b = join(other, null);
		b.next("welcome");
		share("viewer");
		assertThat(b.closeCode()).isEqualTo(4001);
		b = join(other, null);
		b.next("welcome");
		share("none");
		assertThat(b.closeCode()).isEqualTo(4404);
		a.submit(op(create(node("a"))));
		a.next("committed");
	}

	@Test
	void deletingTheBoardDisconnectsEveryone() {
		var a = join(owner, null);
		a.next("welcome");
		owner.delete("/api/boards/" + board);
		assertThat(a.closeCode()).isEqualTo(4404);
	}

	@Test
	void onlyPeopleWithAccessGetTickets() {
		assertThat(other.post("/api/boards/" + board + "/ticket", null).status()).isEqualTo(404);
	}

	@Test
	void badClientsAreDisconnected() {
		var forged = SyncClient.connect(port);
		forged.send(Map.of("type", "hello", "ticket", "x.y.1.z"));
		assertThat(forged.closeCode()).isEqualTo(4401);

		var hasty = SyncClient.connect(port);
		hasty.submit(op(create(node("a"))));
		assertThat(hasty.closeCode()).isEqualTo(1008);

		var confused = join(owner, null);
		confused.next("welcome");
		confused.send(Map.of("type", "dance"));
		assertThat(confused.closeCode()).isEqualTo(1008);

		var garbled = join(owner, null);
		garbled.next("welcome");
		garbled.sendText("{nope");
		assertThat(garbled.closeCode()).isEqualTo(1007);
	}

	/** The reason has to wait its turn behind the message being sent, rather than be dropped. */
	@Test
	void aClientInTheMiddleOfAMessageStillLearnsWhyItWasDisconnected() throws Exception {
		fillWithMoreThanTheNetworkHolds();
		var slow = SyncClient.joinWithoutReading(port, owner, board);
		// Long enough for the server to get stuck sending the board.
		Thread.sleep(1000);
		slow.sendText("{nope");
		Thread.sleep(500);
		slow.startReading();
		assertThat(slow.closeCode()).isEqualTo(1007);
	}

	private void fillWithMoreThanTheNetworkHolds() {
		var format = "0-1:b ".repeat(4000).strip();
		var changes = new ArrayList<Map<String, Object>>();
		for (int i = 0; i < 800; i++) {
			var node = new HashMap<>(node("n" + i));
			node.put("format", format);
			changes.add(create(node));
		}
		var edit = new OperationCommitter.Edit(UUID.fromString(owner.userId()), UUID.randomUUID(),
				Change.parse(JSON.valueToTree(changes)));
		committer.commit(UUID.fromString(board), List.of(edit), new TestReplica());
	}

	@Test
	void malformedChangesAreRejectedWithoutDisconnecting() {
		var a = join(owner, null);
		a.next("welcome");
		var opId = a.submit(List.of());
		var rejection = a.next("rejected");
		assertThat(rejection.get("opId").stringValue()).isEqualTo(opId.toString());
		assertThat(rejection.get("reason").stringValue()).isEqualTo("invalid");
		a.submit(op(create(node("a"))));
		a.next("committed");
	}

	@Test
	void otherWebsitesCannotConnect() {
		assertThatThrownBy(() -> SyncClient.connectFrom(port, "https://evil.example"))
			.hasRootCauseMessage("Unexpected HTTP response status code 403");
	}

	@Test
	void pingsAreAnswered() {
		var a = join(owner, null);
		a.next("welcome");
		a.send(Map.of("type", "ping"));
		a.next("pong");
	}

	/** Two rooms for one board, as when two servers each have clients on it. */
	@Test
	void independentRoomsAgreeOnOneOrder() throws Exception {
		var id = UUID.fromString(board);
		var user = UUID.fromString(owner.userId());
		try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
			var rooms = new ArrayList<Future<BoardState>>();
			for (int r = 0; r < 4; r++) {
				var name = "r" + r;
				rooms.add(threads.submit(() -> {
					var replica = new TestReplica();
					for (int i = 0; i < 25; i++) {
						var changes = Change.parse(JSON.valueToTree(op(create(node(name + "-" + i)))));
						var edit = new OperationCommitter.Edit(user, UUID.randomUUID(), changes);
						replica.deliver(committer.commit(id, List.of(edit), replica).getFirst().op());
					}
					return replica.state();
				}));
			}
			for (var room : rooms) {
				room.get();
			}
		}
		assertThat(committed().stream().map(Operation::seq)).containsExactlyElementsOf(
				LongStream.rangeClosed(1, 100).boxed().toList());
		assertThat(committed().stream().map(op -> op.changes().toString()).distinct()).hasSize(100);
	}

	private static final class TestReplica implements OperationCommitter.Replica {

		private final BoardState state = new BoardState();

		private long seq;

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
			assertThat(op.seq()).isEqualTo(seq + 1);
			state.apply(op.changes());
			seq = op.seq();
		}
	}

	/** Clients edit the same few elements at random while dropping connections and repeating messages. */
	@Test
	void randomConcurrentClientsConverge() throws Exception {
		share("editor");
		var seed = Long.getLong("sync.seed", System.nanoTime());
		var clients = new ArrayList<Future<RandomClient>>();
		try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
			for (int c = 0; c < 6; c++) {
				var user = c % 2 == 0 ? owner : other;
				var random = new Random(seed + c);
				clients.add(threads.submit(() -> {
					var client = new RandomClient(user, random);
					client.run(60);
					return client;
				}));
			}
			for (var client : clients) {
				client.get();
			}
		}
		var ops = committed();
		assertThat(ops.stream().map(Operation::seq)).as("seed %d", seed)
			.containsExactlyElementsOf(LongStream.rangeClosed(1, ops.size()).boxed().toList());
		var expected = new BoardState();
		ops.forEach(op -> expected.apply(op.changes()));
		for (var client : clients) {
			client.get().catchUp(ops.size());
			assertThat(json(client.get().state)).as("seed %d", seed).isEqualTo(json(expected));
		}
	}

	private static JsonNode json(BoardState state) {
		return JSON.valueToTree(state.elements());
	}

	private final class RandomClient {

		private final TestClient user;

		private final Random random;

		private BoardState state = new BoardState();

		private long seq;

		private SyncClient socket;

		RandomClient(TestClient user, Random random) {
			this.user = user;
			this.random = random;
		}

		void run(int steps) {
			reconnect();
			for (int i = 0; i < steps; i++) {
				var opId = UUID.randomUUID();
				var changes = op(randomChange());
				socket.submit(opId, changes);
				if (random.nextInt(10) == 0) {
					// Lost the reply: reconnect and send it again without knowing whether it was committed.
					socket.drop();
					reconnect();
					socket.submit(opId, changes);
				}
				else if (random.nextInt(5) == 0) {
					socket.submit(opId, changes);
				}
				if (random.nextBoolean()) {
					awaitReply(opId);
				}
			}
		}

		private Map<String, Object> randomChange() {
			var id = "n" + random.nextInt(6);
			var to = "n" + random.nextInt(6);
			return switch (random.nextInt(8)) {
				case 0, 1, 2 -> create(node(id));
				case 3 -> create(connector("c" + random.nextInt(6), id, to));
				case 4 -> delete(id);
				default -> update(id, random.nextBoolean() ? "x" : "y", random.nextInt(1000) / 4.0);
			};
		}

		private void reconnect() {
			socket = join(user, seq == 0 ? null : seq);
			receive(socket.next("welcome"));
		}

		private void awaitReply(UUID opId) {
			JsonNode message;
			do {
				message = socket.next();
				receive(message);
			}
			while (!opId.toString().equals(message.path("opId").stringValue("")));
		}

		void catchUp(long head) {
			while (seq < head) {
				receive(socket.next());
			}
		}

		private void receive(JsonNode message) {
			switch (message.get("type").stringValue()) {
				case "welcome" -> {
					if (message.has("snapshot")) {
						state = new BoardState();
						message.at("/snapshot/elements")
							.forEach(e -> state.apply(List.of(new Change.Create(e.get("id").stringValue(), (ObjectNode) e))));
						seq = message.at("/snapshot/seq").longValue();
					}
					else {
						message.get("ops").forEach(this::apply);
					}
				}
				case "committed" -> apply(message);
				default -> {
				}
			}
		}

		private void apply(JsonNode op) {
			var opSeq = op.get("seq").longValue();
			if (opSeq <= seq) {
				return; // The answer to a repeated submit.
			}
			assertThat(opSeq).isEqualTo(seq + 1);
			state.apply(Change.parse(op.get("changes")));
			seq = opSeq;
		}
	}
}
