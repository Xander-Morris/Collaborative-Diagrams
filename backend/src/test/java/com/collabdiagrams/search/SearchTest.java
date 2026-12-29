package com.collabdiagrams.search;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import com.collabdiagrams.TestClient;
import com.collabdiagrams.sync.BoardReader;
import com.collabdiagrams.sync.Elements;
import com.collabdiagrams.sync.SavedEdits;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import static com.collabdiagrams.sync.Elements.connector;
import static com.collabdiagrams.sync.Elements.create;
import static com.collabdiagrams.sync.Elements.delete;
import static com.collabdiagrams.sync.Elements.update;
import static org.assertj.core.api.Assertions.assertThat;

class SearchTest extends SearchIntegrationTest {

	@Autowired
	private SearchIndex index;

	@Autowired
	private SearchFeed feed;

	@Autowired
	private SavedEdits saved;

	@Autowired
	private BoardReader reader;

	private TestClient ada;

	private String board;

	@BeforeEach
	void createBoard() {
		ada = account("Ada");
		board = ada.createBoard("Checkout");
	}

	private static Map<String, Object> node(String id, String label) {
		var node = new HashMap<>(Elements.node(id));
		node.put("label", label);
		return create(node);
	}

	@SuppressWarnings("unchecked")
	private void write(String... labels) {
		edit(ada, board, IntStream.range(0, labels.length).mapToObj(i -> node("n" + i, labels[i])).toArray(Map[]::new));
		awaitIndexed(board);
	}

	private List<SavedEdits.Edit> edits() {
		return saved.after(UUID.fromString(board), 0, 1000);
	}

	/** As if nothing on this board was ever indexed. */
	private void forget() {
		awaitIndexed(board);
		jdbc.sql("DELETE FROM board_search WHERE board_id = :board").param("board", UUID.fromString(board)).update();
	}

	@Test
	void textIsFoundByTheStartOfEachWord() {
		write("Payment retries", "Payments\nledger", "auth-service", "https://example.com/pay_v2", "CAFÉ", "結帳 流程");
		assertThat(labels(ada, "retr pay")).containsExactly("Payment retries");
		assertThat(labels(ada, " PAYMENT ")).containsExactly("Payment retries", "Payments\nledger");
		assertThat(labels(ada, "service")).containsExactly("auth-service");
		assertThat(labels(ada, "example.com/pay")).containsExactly("https://example.com/pay_v2");
		// An accent can be part of the letter or a character of its own.
		assertThat(labels(ada, "cafe\u0301")).containsExactly("CAFÉ");
		assertThat(labels(ada, "流")).containsExactly("結帳 流程");
		assertThat(titles(ada, "ayment")).isEmpty();
	}

	@Test
	void punctuationIsNeverPartOfTheQueryLanguage() {
		write("a & b", "100%", "it's");
		assertThat(labels(ada, "b & | ! ( ) : * '")).containsExactly("a & b");
		assertThat(labels(ada, "it's")).containsExactly("it's");
		assertThat(titles(ada, "%")).isEmpty();
		assertThat(titles(ada, "_")).isEmpty();
		assertThat(titles(ada, "' OR true --")).isEmpty();
	}

	@Test
	void boardsAreFoundByTitleRightAfterRenaming() {
		assertThat(titles(ada, "heck")).containsExactly("Checkout");
		ada.patch("/api/boards/" + board, Map.of("title", "50% off"));
		assertThat(titles(ada, "heck")).isEmpty();
		assertThat(titles(ada, "50% O")).containsExactly("50% off");
	}

	@Test
	void theIndexFollowsEdits() {
		edit(ada, board, node("a", "alpha"), node("b", "bravo"), create(connector("c", "a", "b")),
				update("c", "label", "calls"), update("a", "x", 50));
		awaitIndexed(board);
		assertThat(labels(ada, "alpha")).containsExactly("alpha");
		assertThat(labels(ada, "calls")).containsExactly("calls");

		// Deleting a shape takes its connectors too.
		edit(ada, board, update("b", "label", "beta"), delete("a"));
		awaitIndexed(board);
		assertThat(labels(ada, "alpha")).isEmpty();
		assertThat(labels(ada, "calls")).isEmpty();
		assertThat(labels(ada, "bravo")).isEmpty();
		assertThat(labels(ada, "beta")).containsExactly("beta");

		edit(ada, board, node("a", "alpha"), update("b", "label", "..."));
		awaitIndexed(board);
		assertThat(labels(ada, "alpha")).containsExactly("alpha");
		assertThat(labels(ada, "beta")).isEmpty();
	}

	@Test
	void resultsAreLimitedAndTheLatestBoardsComeFirst() {
		write("same 0", "same 1", "same 2", "same 3");
		var newer = ada.createBoard("Newer");
		edit(ada, newer, node("a", "same"));
		awaitIndexed(newer);
		assertThat(titles(ada, "same")).containsExactly("Newer", "Checkout");
		assertThat(labels(ada, "same")).containsExactly("same", "same 0", "same 1", "same 2");
		for (int i = 0; i < 21; i++) {
			ada.createBoard("Copy");
		}
		assertThat(titles(ada, "copy")).hasSize(20);
	}

	@Test
	void onlyMembersFindABoard() {
		write("secret plan");
		var lin = account("Lin");
		assertThat(titles(lin, "secret")).isEmpty();
		assertThat(titles(lin, "checkout")).isEmpty();
		ada.post("/api/boards/" + board + "/members", Map.of("email", lin.email(), "role", "viewer"));
		assertThat(labels(lin, "secret")).containsExactly("secret plan");
		ada.delete("/api/boards/" + board + "/members/" + lin.userId());
		assertThat(titles(lin, "secret")).isEmpty();
	}

	@Test
	void badQueriesAreRefused() {
		assertThat(request(anonymous(), "a").status()).isEqualTo(401);
		assertThat(request(ada, " ").status()).isEqualTo(400);
		assertThat(request(ada, "a".repeat(101)).status()).isEqualTo(400);
		assertThat(request(ada, "a\0").status()).isEqualTo(400);
	}

	@Test
	void repeatedEditsChangeNothing() {
		edit(ada, board, node("a", "old"), update("a", "label", "new"));
		awaitIndexed(board);
		index.add(UUID.fromString(board), edits().subList(0, 1));
		index.add(UUID.fromString(board), edits());
		assertThat(labels(ada, "new")).containsExactly("new");
		assertThat(labels(ada, "old")).isEmpty();
		assertThat(position("indexed_seq", board)).isEqualTo(2);
	}

	@Test
	void missingEditsAreReadFromTheLog() {
		edit(ada, board, node("a", "alpha"), node("b", "bravo"), node("c", "charlie"));
		forget();
		index.add(UUID.fromString(board), edits().subList(2, 3));
		assertThat(labels(ada, "alpha")).containsExactly("alpha");
		assertThat(labels(ada, "charlie")).containsExactly("charlie");
	}

	/** Such as after restoring the database from a backup, when Kafka still has newer edits. */
	@Test
	void editsTheLogDoesNotHaveAreIgnored() {
		write("alpha");
		index.add(UUID.fromString(board), List.of(new SavedEdits.Edit(9, edits().getFirst().changes())));
		assertThat(position("indexed_seq", board)).isEqualTo(1);
	}

	@Test
	void editsToADeletedBoardAreIgnored() {
		write("alpha");
		var late = edits();
		ada.delete("/api/boards/" + board);
		index.add(UUID.fromString(board), late);
		assertThat(jdbc.sql("SELECT count(*) FROM board_text WHERE board_id = :board")
			.param("board", UUID.fromString(board))
			.query(Long.class)
			.single()).isZero();
	}

	@Test
	void whatAStoppedServerLeftBehindIsFound() {
		edit(ada, board, node("a", "alpha"));
		forget();
		assertThat(labels(ada, "alpha")).isEmpty();
		feed.checkAll();
		awaitIndexed(board);
		assertThat(labels(ada, "alpha")).containsExactly("alpha");
	}

	/** However the messages arrive, the index has exactly the text that is on the board. */
	@Test
	@SuppressWarnings("unchecked")
	void theIndexAgreesWithTheBoard() {
		var seed = Long.getLong("sync.seed", System.nanoTime());
		var random = new Random(seed);
		var there = new ArrayList<String>();
		var changes = new ArrayList<Map<String, Object>>();
		for (int i = 0; i < 150; i++) {
			var id = "e" + random.nextInt(12);
			var label = random.nextInt(5) == 0 ? "" : "text " + i;
			if (!there.contains(id)) {
				there.add(id);
				changes.add(node(id, label));
			}
			else if (random.nextInt(4) == 0) {
				there.remove(id);
				changes.add(delete(id));
			}
			else {
				changes.add(update(id, "label", label));
			}
		}
		edit(ada, board, changes.toArray(Map[]::new));
		forget();
		var id = UUID.fromString(board);
		var all = edits();
		for (int from = 0; from < all.size(); from += 10) {
			var batch = new ArrayList<>(all.subList(random.nextInt(from + 1), from + 10));
			batch.removeIf(_ -> random.nextInt(5) == 0);
			if (random.nextInt(4) == 0) {
				Collections.shuffle(batch, random);
			}
			index.add(id, batch);
		}
		index.add(id, all.subList(all.size() - 1, all.size()));

		var expected = reader.elementsAt(id, all.size())
			.stream()
			.filter(element -> !element.get("label").stringValue().isEmpty())
			.collect(Collectors.toMap(element -> element.get("id").stringValue(),
					element -> element.get("label").stringValue()));
		var actual = jdbc.sql("SELECT element_id, label FROM board_text WHERE board_id = :board")
			.param("board", id)
			.query((rs, _) -> Map.entry(rs.getString("element_id"), rs.getString("label")))
			.list();
		assertThat(actual).as("seed " + seed).containsExactlyInAnyOrderElementsOf(expected.entrySet());
	}
}
