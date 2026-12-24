package com.collabdiagrams.sync;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.json.JsonMapper;

@Repository
class OperationLog {

	private final JdbcClient jdbc;

	private final JsonMapper json;

	OperationLog(JdbcClient jdbc, JsonMapper json) {
		this.jdbc = jdbc;
		this.json = json;
	}

	/** Saves them all with one statement. */
	void append(UUID boardId, List<Operation> ops) {
		var rows = json.createArrayNode();
		for (var op : ops) {
			rows.addObject()
				.put("seq", op.seq())
				.put("op_id", op.opId().toString())
				.put("actor", op.actor().toString())
				.set("changes", Change.toJson(op.changes()));
		}
		jdbc.sql("""
				INSERT INTO board_op (board_id, seq, client_op_id, actor_id, changes)
				SELECT :board, seq, op_id, actor, changes
				FROM jsonb_to_recordset(CAST(:rows AS jsonb)) AS op (seq bigint, op_id uuid, actor uuid, changes jsonb)
				""")
			.param("board", boardId)
			.param("rows", json.writeValueAsString(rows))
			.update();
	}

	/** Those of these operations that were committed before. */
	List<Operation> find(UUID boardId, List<UUID> opIds) {
		return jdbc.sql("SELECT * FROM board_op WHERE board_id = :board AND client_op_id IN (:opIds)")
			.param("board", boardId)
			.param("opIds", opIds)
			.query(this::operation)
			.list();
	}

	List<Operation> after(UUID boardId, long seq) {
		return between(boardId, seq, Long.MAX_VALUE);
	}

	/** The operations after {@code seq}, up to and including {@code last}. */
	List<Operation> between(UUID boardId, long seq, long last) {
		return jdbc.sql("SELECT * FROM board_op WHERE board_id = :board AND seq > :seq AND seq <= :last ORDER BY seq")
			.param("board", boardId)
			.param("seq", seq)
			.param("last", last)
			.query(this::operation)
			.list();
	}

	/** One version for every ten minutes in which anyone edited, newest first, from before {@code seq}. */
	List<Version> versions(UUID boardId, long seq, int limit) {
		return jdbc.sql("""
				SELECT max(op.seq) AS seq, max(op.created_at) AS saved_at, count(*) AS edits,
				       jsonb_agg(DISTINCT jsonb_build_object(
				           'id', u.id, 'displayName', u.display_name, 'color', u.color)) AS people
				FROM board_op op JOIN app_user u ON u.id = op.actor_id
				WHERE op.board_id = :board
				GROUP BY date_bin('10 minutes', op.created_at, CAST('epoch' AS timestamptz))
				HAVING max(op.seq) < :seq
				ORDER BY max(op.seq) DESC
				LIMIT :limit
				""")
			.param("board", boardId)
			.param("seq", seq)
			.param("limit", limit)
			.query((rs, _) -> new Version(rs.getLong("seq"), rs.getObject("saved_at", OffsetDateTime.class),
					rs.getLong("edits"), List.of(json.readValue(rs.getString("people"), Version.Editor[].class))))
			.list();
	}

	private Operation operation(ResultSet rs, int row) throws SQLException {
		return new Operation(rs.getLong("seq"), rs.getObject("client_op_id", UUID.class),
				rs.getObject("actor_id", UUID.class), Change.parse(json.readTree(rs.getString("changes"))));
	}
}
