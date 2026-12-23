package com.collabdiagrams.sync;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.Optional;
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

	void append(UUID boardId, Operation op) {
		jdbc.sql("""
				INSERT INTO board_op (board_id, seq, client_op_id, actor_id, changes)
				VALUES (:board, :seq, :opId, :actor, CAST(:changes AS jsonb))
				""")
			.param("board", boardId)
			.param("seq", op.seq())
			.param("opId", op.opId())
			.param("actor", op.actor())
			.param("changes", json.writeValueAsString(Change.toJson(op.changes())))
			.update();
	}

	Optional<Operation> find(UUID boardId, UUID opId) {
		return jdbc.sql("SELECT * FROM board_op WHERE board_id = :board AND client_op_id = :opId")
			.param("board", boardId)
			.param("opId", opId)
			.query(this::operation)
			.optional();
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
