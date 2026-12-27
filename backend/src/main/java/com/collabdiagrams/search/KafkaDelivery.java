package com.collabdiagrams.search;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

import com.collabdiagrams.sync.SavedEdits;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.kafka.core.KafkaAdmin;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

/**
 * Publishes edits to Kafka, from where {@link EditConsumer} takes them to the index. The log they are read from is
 * saved with the edits themselves, so none can be missed. Stopping halfway sends some twice, which does no harm.
 */
@Component
@Profile("kafka")
class KafkaDelivery implements Delivery {

	private final JdbcClient jdbc;

	private final TransactionTemplate transaction;

	private final SavedEdits saved;

	private final SearchIndex index;

	private final KafkaTemplate<String, String> kafka;

	private final KafkaAdmin admin;

	private final JsonMapper json;

	KafkaDelivery(JdbcClient jdbc, TransactionTemplate transaction, SavedEdits saved, SearchIndex index,
			KafkaTemplate<String, String> kafka, KafkaAdmin admin, JsonMapper json) {
		this.jdbc = jdbc;
		this.transaction = transaction;
		this.saved = saved;
		this.index = index;
		this.kafka = kafka;
		this.admin = admin;
		this.json = json;
	}

	/** Whatever is indexed already needn't be sent, such as edits from before Kafka was turned on. */
	@Override
	public List<UUID> behind() {
		return jdbc.sql("""
				SELECT b.id FROM board b LEFT JOIN board_search s ON s.board_id = b.id
				WHERE b.head_seq > COALESCE(GREATEST(s.published_seq, s.indexed_seq), 0)
				""").query(UUID.class).list();
	}

	@Override
	public void deliver(UUID boardId) {
		index.prepare(boardId);
		try {
			while (transaction.execute(_ -> publishSome(boardId))) {
				// There may be more.
			}
		}
		catch (RuntimeException ex) {
			// Kafka may have been started after this server, and so not have the topic yet.
			admin.initialize();
			throw ex;
		}
	}

	private boolean publishSome(UUID boardId) {
		// Servers take turns with a board, to keep its edits in order. Locking its row instead would hold up deleting it.
		jdbc.sql("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))")
			.param("key", "board_search:" + boardId)
			.query((_, _) -> true)
			.single();
		long from = jdbc.sql("SELECT GREATEST(published_seq, indexed_seq) FROM board_search WHERE board_id = :board")
			.param("board", boardId)
			.query(Long.class)
			.optional()
			.orElse(0L);
		var edits = saved.after(boardId, from, BATCH);
		if (edits.isEmpty()) {
			return false;
		}
		// The key puts all edits to a board in one partition, which Kafka keeps in order.
		var sent = edits.stream()
			.map(edit -> kafka.send(KafkaConfig.TOPIC, boardId.toString(), json.writeValueAsString(edit)))
			.toArray(CompletableFuture[]::new);
		CompletableFuture.allOf(sent).join();
		jdbc.sql("UPDATE board_search SET published_seq = :seq WHERE board_id = :board")
			.param("seq", edits.getLast().seq())
			.param("board", boardId)
			.update();
		return true;
	}
}
