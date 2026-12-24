package com.collabdiagrams.sync;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;

import com.collabdiagrams.IntegrationTest;
import com.collabdiagrams.TestClient;
import com.collabdiagrams.auth.UserRepository;
import com.collabdiagrams.board.BoardRepository;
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
import static org.mockito.Mockito.mock;

/** People working on one board at the same time, over real connections. Each ends by comparing everyone's screen. */
class CollaborationTest extends IntegrationTest {

	private static final JsonMapper JSON = JsonMapper.shared();

	@Autowired
	private BoardRepository boards;

	@Autowired
	private UserRepository users;

	@Autowired
	private OperationLog log;

	@Autowired
	private Snapshots snapshots;

	@Autowired
	private OperationCommitter committer;

	@Autowired
	private Messages messages;

	private TestClient adasAccount;

	private TestClient linsAccount;

	private String board;

	private Screen ada;

	private Screen lin;

	@BeforeEach
	void openOneBoardTogether() {
		adasAccount = account("Ada");
		linsAccount = account("Lin");
		board = adasAccount.createBoard("Together");
		invite(linsAccount, "editor");
		ada = new Screen(adasAccount);
		lin = new Screen(linsAccount);
		ada.edit(create(node("a")));
		ada.edit(create(node("b")));
		lin.catchUp(2);
	}

	private void invite(TestClient person, String role) {
		var body = Map.of("email", person.email(), "role", role);
		assertThat(adasAccount.post("/api/boards/" + board + "/members", body).status()).isEqualTo(201);
	}

	/** Everyone sees the same board, and so does someone who opens it now. */
	private Screen assertSameBoard(Screen... screens) {
		var newcomer = new Screen(adasAccount);
		for (var screen : screens) {
			screen.catchUp(newcomer.seq);
			assertThat(screen.elements()).isEqualTo(newcomer.elements());
		}
		return newcomer;
	}

	@Test
	void changesToDifferentPropertiesOfOneShapeAreBothKept() {
		var moved = ada.submit(update("a", "x", 500));
		var renamed = lin.submit(update("a", "label", "Billing"));
		ada.awaitReply(moved);
		lin.awaitReply(renamed);
		var shape = assertSameBoard(ada, lin).elements().get("a");
		assertThat(shape.get("x").intValue()).isEqualTo(500);
		assertThat(shape.get("label").stringValue()).isEqualTo("Billing");
	}

	@Test
	void whenTwoPeopleMoveOneShapeTheLastToArriveWinsForEveryone() {
		var adas = ada.submit(update("a", "x", 100));
		var lins = lin.submit(update("a", "x", 200));
		var adasSeq = ada.awaitReply(adas).get("seq").longValue();
		var linsSeq = lin.awaitReply(lins).get("seq").longValue();
		var shape = assertSameBoard(ada, lin).elements().get("a");
		assertThat(shape.get("x").intValue()).isEqualTo(adasSeq > linsSeq ? 100 : 200);
	}

	@Test
	void connectingToAShapeSomeoneElseDeletedIsRefused() {
		ada.edit(delete("b"));
		// Lin hasn't seen the deletion yet.
		var refused = lin.awaitReply(lin.submit(create(connector("ab", "a", "b"))));
		assertThat(refused.get("type").stringValue()).isEqualTo("rejected");
		assertThat(refused.get("reason").stringValue()).isEqualTo("conflict");
		assertThat(assertSameBoard(ada, lin).elements()).containsOnlyKeys("a");
	}

	@Test
	void deletingAShapeTakesSomeoneElsesNewConnectorWithIt() {
		lin.edit(create(connector("ab", "a", "b")));
		// Ada hasn't seen the connector yet.
		var deleted = ada.awaitReply(ada.submit(delete("b")));
		assertThat(deleted.get("changes").valueStream().map(change -> change.get("id").stringValue()))
			.containsExactly("ab", "b");
		assertThat(assertSameBoard(ada, lin).elements()).containsOnlyKeys("a");
	}

	@Test
	void editingAShapeSomeoneElseDeletedDoesNotBringItBack() {
		ada.edit(delete("a"));
		var late = lin.awaitReply(lin.submit(update("a", "label", "Too late")));
		assertThat(late.get("reason").stringValue()).isEqualTo("stale");
		assertThat(assertSameBoard(ada, lin).elements()).containsOnlyKeys("b");
	}

	@Test
	void whenManyPeopleCreateTheSameElementOnlyOneSucceeds() throws Exception {
		var screens = List.of(ada, lin, new Screen(adasAccount), new Screen(linsAccount));
		var replies = atOnce(screens, screen -> screen.awaitReply(screen.submit(create(node("contested")))));
		assertThat(replies.stream().map(reply -> reply.get("type").stringValue()))
			.containsExactlyInAnyOrder("committed", "rejected", "rejected", "rejected");
		assertSameBoard(screens.toArray(Screen[]::new));
	}

	@Test
	void anEditMadeOfflineMergesWithWhatOthersDidMeanwhile() {
		lin.disconnect();
		ada.edit(update("a", "x", 300));
		ada.edit(create(node("c")));
		lin.reconnect();
		lin.edit(update("a", "label", "Written offline"));
		var elements = assertSameBoard(ada, lin).elements();
		assertThat(elements).containsOnlyKeys("a", "b", "c");
		assertThat(elements.get("a").get("x").intValue()).isEqualTo(300);
		assertThat(elements.get("a").get("label").stringValue()).isEqualTo("Written offline");
	}

	@Test
	void losingEditAccessStopsTheNextEdit() {
		invite(linsAccount, "viewer");
		assertThat(lin.socket.closeCode()).isEqualTo(4001);
		lin.reconnect();
		var refused = lin.awaitReply(lin.submit(delete("a")));
		assertThat(refused.get("reason").stringValue()).isEqualTo("forbidden");
		ada.edit(update("a", "x", 1)); // Lin still sees what Ada does.
		assertThat(assertSameBoard(ada, lin).elements()).containsOnlyKeys("a", "b");
	}

	@Test
	void aCrowdDrawsAtOnceAndNothingIsLost() throws Exception {
		var crowd = new ArrayList<Screen>();
		for (int i = 0; i < 8; i++) {
			var person = account("Person " + i);
			invite(person, "editor");
			crowd.add(new Screen(person));
		}
		var expected = new HashSet<>(Set.of("a", "b"));
		var name = new AtomicInteger();
		atOnce(crowd, screen -> {
			var mine = "p" + name.getAndIncrement();
			for (int i = 0; i < 15; i++) {
				screen.edit(create(node(mine + "-" + i)));
				screen.edit(update("a", "x", i)); // Everyone fights over this one.
			}
			return null;
		});
		for (int p = 0; p < 8; p++) {
			for (int i = 0; i < 15; i++) {
				expected.add("p" + p + "-" + i);
			}
		}
		crowd.add(ada);
		crowd.add(lin);
		assertThat(assertSameBoard(crowd.toArray(Screen[]::new)).elements().keySet()).isEqualTo(expected);
	}

	/** As when the backend runs as two servers with people connected to each. */
	@Test
	void peopleOnDifferentServersEndWithTheSameBoard() throws Exception {
		var boardId = UUID.fromString(board);
		var elsewhere = new Room(boardId, boards, users, log, snapshots, committer, messages, mock(Peers.class));
		var linElsewhere = new RecordingSubscriber(UUID.fromString(linsAccount.userId()));
		elsewhere.join(linElsewhere, null);
		assertThat(linElsewhere.next("welcome").at("/snapshot/seq").longValue()).isEqualTo(2);

		ada.edit(create(node("c")));
		var opId = UUID.randomUUID();
		elsewhere.submit(linElsewhere, opId, Change.parse(JSON.valueToTree(op(update("c", "label", "Seen")))));
		// Ada's shape arrives first, because Lin's edit builds on it.
		assertThat(linElsewhere.next("committed").at("/changes/0/element/id").stringValue()).isEqualTo("c");
		assertThat(linElsewhere.next("committed").get("opId").stringValue()).isEqualTo(opId.toString());

		ada.edit(update("c", "x", 40));
		var shape = assertSameBoard(ada).elements().get("c");
		assertThat(shape.get("label").stringValue()).isEqualTo("Seen");
		assertThat(shape.get("x").intValue()).isEqualTo(40);
		elsewhere.shutdown();
	}

	private interface Task<T> {

		T run(Screen screen) throws Exception;
	}

	/** Runs the task for everyone, starting together. */
	private static <T> List<T> atOnce(List<Screen> screens, Task<T> task) throws Exception {
		var start = new CyclicBarrier(screens.size());
		var results = new ArrayList<T>();
		try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
			var running = new ArrayList<Future<T>>();
			for (var screen : screens) {
				running.add(threads.submit(() -> {
					start.await();
					return task.run(screen);
				}));
			}
			for (var result : running) {
				results.add(result.get());
			}
		}
		return results;
	}

	/** What one person sees: the board built only from the messages their connection receives. */
	private final class Screen {

		private final TestClient person;

		private BoardState state = new BoardState();

		private long seq;

		private SyncClient socket;

		Screen(TestClient person) {
			this.person = person;
			connect(null);
		}

		void disconnect() {
			socket.drop();
		}

		void reconnect() {
			connect(seq);
		}

		private void connect(Long lastSeq) {
			socket = SyncClient.join(port, person, board, lastSeq);
			var welcome = socket.next("welcome");
			if (lastSeq != null) {
				welcome.get("ops").forEach(this::apply);
				return;
			}
			welcome.at("/snapshot/elements")
				.forEach(e -> state.apply(List.of(new Change.Create(e.get("id").stringValue(), (ObjectNode) e))));
			seq = welcome.at("/snapshot/seq").longValue();
		}

		UUID submit(Map<String, Object> change) {
			return socket.submit(op(change));
		}

		/** Submits and waits until it is saved. */
		void edit(Map<String, Object> change) {
			var reply = awaitReply(submit(change));
			assertThat(reply.get("type").stringValue()).as("%s", reply).isEqualTo("committed");
		}

		JsonNode awaitReply(UUID opId) {
			while (true) {
				var message = receive();
				if (message.get("opId").stringValue().equals(opId.toString())) {
					return message;
				}
			}
		}

		void catchUp(long head) {
			while (seq < head) {
				receive();
			}
		}

		private JsonNode receive() {
			var message = socket.next();
			if (message.get("type").stringValue().equals("committed")) {
				apply(message);
			}
			return message;
		}

		private void apply(JsonNode operation) {
			assertThat(operation.get("seq").longValue()).as("no gaps or repeats").isEqualTo(seq + 1);
			state.apply(Change.parse(operation.get("changes")));
			seq++;
		}

		Map<String, ObjectNode> elements() {
			var elements = new LinkedHashMap<String, ObjectNode>();
			state.elements().forEach(element -> elements.put(element.get("id").stringValue(), element));
			return elements;
		}
	}
}
