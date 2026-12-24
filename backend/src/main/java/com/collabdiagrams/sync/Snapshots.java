package com.collabdiagrams.sync;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** The latest saved copy of each board, so that opening one doesn't replay its whole history. */
@Repository
class Snapshots {

	private final JdbcClient jdbc;

	private final JsonMapper json;

	private final long interval;

	Snapshots(JdbcClient jdbc, JsonMapper json, @Value("${app.snapshot-interval}") long interval) {
		this.jdbc = jdbc;
		this.json = json;
		this.interval = interval;
	}

	record Snapshot(long seq, List<ObjectNode> elements) {
	}

	/** How many operations to let pass between snapshots, and so roughly the most that opening a board replays. */
	long interval() {
		return interval;
	}

	Optional<Snapshot> find(UUID boardId) {
		return jdbc.sql("SELECT seq, elements FROM board_snapshot WHERE board_id = :board")
			.param("board", boardId)
			.query((rs, _) -> new Snapshot(rs.getLong("seq"),
					json.readTree(rs.getString("elements")).valueStream().map(ObjectNode.class::cast).toList()))
			.optional();
	}

	/** Does nothing if there is already a newer one, since servers and saves can overlap. */
	void save(UUID boardId, long seq, Collection<ObjectNode> elements) {
		jdbc.sql("""
				INSERT INTO board_snapshot (board_id, seq, elements)
				VALUES (:board, :seq, CAST(:elements AS jsonb))
				ON CONFLICT (board_id) DO UPDATE
				SET seq = excluded.seq, elements = excluded.elements, created_at = excluded.created_at
				WHERE excluded.seq > board_snapshot.seq
				""")
			.param("board", boardId)
			.param("seq", seq)
			.param("elements", json.writeValueAsString(elements))
			.update();
	}
}
