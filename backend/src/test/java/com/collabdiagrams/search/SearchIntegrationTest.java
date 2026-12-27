package com.collabdiagrams.search;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.BooleanSupplier;

import com.collabdiagrams.IntegrationTest;
import com.collabdiagrams.TestClient;
import com.collabdiagrams.sync.SyncClient;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.util.UriComponentsBuilder;
import tools.jackson.databind.JsonNode;

import static org.assertj.core.api.Assertions.assertThat;

/** What the tests with and without Kafka share. */
abstract class SearchIntegrationTest extends IntegrationTest {

	@Autowired
	protected JdbcClient jdbc;

	static void until(BooleanSupplier condition) {
		for (int tries = 0; !condition.getAsBoolean(); tries++) {
			assertThat(tries).isLessThan(600);
			try {
				Thread.sleep(50);
			}
			catch (InterruptedException ex) {
				throw new IllegalStateException(ex);
			}
		}
	}

	/** Makes edits one by one, and waits until they are saved but not until they can be found. */
	@SafeVarargs
	protected final void edit(TestClient person, String board, Map<String, Object>... changes) {
		edit(port, person, board, changes);
	}

	@SafeVarargs
	protected static void edit(int port, TestClient person, String board, Map<String, Object>... changes) {
		var client = SyncClient.join(port, person, board, null);
		client.next("welcome");
		for (var change : changes) {
			client.submit(List.of(change));
			client.next("committed");
		}
		client.drop();
	}

	protected static TestClient.Response request(TestClient person, String query) {
		var path = UriComponentsBuilder.fromPath("/api/search").queryParam("q", "{q}").encode().buildAndExpand(query);
		return person.get(path.toUriString());
	}

	/** The titles of the boards found. */
	protected static List<String> titles(TestClient person, String query) {
		return items(person, query).stream().map(item -> item.get("title").stringValue()).toList();
	}

	/** The texts found, on all boards. */
	protected static List<String> labels(TestClient person, String query) {
		return items(person, query).stream()
			.flatMap(item -> item.get("texts").valueStream())
			.map(text -> text.get("label").stringValue())
			.toList();
	}

	private static List<JsonNode> items(TestClient person, String query) {
		var response = request(person, query);
		assertThat(response.status()).isEqualTo(200);
		return response.body().get("items").valueStream().toList();
	}

	protected long position(String column, String board) {
		return jdbc.sql("SELECT " + column + " FROM board_search WHERE board_id = :board")
			.param("board", UUID.fromString(board))
			.query(Long.class)
			.optional()
			.orElse(0L);
	}

	protected void awaitIndexed(String board) {
		until(() -> jdbc.sql("""
				SELECT count(*) = 1 FROM board b JOIN board_search s ON s.board_id = b.id
				WHERE b.id = :board AND s.indexed_seq = b.head_seq
				""").param("board", UUID.fromString(board)).query(Boolean.class).single());
	}
}
