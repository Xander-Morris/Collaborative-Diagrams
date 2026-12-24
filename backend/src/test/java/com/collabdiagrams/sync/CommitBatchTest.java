package com.collabdiagrams.sync;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.LongStream;

import com.collabdiagrams.IntegrationTest;
import com.collabdiagrams.TestClient;
import com.collabdiagrams.auth.UserRepository;
import com.collabdiagrams.board.BoardRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.socket.CloseStatus;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static com.collabdiagrams.sync.Elements.create;
import static com.collabdiagrams.sync.Elements.delete;
import static com.collabdiagrams.sync.Elements.node;
import static com.collabdiagrams.sync.Elements.op;
import static com.collabdiagrams.sync.Elements.update;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/** Edits that arrive while the database is busy with their board, arranged by holding the board's lock. */
class CommitBatchTest extends IntegrationTest {

	@Autowired
	private JdbcClient jdbc;

	@Autowired
	private TransactionTemplate transaction;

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

	private UUID board;

	private Room room;

	private RecordingSubscriber ada;

	@BeforeEach
	void openBoard() throws Exception {
		adasAccount = account("Ada");
		board = UUID.fromString(adasAccount.createBoard("Busy"));
		room = new Room(board, boards, users, log, snapshots, committer, messages, mock(Peers.class));
		ada = join(adasAccount);
		ada.next("welcome");
	}

	@AfterEach
	void closeBoard() {
		room.shutdown();
	}

	private RecordingSubscriber join(TestClient person) {
		var subscriber = new RecordingSubscriber(UUID.fromString(person.userId()));
		room.join(subscriber, null);
		return subscriber;
	}

	private UUID submit(RecordingSubscriber from, Map<String, Object> change) {
		var opId = UUID.randomUUID();
		submit(from, opId, change);
		return opId;
	}

	private void submit(RecordingSubscriber from, UUID opId, Map<String, Object> change) {
		room.submit(from, opId, Change.parse(JsonMapper.shared().valueToTree(op(change))));
	}

	/** Runs the task while nothing can be saved to the board. */
	private void whileBusy(Runnable task) {
		transaction.executeWithoutResult(_ -> {
			boards.lockHead(board);
			task.run();
		});
	}

	private void share(String access) {
		assertThat(adasAccount.patch("/api/boards/" + board, Map.of("linkAccess", access)).status()).isEqualTo(200);
	}

	private int transactionsUsed() {
		return jdbc.sql("SELECT count(DISTINCT xmin::text) FROM board_op WHERE board_id = :board")
			.param("board", board)
			.query(Integer.class)
			.single();
	}

	private static String opId(JsonNode message) {
		return message.get("opId").stringValue();
	}

	@Test
	void editsToABoardThatWasJustDeletedAreRefused() throws Exception {
		// This room wasn't told, as when the edit is already on its way.
		assertThat(adasAccount.delete("/api/boards/" + board).status()).isEqualTo(204);
		var edit = submit(ada, create(node("late")));
		var refused = ada.next("rejected");
		assertThat(opId(refused)).isEqualTo(edit.toString());
		assertThat(refused.get("reason").stringValue()).isEqualTo("forbidden");
	}

	@Test
	void waitingEditsAreSavedTogetherInTheOrderTheyArrived() throws Exception {
		whileBusy(() -> {
			for (int i = 1; i <= 10; i++) {
				submit(ada, create(node("n" + i)));
			}
		});
		for (int i = 1; i <= 10; i++) {
			var message = ada.next("committed");
			assertThat(message.get("seq").intValue()).isEqualTo(i);
			assertThat(message.at("/changes/0/element/id").stringValue()).isEqualTo("n" + i);
		}
		// The first may have started alone, before the others arrived.
		assertThat(transactionsUsed()).isLessThanOrEqualTo(2);
		assertThat(log.after(board, 0).stream().map(Operation::seq))
			.containsExactlyElementsOf(LongStream.rangeClosed(1, 10).boxed().toList());
		assertThat(log.after(board, 0).stream().map(Operation::actor)).containsOnly(ada.userId());
	}

	@Test
	void aLongQueueIsSavedInSeveralParts() throws Exception {
		whileBusy(() -> {
			for (int i = 1; i <= 250; i++) {
				submit(ada, create(node("n" + i)));
			}
		});
		for (int i = 1; i <= 250; i++) {
			assertThat(ada.next("committed").get("seq").intValue()).isEqualTo(i);
		}
		assertThat(transactionsUsed()).isBetween(3, 4);
	}

	@Test
	void refusingOneWaitingEditLeavesTheOthers() throws Exception {
		share("viewer");
		var viewer = join(account("Vic"));
		viewer.next("welcome");
		var created = UUID.randomUUID();
		whileBusy(() -> {
			submit(ada, create(node("first")));
			submit(ada, created, create(node("a")));
			submit(viewer, delete("a"));
			submit(ada, create(node("a")));
			submit(ada, update("a", "label", "Builds on the edit before it"));
			submit(ada, created, create(node("a")));
			submit(ada, delete("a"));
			submit(ada, update("a", "x", 5));
		});
		assertThat(viewer.next("rejected").get("reason").stringValue()).isEqualTo("forbidden");
		assertThat(ada.next("committed").get("seq").intValue()).isEqualTo(1);
		assertThat(opId(ada.next("committed"))).isEqualTo(created.toString());
		assertThat(ada.next("rejected").get("reason").stringValue()).isEqualTo("conflict");
		var labelled = ada.next("committed");
		assertThat(labelled.at("/changes/0/props/label").stringValue()).isEqualTo("Builds on the edit before it");
		assertThat(labelled.get("seq").intValue()).isEqualTo(3);
		var repeated = ada.next("committed");
		assertThat(opId(repeated)).as("sent twice").isEqualTo(created.toString());
		assertThat(repeated.get("seq").intValue()).isEqualTo(2);
		assertThat(ada.next("committed").get("seq").intValue()).isEqualTo(4);
		assertThat(ada.next("rejected").get("reason").stringValue()).isEqualTo("stale");
		assertThat(log.after(board, 0)).hasSize(4);
	}

	@Test
	void anEditThatCannotBeSavedDisconnectsOnlyItsSender() throws Exception {
		share("editor");
		var lin = join(account("Lin"));
		lin.next("welcome");
		whileBusy(() -> {
			submit(ada, create(node("first")));
			submit(ada, create(node("before")));
			submit(lin, create(node("impossible")));
			submit(ada, create(node("after")));
			// An open connection can outlive its account, and the log only accepts people who exist.
			jdbc.sql("DELETE FROM app_user WHERE id = :id").param("id", lin.userId()).update();
		});
		assertThat(lin.closeStatus()).isEqualTo(CloseStatus.SERVER_ERROR);
		for (var id : List.of("first", "before", "after")) {
			assertThat(ada.next("committed").at("/changes/0/element/id").stringValue()).isEqualTo(id);
		}
		assertThat(log.after(board, 0)).hasSize(3);
	}

	@Test
	void someoneWhoJoinsWhileEditsWaitIsWelcomedBeforeTheirOwn() throws Exception {
		share("editor");
		var account = account("Lin");
		var joined = new RecordingSubscriber[1];
		whileBusy(() -> {
			submit(ada, create(node("first")));
			submit(ada, create(node("second")));
			joined[0] = join(account);
			submit(joined[0], create(node("third")));
		});
		assertThat(joined[0].next("welcome").at("/snapshot/seq").intValue()).isEqualTo(2);
		assertThat(joined[0].next("committed").get("seq").intValue()).isEqualTo(3);
	}
}
