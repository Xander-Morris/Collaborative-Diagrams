package com.collabdiagrams.sync;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Predicate;
import java.util.stream.IntStream;

import com.collabdiagrams.Application;
import com.collabdiagrams.IntegrationTest;
import com.collabdiagrams.TestClient;
import com.collabdiagrams.auth.UserRepository;
import com.collabdiagrams.board.BoardRepository;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.simple.JdbcClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static com.collabdiagrams.sync.Elements.create;
import static com.collabdiagrams.sync.Elements.node;
import static com.collabdiagrams.sync.Elements.op;
import static com.collabdiagrams.sync.Elements.update;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.RETURNS_DEEP_STUBS;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.mockito.ArgumentMatchers.anyString;

/** One board on two whole servers that share only the database. Ada uses one and Lin the other. */
class PeersTest extends IntegrationTest {

	private static ConfigurableApplicationContext second;

	@Autowired
	private Environment environment;

	@Autowired
	private JdbcClient jdbc;

	@Autowired
	private JsonMapper json;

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

	private int secondPort;

	private SyncClient ada;

	private SyncClient lin;

	@BeforeEach
	void openOneBoardOnTwoServers() {
		if (second == null) {
			var settings = List
				.of("spring.datasource.url", "spring.datasource.username", "spring.datasource.password",
						"app.snapshot-interval", "app.peer-interval", "FAKE_LOGIN_URL")
				.stream()
				.map(name -> "--" + name + "=" + environment.getProperty(name));
			var args = new ArrayList<>(settings.toList());
			args.add("--server.port=0");
			second = new SpringApplicationBuilder(Application.class).profiles("fake-login")
				.run(args.toArray(String[]::new));
		}
		secondPort = second.getEnvironment().getRequiredProperty("local.server.port", Integer.class);
		adasAccount = account("Ada");
		linsAccount = account("Lin");
		board = adasAccount.createBoard("Together");
		var invite = Map.of("email", linsAccount.email(), "role", "editor");
		assertThat(adasAccount.post("/api/boards/" + board + "/members", invite).status()).isEqualTo(201);
		ada = SyncClient.join(port, adasAccount, board, null);
		ada.next("welcome");
		lin = SyncClient.join(secondPort, elsewhere(linsAccount, secondPort), board, null);
		lin.next("welcome");
		awaitPeople(ada, "Lin");
		awaitPeople(lin, "Ada");
	}

	@AfterAll
	static void stopTheSecondServer() {
		second.close();
		second = null;
	}

	private static JsonNode await(SyncClient client, Predicate<JsonNode> wanted) {
		while (true) {
			var message = client.nextPresence();
			if (wanted.test(message)) {
				return message;
			}
		}
	}

	private static JsonNode awaitPeople(SyncClient client, String... names) {
		return await(client, message -> message.path("people").isArray() && message.get("people")
			.valueStream()
			.map(person -> person.get("displayName").stringValue())
			.toList()
			.equals(List.of(names)));
	}

	private static JsonNode awaitPointer(SyncClient client, int x) {
		return await(client, message -> message.at("/cursor/x").intValue(-1) == x);
	}

	private static void point(SyncClient client, int x) {
		client.send(Map.of("type", "presence", "cursor", Map.of("x", x, "y", 0), "drag", List.of()));
	}

	@Test
	void editsReachTheOtherServerAtOnce() {
		ada.submit(op(create(node("a"))));
		ada.next("committed");
		lin.next("committed");
		var start = System.nanoTime();
		for (int turn = 0; turn < 20; turn++) {
			var from = turn % 2 == 0 ? ada : lin;
			var id = from.submit(op(update("a", "x", turn)));
			for (var client : List.of(ada, lin)) {
				assertThat(client.next("committed").get("opId").stringValue()).isEqualTo(id.toString());
			}
		}
		// Waiting for the check-in each second instead would take about 20.
		assertThat(Duration.ofNanos(System.nanoTime() - start)).isLessThan(Duration.ofSeconds(8));
	}

	@Test
	void pointersAndDragsReachTheOtherServer() {
		// Too long for one notification, and with characters that take several bytes.
		var frames = IntStream.range(0, 200)
			.mapToObj(i -> Map.of("id", "shape-with-a-long-name-" + i, "x", i, "y", 2, "w", 30, "h", 40))
			.toList();
		ada.send(Map.of("type", "presence", "cursor", Map.of("x", 5, "y", 6), "drag", frames));
		assertThat(awaitPointer(lin, 5).get("drag")).isEqualTo(json.valueToTree(frames));
		ada.drop();
		awaitPeople(lin);
	}

	@Test
	void namesKeepTheirCharacters() {
		var zoe = elsewhere(adasAccount, port);
		jdbc.sql("UPDATE app_user SET display_name = 'Zoë 🎨' WHERE id = :id")
			.param("id", UUID.fromString(adasAccount.userId()))
			.update();
		SyncClient.join(port, zoe, board, null);
		awaitPeople(lin, "Ada", "Zoë 🎨");
	}

	@Test
	void newDetailsReachEveryServer() {
		assertThat(linsAccount.patch("/api/boards/" + board, Map.of("title", "Renamed")).status()).isEqualTo(200);
		ada.awaitDetails();
		lin.awaitDetails();
	}

	@Test
	void losingAccessCountsOnEveryServer() {
		var removed = adasAccount.delete("/api/boards/" + board + "/members/" + linsAccount.userId());
		assertThat(removed.status()).isEqualTo(204);
		assertThat(lin.closeCode()).isEqualTo(Subscriber.NOT_FOUND.getCode());
		awaitPeople(ada);
	}

	/** Whoever made the account may not be its owner, and may have the board open or a ticket they haven't used. */
	@Test
	void linkingAnAccountDisconnectsEarlierLoginsFromEveryServer() {
		var here = SyncClient.join(port, linsAccount, board, null);
		here.next("welcome");
		var intruder = elsewhere(linsAccount, secondPort);
		var unused = intruder.post("/api/boards/" + board + "/ticket", null).text("ticket");

		linsAccount.linkGitHub();
		assertThat(lin.closeCode()).isEqualTo(Subscriber.ACCESS_CHANGED.getCode());
		assertThat(here.closeCode()).isEqualTo(Subscriber.ACCESS_CHANGED.getCode());
		assertThat(intruder.post("/api/boards/" + board + "/ticket", null).status()).isEqualTo(401);
		var late = SyncClient.connect(secondPort);
		late.send(Map.of("type", "hello", "ticket", unused));
		assertThat(late.closeCode()).isEqualTo(Subscriber.ACCESS_CHANGED.getCode());

		var back = SyncClient.join(port, linsAccount, board, null);
		back.next("welcome");
		ada.submit(op(create(node("a"))));
		ada.next("committed");
		back.next("committed");
	}

	@Test
	void anEditNobodyAnnouncedStillArrives() throws Exception {
		// Like a server that stops right after committing.
		var room = new Room(UUID.fromString(board), boards, users, log, snapshots, committer, messages,
				mock(Peers.class));
		var subscriber = new RecordingSubscriber(UUID.fromString(adasAccount.userId()));
		room.join(subscriber, null);
		subscriber.next("welcome");
		room.submit(subscriber, UUID.randomUUID(), Change.parse(json.valueToTree(op(create(node("a"))))));
		assertThat(ada.next("committed").get("seq").longValue()).isEqualTo(1);
		assertThat(lin.next("committed").get("seq").longValue()).isEqualTo(1);
		room.shutdown();
	}

	@Test
	void peopleOnACrashedServerDisappear() {
		var crashed = new Peers(jdbc, json, Duration.ofSeconds(1));
		var ghost = new Person(UUID.randomUUID(), UUID.randomUUID(), "Ghost", "#000", false);
		crashed.publish(new PeerMessage.People(UUID.fromString(board), crashed.server(), List.of(ghost), 0, false));
		awaitPeople(ada, "Lin", "Ghost");
		// It never says goodbye.
		awaitPeople(ada, "Lin");
		var late = "{\"type\":\"presence\",\"cursor\":{\"x\":13,\"y\":0}}";
		crashed.publish(new PeerMessage.Pointer(UUID.fromString(board), crashed.server(), late));
		crashed.publish(new PeerMessage.People(UUID.fromString(board), crashed.server(), List.of(ghost), 0, false));
		await(ada, message -> {
			assertThat(message.at("/cursor/x").intValue(-1)).isNotEqualTo(13);
			return message.path("people").size() == 2;
		});
		crashed.destroy();
	}

	@Test
	void serversFindEachOtherAgainAfterLosingTheDatabase() throws Exception {
		var killed = jdbc.sql("""
				SELECT pg_terminate_backend(pid) FROM pg_stat_activity
				WHERE datname = current_database() AND query = 'LISTEN board_peers'
				""").query(Boolean.class).list();
		assertThat(killed).hasSizeGreaterThanOrEqualTo(2);
		ada.submit(op(create(node("a"))));
		assertThat(lin.next("committed").get("seq").longValue()).isEqualTo(1);
		Thread.sleep(2500); // Both are listening again.
		point(ada, 7);
		awaitPointer(lin, 7);
	}

	@Test
	void messagesThatMakeNoSenseAreIgnored() {
		jdbc.sql("SELECT pg_notify('board_peers', 'nonsense')").query((_, _) -> true).list();
		point(ada, 8);
		awaitPointer(lin, 8);
	}

	@Test
	void aFailedAnnouncementDoesNotStopTheNext() {
		var broken = mock(JdbcClient.class, RETURNS_DEEP_STUBS);
		when(broken.sql(anyString())).thenThrow(new IllegalStateException("database down"));
		var peers = new Peers(broken, json, Duration.ofSeconds(1));
		peers.publish(new PeerMessage.Committed(UUID.randomUUID(), 1));
		verify(broken, timeout(10_000).times(1)).sql(anyString());
		peers.publish(new PeerMessage.Committed(UUID.randomUUID(), 2));
		verify(broken, timeout(10_000).times(2)).sql(anyString());
		peers.destroy();
	}
}
