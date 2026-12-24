package com.collabdiagrams.sync;

import java.sql.ResultSet;
import java.sql.SQLException;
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
		return jdbc.sql("SELECT * FROM board_op WHERE board_id = :board AND seq > :seq ORDER BY seq")
			.param("board", boardId)
			.param("seq", seq)
			.query(this::operation)
			.list();
	}

	private Operation operation(ResultSet rs, int row) throws SQLException {
		return new Operation(rs.getLong("seq"), rs.getObject("client_op_id", UUID.class),
				rs.getObject("actor_id", UUID.class), Change.parse(json.readTree(rs.getString("changes"))));
	}
}
