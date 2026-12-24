package com.collabdiagrams.sync;

import java.util.List;
import java.util.UUID;

import com.collabdiagrams.IntegrationTest;
import com.collabdiagrams.TestClient;
import com.collabdiagrams.auth.UserRepository;
import com.collabdiagrams.board.BoardRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import tools.jackson.databind.JsonNode;

import static com.collabdiagrams.sync.Elements.connector;
import static com.collabdiagrams.sync.Elements.create;
import static com.collabdiagrams.sync.Elements.delete;
import static com.collabdiagrams.sync.Elements.node;
import static com.collabdiagrams.sync.Elements.op;
import static com.collabdiagrams.sync.Elements.update;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/** {@link IntegrationTest} takes a snapshot every 5 operations. */
class SnapshotTest extends IntegrationTest {

	@Autowired
	private JdbcClient jdbc;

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

	private TestClient ada;

	private UUID board;

	@BeforeEach
	void drawSevenOperations() {
		ada = account("Ada");
		board = UUID.fromString(ada.createBoard("Old"));
		var client = SyncClient.join(port, ada, board.toString(), null);
		client.next("welcome");
		for (var change : List.of(create(node("a")), create(node("b")), create(connector("ab", "a", "b")),
				update("a", "x", 1.5), create(node("c")), update("a", "label", "After"), delete("b"))) {
			client.submit(op(change));
			client.next("committed");
		}
	}

	/** What a server that has never seen the board shows. */
	private JsonNode openElsewhere() throws InterruptedException {
		var room = new Room(board, boards, users, log, snapshots, committer, messages, mock(Peers.class));
		var subscriber = new RecordingSubscriber(UUID.fromString(ada.userId()));
		room.join(subscriber, null);
		var snapshot = subscriber.next("welcome").get("snapshot");
		room.shutdown();
		return snapshot;
	}

	private long awaitSnapshot(long seq) throws InterruptedException {
		for (int tries = 0; tries < 200; tries++) {
			var found = snapshots.find(board);
			if (found.isPresent() && found.get().seq() >= seq) {
				return found.get().seq();
			}
			Thread.sleep(50);
		}
		throw new AssertionError("No snapshot was saved");
	}

	@Test
	void openingABoardReplaysOnlyWhatCameAfterTheSnapshot() throws Exception {
		assertThat(awaitSnapshot(5)).isEqualTo(5);
		jdbc.sql("DELETE FROM board_snapshot WHERE board_id = :board").param("board", board).update();
		var replayed = openElsewhere();
		awaitSnapshot(7); // Opening it noticed there was none.

		// Without the history, only the snapshot can explain the board.
		jdbc.sql("DELETE FROM board_op WHERE board_id = :board AND seq <= 7").param("board", board).update();
		var loaded = openElsewhere();
		assertThat(loaded).isEqualTo(replayed);
		assertThat(loaded.get("seq").longValue()).isEqualTo(7);
		assertThat(loaded.get("elements").valueStream().map(element -> element.get("id").stringValue()))
			.containsExactly("a", "c");
	}

	@Test
	void operationsAfterTheSnapshotAreAppliedToIt() throws Exception {
		assertThat(awaitSnapshot(5)).isEqualTo(5);
		jdbc.sql("DELETE FROM board_op WHERE board_id = :board AND seq <= 5").param("board", board).update();
		var loaded = openElsewhere();
		assertThat(loaded.get("seq").longValue()).isEqualTo(7);
		assertThat(loaded.at("/elements/0/label").stringValue()).isEqualTo("After");
		assertThat(loaded.get("elements").size()).isEqualTo(2);
	}

	@Test
	void anOlderSnapshotNeverReplacesANewerOne() throws Exception {
		awaitSnapshot(5);
		snapshots.save(board, 6, List.of());
		snapshots.save(board, 4, List.of());
		assertThat(snapshots.find(board).orElseThrow().seq()).isEqualTo(6);
	}

	@Test
	void theFirstOfEveryFiftyOperationsIsKeptForOldVersions() throws Exception {
		awaitSnapshot(5);
		for (long seq = 10; seq <= 115; seq += 5) {
			snapshots.save(board, seq, List.of());
		}
		assertThat(jdbc.sql("SELECT seq FROM board_snapshot WHERE board_id = :board ORDER BY seq")
			.param("board", board)
			.query(Long.class)
			.list()).containsExactly(5L, 50L, 100L, 115L);
		assertThat(snapshots.find(board, 99).orElseThrow().seq()).isEqualTo(50);
	}
}
