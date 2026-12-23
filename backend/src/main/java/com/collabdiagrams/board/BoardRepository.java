package com.collabdiagrams.board;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class BoardRepository {

	/** Expired boards are hidden at once, whenever cleanup gets round to deleting them. */
	private static final String LIVE = "(b.expires_at IS NULL OR b.expires_at > now())";

	private static final String COLUMNS = """
			b.id, b.title, b.link_access, b.created_at, b.updated_at, b.expires_at, m.role
			""";

	private final JdbcClient jdbc;

	BoardRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	void insert(UUID id, UUID ownerId, String title) {
		jdbc.sql("""
				WITH new_board AS (
				    INSERT INTO board (id, owner_id, title, expires_at)
				    SELECT :id, u.id, :title, CASE WHEN u.github_id IS NULL AND u.email IS NULL THEN now() + interval '24 hours' END
				    FROM app_user u WHERE u.id = :owner
				    RETURNING id, owner_id
				)
				INSERT INTO board_member (board_id, user_id, role) SELECT id, owner_id, 'owner' FROM new_board
				""").param("id", id).param("owner", ownerId).param("title", title).update();
	}

	/** Empty when the board does not exist or the user cannot see it. Callers can't tell which, by design. */
	public Optional<Board> find(UUID id, UUID userId) {
		return jdbc.sql("SELECT " + COLUMNS + """
				FROM board b LEFT JOIN board_member m ON m.board_id = b.id AND m.user_id = :user
				WHERE b.id = :id AND (m.role IS NOT NULL OR b.link_access <> 'none') AND
				""" + LIVE).param("id", id).param("user", userId).query(BoardRepository::board).optional();
	}

	List<Board> listForMember(UUID userId, BoardCursor after, int limit) {
		var query = jdbc.sql("SELECT " + COLUMNS + """
				FROM board_member m JOIN board b ON b.id = m.board_id
				WHERE m.user_id = :user AND
				""" + LIVE + (after == null ? "" : " AND (b.updated_at, b.id) < (:updatedAt, :id)")
				+ " ORDER BY b.updated_at DESC, b.id DESC LIMIT :limit").param("user", userId).param("limit", limit);
		if (after != null) {
			query = query.param("updatedAt", after.updatedAt()).param("id", after.id());
		}
		return query.query(BoardRepository::board).list();
	}

	void update(UUID id, String title, LinkAccess linkAccess) {
		jdbc.sql("UPDATE board SET title = :title, link_access = :access, updated_at = now() WHERE id = :id")
			.param("id", id)
			.param("title", title)
			.param("access", linkAccess.value())
			.update();
	}

	void delete(UUID id) {
		jdbc.sql("DELETE FROM board WHERE id = :id").param("id", id).update();
	}

	/** Never lowers the role of someone who is already a member. */
	void join(UUID boardId, UUID userId, Role role) {
		jdbc.sql("""
				INSERT INTO board_member (board_id, user_id, role) VALUES (:board, :user, :role)
				ON CONFLICT (board_id, user_id) DO UPDATE SET role = excluded.role
				WHERE board_member.role = 'viewer'
				""").param("board", boardId).param("user", userId).param("role", role.value()).update();
	}

	/** Adds a member or changes their role. The owner's row is never touched. Returns whether anything was saved. */
	boolean invite(UUID boardId, UUID userId, Role role) {
		return jdbc.sql("""
				INSERT INTO board_member (board_id, user_id, role) VALUES (:board, :user, :role)
				ON CONFLICT (board_id, user_id) DO UPDATE SET role = excluded.role
				WHERE board_member.role <> 'owner'
				""").param("board", boardId).param("user", userId).param("role", role.value()).update() == 1;
	}

	/** Gives an account everything a guest owned or had joined. The boards no longer expire. */
	void claim(UUID guestId, UUID userId) {
		jdbc.sql("UPDATE board SET owner_id = :user, expires_at = NULL WHERE owner_id = :guest")
			.param("guest", guestId)
			.param("user", userId)
			.update();
		if (guestId.equals(userId)) {
			return;
		}
		// Where both are members, the stronger role wins.
		jdbc.sql("""
				DELETE FROM board_member mine USING board_member theirs
				WHERE mine.user_id = :user AND theirs.user_id = :guest AND mine.board_id = theirs.board_id
				  AND (theirs.role = 'owner' OR mine.role = 'viewer')
				""").param("guest", guestId).param("user", userId).update();
		jdbc.sql("""
				DELETE FROM board_member theirs USING board_member mine
				WHERE mine.user_id = :user AND theirs.user_id = :guest AND mine.board_id = theirs.board_id
				""").param("guest", guestId).param("user", userId).update();
		jdbc.sql("UPDATE board_member SET user_id = :user WHERE user_id = :guest")
			.param("guest", guestId)
			.param("user", userId)
			.update();
	}

	List<Member> members(UUID boardId) {
		return jdbc.sql("""
				SELECT u.id, u.display_name, u.color, m.role
				FROM board_member m JOIN app_user u ON u.id = m.user_id
				WHERE m.board_id = :board ORDER BY m.joined_at, u.id
				""")
			.param("board", boardId)
			.query((rs, _) -> new Member(rs.getObject("id", UUID.class), rs.getString("display_name"),
					rs.getString("color"), Role.of(rs.getString("role"))))
			.list();
	}

	/** The owner's row is never touched. Returns whether a member was changed. */
	boolean updateMember(UUID boardId, UUID userId, Role role) {
		return jdbc.sql("""
				UPDATE board_member SET role = :role
				WHERE board_id = :board AND user_id = :user AND role <> 'owner'
				""").param("board", boardId).param("user", userId).param("role", role.value()).update() == 1;
	}

	/** The owner's row is never touched. Returns whether a member was removed. */
	boolean removeMember(UUID boardId, UUID userId) {
		return jdbc.sql("DELETE FROM board_member WHERE board_id = :board AND user_id = :user AND role <> 'owner'")
			.param("board", boardId)
			.param("user", userId)
			.update() == 1;
	}

	/**
	 * Blocks other writers to this board until the transaction ends, and returns the newest sequence number. This lock
	 * is what orders operations, including those arriving through different server instances.
	 */
	public Optional<Long> lockHead(UUID id) {
		return jdbc.sql("SELECT head_seq FROM board WHERE id = :id FOR UPDATE")
			.param("id", id)
			.query(Long.class)
			.optional();
	}

	public void advanceHead(UUID id, long seq) {
		jdbc.sql("UPDATE board SET head_seq = :seq, updated_at = now() WHERE id = :id")
			.param("id", id)
			.param("seq", seq)
			.update();
	}

	private static Board board(ResultSet rs, int row) throws SQLException {
		var access = LinkAccess.of(rs.getString("link_access"));
		var memberRole = rs.getString("role") == null ? null : Role.of(rs.getString("role"));
		// Whichever is stronger: a viewer opening an editor link can edit.
		var role = access.role().filter(r -> memberRole == null || r.atLeast(memberRole)).orElse(memberRole);
		return new Board(rs.getObject("id", UUID.class), rs.getString("title"), access, role,
				rs.getObject("created_at", OffsetDateTime.class), rs.getObject("updated_at", OffsetDateTime.class),
				rs.getObject("expires_at", OffsetDateTime.class));
	}
}
