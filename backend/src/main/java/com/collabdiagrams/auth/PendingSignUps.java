package com.collabdiagrams.auth;

import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** Sign ups whose email hasn't been proven yet. Rows are deleted after an hour. */
@Repository
class PendingSignUps {

	/** Limits both how much mail a stranger can cause and how many codes they can guess. */
	private static final int MAX_PER_EMAIL_PER_HOUR = 5;

	private static final int MAX_ATTEMPTS = 5;

	private final JdbcClient jdbc;

	PendingSignUps(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	record PendingSignUp(UUID id, String email, String displayName, String passwordHash, String codeHash) {
	}

	/** Returns false, and saves nothing, when this email has been sent too many codes. */
	@Transactional
	boolean add(PendingSignUp signUp) {
		jdbc.sql("DELETE FROM pending_sign_up WHERE created_at < now() - interval '1 hour'").update();
		// Requests for the same email take turns, so that they can't all pass the count at once.
		jdbc.sql("SELECT pg_advisory_xact_lock(hashtextextended(:email, 0))")
			.param("email", signUp.email())
			.query((_, _) -> true)
			.single();
		var recent = jdbc.sql("SELECT count(*) FROM pending_sign_up WHERE email = :email")
			.param("email", signUp.email())
			.query(Integer.class)
			.single();
		if (recent >= MAX_PER_EMAIL_PER_HOUR) {
			return false;
		}
		jdbc.sql("""
				INSERT INTO pending_sign_up (id, email, display_name, password_hash, code_hash)
				VALUES (:id, :email, :name, :passwordHash, :codeHash)
				""")
			.param("id", signUp.id())
			.param("email", signUp.email())
			.param("name", signUp.displayName())
			.param("passwordHash", signUp.passwordHash())
			.param("codeHash", signUp.codeHash())
			.update();
		return true;
	}

	/** Uses up one guess. Empty when the code is over 15 minutes old or there are no guesses left. */
	Optional<PendingSignUp> attempt(UUID id) {
		return jdbc.sql("""
				UPDATE pending_sign_up SET attempts = attempts + 1
				WHERE id = :id AND attempts < :max AND created_at > now() - interval '15 minutes'
				RETURNING email, display_name, password_hash, code_hash
				""")
			.param("id", id)
			.param("max", MAX_ATTEMPTS)
			.query((rs, _) -> new PendingSignUp(id, rs.getString("email"), rs.getString("display_name"),
					rs.getString("password_hash"), rs.getString("code_hash")))
			.optional();
	}

	void delete(UUID id) {
		jdbc.sql("DELETE FROM pending_sign_up WHERE id = :id").param("id", id).update();
	}
}
