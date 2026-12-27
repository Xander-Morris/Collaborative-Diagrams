package com.collabdiagrams.search;

import java.util.List;
import java.util.UUID;

import com.collabdiagrams.sync.SavedEdits;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** Hands edits straight to the index, so that a small site needs nothing besides the database. */
@Component
@Profile("!kafka")
class DirectDelivery implements Delivery {

	private final JdbcClient jdbc;

	private final SavedEdits saved;

	private final SearchIndex index;

	DirectDelivery(JdbcClient jdbc, SavedEdits saved, SearchIndex index) {
		this.jdbc = jdbc;
		this.saved = saved;
		this.index = index;
	}

	@Override
	public List<UUID> behind() {
		return jdbc.sql("""
				SELECT b.id FROM board b LEFT JOIN board_search s ON s.board_id = b.id
				WHERE b.head_seq > COALESCE(s.indexed_seq, 0)
				""").query(UUID.class).list();
	}

	@Override
	public void deliver(UUID boardId) {
		List<SavedEdits.Edit> edits;
		while (!(edits = saved.after(boardId, index.reached(boardId), BATCH)).isEmpty()) {
			index.add(boardId, edits);
		}
	}
}
