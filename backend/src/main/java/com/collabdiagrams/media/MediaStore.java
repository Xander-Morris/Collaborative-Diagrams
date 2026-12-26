package com.collabdiagrams.media;

import java.util.Optional;
import java.util.UUID;

import com.collabdiagrams.web.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.unit.DataSize;

/** Keeps pictures and videos in the database. Nothing outside this class knows that they are there. */
@Repository
public class MediaStore {

	private final JdbcClient jdbc;

	private final long perPerson;

	private final long total;

	MediaStore(JdbcClient jdbc, @Value("${app.media.per-person}") DataSize perPerson,
			@Value("${app.media.total}") DataSize total) {
		this.jdbc = jdbc;
		this.perPerson = perPerson.toBytes();
		this.total = total.toBytes();
	}

	record Info(String type, int size) {
	}

	@Transactional
	UUID add(UUID boardId, UUID userId, MediaType type, byte[] file) {
		// Uploads take turns here, or several at once could all pass the limits.
		jdbc.sql("SELECT pg_advisory_xact_lock(hashtextextended('media', 0))").query((_, _) -> true).single();
		var used = jdbc.sql("""
				SELECT COALESCE(sum(size), 0) AS total,
				       COALESCE(sum(size) FILTER (WHERE uploaded_by = :user), 0) AS person
				FROM media
				""").param("user", userId).query((rs, _) -> new long[] { rs.getLong("total"), rs.getLong("person") }).single();
		if (used[1] + file.length > perPerson) {
			throw ApiException.conflict("You have used all your space for files. Deleting a board frees what is on it");
		}
		if (used[0] + file.length > total) {
			throw ApiException.conflict("There is no space left for files");
		}
		var id = UUID.randomUUID();
		jdbc.sql("INSERT INTO media (id, uploaded_by, type, size, bytes) VALUES (:id, :user, :type, :size, :bytes)")
			.param("id", id)
			.param("user", userId)
			.param("type", type.value())
			.param("size", file.length)
			.param("bytes", file)
			.update();
		jdbc.sql("INSERT INTO board_media (board_id, media_id) VALUES (:board, :id)")
			.param("board", boardId)
			.param("id", id)
			.update();
		return id;
	}

	/** Lets a board show a file from another board that this person can see. False when there is none. */
	boolean share(UUID id, UUID boardId, UUID userId) {
		var found = jdbc.sql("""
				SELECT EXISTS (
				    SELECT 1 FROM board_media
				    JOIN board ON board.id = board_media.board_id
				    LEFT JOIN board_member member ON member.board_id = board.id AND member.user_id = :user
				    WHERE media_id = :id AND (member.user_id IS NOT NULL OR board.link_access <> 'none')
				)
				""").param("id", id).param("user", userId).query(Boolean.class).single();
		if (found) {
			jdbc.sql("INSERT INTO board_media (board_id, media_id) VALUES (:board, :id) ON CONFLICT DO NOTHING")
				.param("board", boardId)
				.param("id", id)
				.update();
		}
		return found;
	}

	/** Empty when the board doesn't have this file. */
	Optional<Info> find(UUID id, UUID boardId) {
		return jdbc.sql("""
				SELECT type, size FROM media JOIN board_media ON media_id = id
				WHERE id = :id AND board_id = :board
				""")
			.param("id", id)
			.param("board", boardId)
			.query((rs, _) -> new Info(rs.getString("type"), rs.getInt("size")))
			.optional();
	}

	byte[] read(UUID id, long start, long length) {
		return jdbc.sql("SELECT substring(bytes FROM :start FOR :length) FROM media WHERE id = :id")
			.param("start", (int) start + 1)
			.param("length", (int) length)
			.param("id", id)
			.query((rs, _) -> rs.getBytes(1))
			.single();
	}

	/** A whole file, with its type. */
	public record File(String type, byte[] bytes) {
	}

	public Optional<File> file(UUID id, UUID boardId) {
		return find(id, boardId).map(info -> new File(info.type(), read(id, 0, info.size())));
	}

	/**
	 * Deletes files whose boards are all gone. Taking a picture off a board doesn't delete it, since undo and earlier
	 * versions can bring it back.
	 */
	@Scheduled(cron = "0 0 * * * *")
	void deleteUnused() {
		jdbc.sql("DELETE FROM media WHERE NOT EXISTS (SELECT 1 FROM board_media WHERE media_id = id)").update();
	}
}
