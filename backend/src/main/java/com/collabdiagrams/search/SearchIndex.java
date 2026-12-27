package com.collabdiagrams.search;

import java.text.Normalizer;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

import com.collabdiagrams.sync.SavedEdits;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The text on every board, for searching. A copy that is a moment behind: edits arrive in order, but may arrive twice
 * or leave gaps, and it knows from their numbers what to skip and what to look up.
 */
@Repository
class SearchIndex {

	private static final int MAX_BOARDS = 20;

	private static final int MAX_TEXTS = 3;

	private final JdbcClient jdbc;

	private final TransactionTemplate transaction;

	private final SavedEdits saved;

	private final JsonMapper json;

	SearchIndex(JdbcClient jdbc, TransactionTemplate transaction, SavedEdits saved, JsonMapper json) {
		this.jdbc = jdbc;
		this.transaction = transaction;
		this.saved = saved;
		this.json = json;
	}

	record Text(String elementId, String label) {
	}

	/** @param texts some of the text that matches, or none if only the title does */
	record Found(UUID boardId, String title, List<Text> texts) {
	}

	/**
	 * Makes sure a board has somewhere to keep its position. Never part of a larger transaction, because the first time
	 * for a board, it makes edits to that board wait until the transaction ends.
	 */
	void prepare(UUID boardId) {
		jdbc.sql("INSERT INTO board_search (board_id) SELECT id FROM board WHERE id = :board ON CONFLICT DO NOTHING")
			.param("board", boardId)
			.update();
	}

	/** The newest edit that is in the index, or 0. */
	long reached(UUID boardId) {
		return position(boardId, "").orElse(0L);
	}

	private Optional<Long> position(UUID boardId, String lock) {
		return jdbc.sql("SELECT indexed_seq FROM board_search WHERE board_id = :board" + lock)
			.param("board", boardId)
			.query(Long.class)
			.optional();
	}

	/** Takes in edits to a board, oldest first. */
	void add(UUID boardId, List<SavedEdits.Edit> edits) {
		prepare(boardId);
		transaction.executeWithoutResult(_ ->
		// Locked, because two servers can be adding the same edits. There is no position if the board was deleted.
		position(boardId, " FOR UPDATE").ifPresent(position -> {
			long reached = position;
			var labels = new HashMap<String, String>();
			for (var edit : edits) {
				reached = catchUp(boardId, reached, edit.seq() - 1, labels);
				if (edit.seq() == reached + 1) {
					note(edit, labels);
					reached = edit.seq();
				}
			}
			save(boardId, labels);
			jdbc.sql("UPDATE board_search SET indexed_seq = :seq WHERE board_id = :board")
				.param("seq", reached)
				.param("board", boardId)
				.update();
		}));
	}

	/** Reads edits that never arrived from the log. Returns how far it got, which is less if the log doesn't have them. */
	private long catchUp(UUID boardId, long reached, long last, Map<String, String> labels) {
		while (reached < last) {
			var missed = saved.after(boardId, reached, Math.min(last - reached, Delivery.BATCH));
			if (missed.isEmpty()) {
				break;
			}
			missed.forEach(edit -> note(edit, labels));
			reached = missed.getLast().seq();
		}
		return reached;
	}

	/** Remembers the text each element has after an edit. Empty text and a deleted element are the same here. */
	private static void note(SavedEdits.Edit edit, Map<String, String> labels) {
		for (var change : edit.changes()) {
			switch (change.get("type").stringValue()) {
				case "create" -> note(change.at("/element/id"), change.at("/element/label"), labels);
				case "update" -> note(change.get("id"), change.at("/props/label"), labels);
				default -> labels.put(change.get("id").stringValue(), "");
			}
		}
	}

	private static void note(JsonNode id, JsonNode label, Map<String, String> labels) {
		// Most updates only move something.
		if (label.isString()) {
			labels.put(id.stringValue(), label.stringValue());
		}
	}

	private void save(UUID boardId, Map<String, String> labels) {
		var rows = json.createArrayNode();
		labels.forEach((id, label) -> rows.addObject()
			.put("id", id)
			.put("label", label)
			.set("words", json.valueToTree(words(label))));
		var text = json.writeValueAsString(rows);
		jdbc.sql("""
				DELETE FROM board_text t USING jsonb_to_recordset(CAST(:rows AS jsonb)) AS new (id text, words text[])
				WHERE t.board_id = :board AND t.element_id = new.id AND new.words = '{}'
				""").param("rows", text).param("board", boardId).update();
		jdbc.sql("""
				INSERT INTO board_text (board_id, element_id, label, words)
				SELECT :board, id, label, array_to_tsvector(words)
				FROM jsonb_to_recordset(CAST(:rows AS jsonb)) AS new (id text, label text, words text[])
				WHERE words <> '{}'
				ON CONFLICT (board_id, element_id) DO UPDATE SET label = excluded.label, words = excluded.words
				""").param("rows", text).param("board", boardId).update();
	}

	/**
	 * Boards on this person's list, those edited last first, with every word of the query in their title or in one text.
	 * Asks who is a member now, so losing access to a board also removes it from here at once.
	 */
	List<Found> search(UUID userId, String query) {
		// Safe to put together, because words are only letters and digits.
		var wanted = words(query).stream().map(word -> "'" + word + "':*").collect(Collectors.joining(" & "));
		return jdbc.sql("""
				WITH hit AS (
				    SELECT t.board_id, t.element_id, t.label,
				           row_number() OVER (PARTITION BY t.board_id ORDER BY t.element_id) AS number
				    FROM board_text t JOIN board_member m ON m.board_id = t.board_id
				    WHERE m.user_id = :user AND t.words @@ CAST(:wanted AS tsquery)
				), found AS (
				    SELECT board_id, jsonb_agg(
				        jsonb_build_object('elementId', element_id, 'label', label) ORDER BY element_id) AS texts
				    FROM hit WHERE number <= :texts GROUP BY board_id
				)
				SELECT b.id, b.title, COALESCE(found.texts, '[]') AS texts
				FROM board_member m JOIN board b ON b.id = m.board_id LEFT JOIN found ON found.board_id = b.id
				WHERE m.user_id = :user
				  AND (found.board_id IS NOT NULL OR strpos(lower(b.title), lower(:query)) > 0)
				ORDER BY b.updated_at DESC, b.id DESC LIMIT :boards
				""")
			.param("user", userId)
			.param("wanted", wanted)
			.param("texts", MAX_TEXTS)
			.param("query", query.strip())
			.param("boards", MAX_BOARDS)
			.query((rs, _) -> new Found(rs.getObject("id", UUID.class), rs.getString("title"),
					List.of(json.readValue(rs.getString("texts"), Text[].class))))
			.list();
	}

	/**
	 * Splits text the same way for boards and queries. Postgres can do this too, but takes "example.com/pay" for a
	 * single word, and depends on the database's language for what is a capital.
	 */
	private static List<String> words(String text) {
		var plain = Normalizer.normalize(text, Normalizer.Form.NFC).toLowerCase(Locale.ROOT);
		return Arrays.stream(plain.split("[^\\p{L}\\p{M}\\p{N}]+")).filter(word -> !word.isEmpty()).toList();
	}
}
