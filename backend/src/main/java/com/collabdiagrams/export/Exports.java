package com.collabdiagrams.export;

import java.time.Duration;
import java.util.Optional;
import java.util.UUID;

import com.collabdiagrams.auth.AccountDeleted;
import com.collabdiagrams.web.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** The queue of exports, and the files they made. Any number of servers can take jobs from it at once. */
@Repository
class Exports {

	/** Stops a job that crashes the server from doing so forever. */
	static final int MAX_ATTEMPTS = 3;

	static final int MAX_UNFINISHED = 3;

	static final int MAX_PER_HOUR = 30;

	private static final String GAVE_UP = "Something went wrong. Try again";

	private final JdbcClient jdbc;

	private final Duration lease;

	Exports(JdbcClient jdbc, @Value("${app.export-lease}") Duration lease) {
		this.jdbc = jdbc;
		this.lease = lease;
	}

	/** @param attempt which try this is. Once another has started, this one can't save anything. */
	record Job(UUID id, UUID boardId, long seq, Format format, int attempt) {
	}

	record Export(UUID id, String status, String error) {

		boolean unfinished() {
			return status.equals("queued") || status.equals("running");
		}
	}

	record File(Format format, byte[] bytes) {
	}

	/** Queues an export of the board as it is now. */
	@Transactional
	Export add(UUID boardId, UUID userId, Format format) {
		// One person's requests take turns, or they could all pass the count at once.
		jdbc.sql("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))")
			.param("key", "board_export:" + userId)
			.query((_, _) -> true)
			.single();
		var allowed = jdbc.sql("""
				SELECT count(*) < :perHour AND count(*) FILTER (WHERE status IN ('queued', 'running')) < :unfinished
				FROM board_export WHERE requested_by = :user AND created_at > now() - interval '1 hour'
				""")
			.param("perHour", MAX_PER_HOUR)
			.param("unfinished", MAX_UNFINISHED)
			.param("user", userId)
			.query(Boolean.class)
			.single();
		if (!allowed) {
			throw ApiException.tooManyRequests("You have made a lot of exports. Try again later");
		}
		var id = UUID.randomUUID();
		jdbc.sql("""
				INSERT INTO board_export (id, board_id, requested_by, seq, format)
				SELECT :id, id, :user, head_seq, :format FROM board WHERE id = :board
				""")
			.param("id", id)
			.param("user", userId)
			.param("format", format.value())
			.param("board", boardId)
			.update();
		return new Export(id, "queued", null);
	}

	/** Only for whoever asked for it, and for an hour. */
	Optional<Export> find(UUID id, UUID boardId, UUID userId) {
		return jdbc.sql("""
				SELECT status, error FROM board_export
				WHERE id = :id AND board_id = :board AND requested_by = :user AND created_at > now() - interval '1 hour'
				""")
			.param("id", id)
			.param("board", boardId)
			.param("user", userId)
			.query((rs, _) -> new Export(id, rs.getString("status"), rs.getString("error")))
			.optional();
	}

	/** Empty until it is done. */
	Optional<File> file(UUID id, UUID boardId, UUID userId) {
		return jdbc.sql("""
				SELECT format, file FROM board_export
				WHERE id = :id AND board_id = :board AND requested_by = :user AND created_at > now() - interval '1 hour'
				  AND status = 'done'
				""")
			.param("id", id)
			.param("board", boardId)
			.param("user", userId)
			.query((rs, _) -> new File(Format.of(rs.getString("format")), rs.getBytes("file")))
			.optional();
	}

	/** Takes the oldest job that is waiting, or whose server seems to have died. */
	Optional<Job> claim() {
		jdbc.sql("""
				UPDATE board_export SET status = 'failed', error = :error
				WHERE status = 'running' AND attempts >= :max AND started_at < now() - make_interval(secs => :lease)
				""")
			.param("error", GAVE_UP)
			.param("max", MAX_ATTEMPTS)
			.param("lease", lease.toSeconds())
			.update();
		// Skipping locked rows lets two servers take different jobs without waiting for each other.
		return jdbc.sql("""
				UPDATE board_export SET status = 'running', attempts = attempts + 1, started_at = now()
				WHERE id = (
				    SELECT id FROM board_export
				    WHERE status = 'queued'
				       OR (status = 'running' AND attempts < :max
				           AND started_at < now() - make_interval(secs => :lease))
				    ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED
				)
				RETURNING id, board_id, seq, format, attempts
				""")
			.param("max", MAX_ATTEMPTS)
			.param("lease", lease.toSeconds())
			.query((rs, _) -> new Job(rs.getObject("id", UUID.class), rs.getObject("board_id", UUID.class),
					rs.getLong("seq"), Format.of(rs.getString("format")), rs.getInt("attempts")))
			.optional();
	}

	void finish(Job job, byte[] file) {
		jdbc.sql("""
				UPDATE board_export SET status = 'done', file = :file
				WHERE id = :id AND status = 'running' AND attempts = :attempt
				""").param("file", file).param("id", job.id()).param("attempt", job.attempt()).update();
	}

	void fail(Job job, String error) {
		jdbc.sql("""
				UPDATE board_export SET status = 'failed', error = :error
				WHERE id = :id AND status = 'running' AND attempts = :attempt
				""").param("error", error).param("id", job.id()).param("attempt", job.attempt()).update();
	}

	/** Puts a job back for another try, unless it has had them all. */
	void retry(Job job) {
		if (job.attempt() >= MAX_ATTEMPTS) {
			fail(job, GAVE_UP);
			return;
		}
		jdbc.sql("""
				UPDATE board_export SET status = 'queued'
				WHERE id = :id AND status = 'running' AND attempts = :attempt
				""").param("id", job.id()).param("attempt", job.attempt()).update();
	}

	/** At the same time as Spring Session's own cleanup, so that a scale-to-zero database wakes once for both. */
	@Scheduled(cron = "0 0 * * * *")
	void deleteOld() {
		jdbc.sql("DELETE FROM board_export WHERE created_at < now() - interval '1 hour'").update();
	}

	/** Accounts are erased but keep their row, so nothing cascades. */
	@EventListener
	void onAccountDeleted(AccountDeleted event) {
		jdbc.sql("DELETE FROM board_export WHERE requested_by = :user").param("user", event.userId()).update();
	}
}
