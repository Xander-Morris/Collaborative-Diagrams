package com.collabdiagrams.auth;

import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** Sign ups whose email hasn't been proven yet. Rows are deleted after an hour. */
@Repository
class PendingSignUps {

	private final JdbcClient jdbc;

	private final CodeLimits limits;

	PendingSignUps(JdbcClient jdbc, CodeLimits limits) {
		this.jdbc = jdbc;
		this.limits = limits;
	}

	record PendingSignUp(UUID id, String email, String displayName, String passwordHash, String codeHash) {
	}

	/**
	 * Takes a place in the limits. The sign up can't be finished until {@link #ready}. Returns false, and saves
	 * nothing, when this email or network address has caused too many codes.
	 */
	@Transactional
	boolean reserve(UUID id, String email, String displayName, String networkAddress) {
		if (!limits.allow("pending_sign_up", email, networkAddress)) {
			return false;
		}
		jdbc.sql("""
				INSERT INTO pending_sign_up (id, email, display_name, network_address)
				VALUES (:id, :email, :name, :address)
				""")
			.param("id", id)
			.param("email", email)
			.param("name", displayName)
			.param("address", networkAddress)
			.update();
		return true;
	}

	/** From now on the code works. */
	void ready(UUID id, String passwordHash, String codeHash) {
		jdbc.sql("UPDATE pending_sign_up SET password_hash = :passwordHash, code_hash = :codeHash WHERE id = :id")
			.param("id", id)
			.param("passwordHash", passwordHash)
			.param("codeHash", codeHash)
			.update();
	}

	/** Uses up one guess. Empty when the code is over 15 minutes old or there are no guesses left. */
	Optional<PendingSignUp> attempt(UUID id) {
		return jdbc.sql("""
				UPDATE pending_sign_up SET attempts = attempts + 1
				WHERE id = :id AND attempts < :max AND created_at > now() - interval '15 minutes'
				  AND code_hash IS NOT NULL
				RETURNING email, display_name, password_hash, code_hash
				""")
			.param("id", id)
			.param("max", CodeLimits.MAX_ATTEMPTS)
			.query((rs, _) -> new PendingSignUp(id, rs.getString("email"), rs.getString("display_name"),
					rs.getString("password_hash"), rs.getString("code_hash")))
			.optional();
	}

	void delete(UUID id) {
		jdbc.sql("DELETE FROM pending_sign_up WHERE id = :id").param("id", id).update();
	}
}
