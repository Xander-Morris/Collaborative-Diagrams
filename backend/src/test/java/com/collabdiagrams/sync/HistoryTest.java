package com.collabdiagrams.sync;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.collabdiagrams.IntegrationTest;
import com.collabdiagrams.TestClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;

import static com.collabdiagrams.sync.Elements.create;
import static com.collabdiagrams.sync.Elements.delete;
import static com.collabdiagrams.sync.Elements.node;
import static com.collabdiagrams.sync.Elements.op;
import static com.collabdiagrams.sync.Elements.update;
import static org.assertj.core.api.Assertions.assertThat;

class HistoryTest extends IntegrationTest {

	@Autowired
	private JdbcClient jdbc;

	private TestClient ada;

	private TestClient lin;

	private String board;

	private String versions;

	@BeforeEach
	void createSharedBoard() {
		ada = account("Ada");
		lin = account("Lin");
		board = ada.createBoard("Plan");
		versions = "/api/boards/" + board + "/versions";
		ada.patch("/api/boards/" + board, Map.of("linkAccess", "editor"));
	}

	/** Commits one operation, and says when it happened. */
	private void edit(TestClient person, String time, Map<String, Object> change) {
		var client = SyncClient.join(port, person, board, null);
		client.next("welcome");
		client.submit(op(change));
		var seq = client.next("committed").get("seq").longValue();
		client.drop();
		jdbc.sql("UPDATE board_op SET created_at = CAST(:time AS timestamptz) WHERE board_id = :board AND seq = :seq")
			.param("time", time)
			.param("board", UUID.fromString(board))
			.param("seq", seq)
			.update();
	}

	private List<String> idsAt(long seq) {
		var response = ada.get(versions + "/" + seq);
		assertThat(response.status()).isEqualTo(200);
		assertThat(response.body().get("seq").longValue()).isEqualTo(seq);
		return response.body().get("elements").valueStream().map(element -> element.get("id").stringValue()).toList();
	}

	@Test
	void editsCloseInTimeAreOneVersion() {
		assertThat(ada.get(versions).body().get("items").size()).isZero();
		edit(ada, "2026-01-01T10:01:00Z", create(node("a")));
		edit(lin, "2026-01-01T10:08:00Z", create(node("b")));
		edit(lin, "2026-01-01T10:09:00Z", update("b", "x", 5));
		edit(lin, "2026-01-01T10:31:00Z", delete("a"));

		var page = ada.get(versions).body();
		assertThat(page.get("nextBefore").isNull()).isTrue();
		assertThat(page.at("/items/0/seq").longValue()).isEqualTo(4);
		assertThat(page.at("/items/0/edits").longValue()).isEqualTo(1);
		assertThat(page.at("/items/0/people/0/displayName").stringValue()).isEqualTo("Lin");
		assertThat(page.at("/items/0/people/0/id").stringValue()).isEqualTo(lin.userId());
		assertThat(page.at("/items/1/seq").longValue()).isEqualTo(3);
		assertThat(page.at("/items/1/edits").longValue()).isEqualTo(3);
		assertThat(page.at("/items/1/savedAt").stringValue()).startsWith("2026-01-01T10:09");
		assertThat(page.at("/items/1/people").valueStream().map(person -> person.get("displayName").stringValue()))
			.containsExactlyInAnyOrder("Ada", "Lin");
		assertThat(page.get("items").size()).isEqualTo(2);

		var first = ada.get(versions + "?limit=1").body();
		assertThat(first.get("nextBefore").longValue()).isEqualTo(4);
		var second = ada.get(versions + "?limit=1&before=4").body();
		assertThat(second.at("/items/0/seq").longValue()).isEqualTo(3);
		assertThat(second.get("nextBefore").isNull()).isTrue();
	}

	/** {@link IntegrationTest} takes a snapshot every 5 operations. */
	@Test
	void aVersionIsTheWholeBoardAtThatPointBeforeOrAfterTheSnapshot() throws Exception {
		var time = "2026-01-01T10:00:00Z";
		for (var id : List.of("a", "b", "c", "d", "e", "f")) {
			edit(ada, time, create(node(id)));
		}
		edit(ada, time, delete("a"));
		for (int tries = 0; snapshotSeq() == 0; tries++) {
			assertThat(tries).isLessThan(200);
			Thread.sleep(50);
		}
		assertThat(idsAt(2)).containsExactly("a", "b");
		assertThat(idsAt(6)).containsExactly("a", "b", "c", "d", "e", "f");
		assertThat(idsAt(7)).containsExactly("b", "c", "d", "e", "f");
		assertThat(ada.get(versions + "/8").status()).isEqualTo(404);
		assertThat(ada.get(versions + "/0").status()).isEqualTo(400);
	}

	private long snapshotSeq() {
		return jdbc.sql("SELECT seq FROM board_snapshot WHERE board_id = :board")
			.param("board", UUID.fromString(board))
			.query(Long.class)
			.optional()
			.orElse(0L);
	}

	@Test
	void onlyEditorsSeeHistory() {
		edit(ada, "2026-01-01T10:00:00Z", create(node("a")));
		assertThat(lin.get(versions).status()).isEqualTo(200);
		ada.patch("/api/boards/" + board, Map.of("linkAccess", "viewer"));
		assertThat(lin.get(versions).status()).isEqualTo(403);
		assertThat(lin.get(versions + "/1").status()).isEqualTo(403);
		ada.patch("/api/boards/" + board, Map.of("linkAccess", "none"));
		assertThat(lin.get(versions).status()).isEqualTo(404);
		assertThat(anonymous().get(versions).status()).isEqualTo(401);
	}
}
