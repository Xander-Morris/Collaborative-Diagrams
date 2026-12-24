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

/**
 * Saved copies of each board, so that opening one doesn't replay its whole history. Besides the latest, one from every
 * {@link #spacing} operations is kept for opening old versions.
 */
@Repository
class Snapshots {

	/** Keeping them all would take ten times the space, to save a few milliseconds when opening an old version. */
	private static final int INTERVALS_PER_KEPT = 10;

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

	/** Roughly the most operations between the snapshots that are kept. */
	long spacing() {
		return interval * INTERVALS_PER_KEPT;
	}

	/** The latest. */
	Optional<Snapshot> find(UUID boardId) {
		return find(boardId, Long.MAX_VALUE);
	}

	/** The latest from no later than this operation. */
	Optional<Snapshot> find(UUID boardId, long seq) {
		return jdbc.sql("""
				SELECT seq, elements FROM board_snapshot WHERE board_id = :board AND seq <= :seq
				ORDER BY seq DESC LIMIT 1
				""")
			.param("board", boardId)
			.param("seq", seq)
			.query((rs, _) -> new Snapshot(rs.getLong("seq"),
					json.readTree(rs.getString("elements")).valueStream().map(ObjectNode.class::cast).toList()))
			.optional();
	}

	/** Servers and saves can overlap, so this may not be the newest, or may be saved already. */
	void save(UUID boardId, long seq, Collection<ObjectNode> elements) {
		jdbc.sql("""
				INSERT INTO board_snapshot (board_id, seq, elements)
				VALUES (:board, :seq, CAST(:elements AS jsonb))
				ON CONFLICT DO NOTHING
				""")
			.param("board", boardId)
			.param("seq", seq)
			.param("elements", json.writeValueAsString(elements))
			.update();
		// Leaves the latest, and the first in each stretch of this many operations.
		jdbc.sql("""
				DELETE FROM board_snapshot s
				WHERE board_id = :board
				  AND EXISTS (SELECT 1 FROM board_snapshot WHERE board_id = s.board_id AND seq > s.seq)
				  AND EXISTS (SELECT 1 FROM board_snapshot
				              WHERE board_id = s.board_id AND seq < s.seq AND seq / :spacing = s.seq / :spacing)
				""")
			.param("board", boardId)
			.param("spacing", spacing())
			.update();
	}
}
