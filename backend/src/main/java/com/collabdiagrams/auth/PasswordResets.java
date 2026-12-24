package com.collabdiagrams.auth;

import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** Password resets waiting for their code. Rows are deleted after an hour. */
@Repository
class PasswordResets {

	private final JdbcClient jdbc;

	private final CodeLimits limits;

	PasswordResets(JdbcClient jdbc, CodeLimits limits) {
		this.jdbc = jdbc;
		this.limits = limits;
	}

	record PasswordReset(UUID id, String email, String codeHash) {
	}

	/**
	 * Takes a place in the limits. The reset can't be finished until {@link #ready}. Returns false, and saves nothing,
	 * when this email or network address has caused too many codes.
	 */
	@Transactional
	boolean reserve(UUID id, String email, String networkAddress) {
		if (!limits.allow("password_reset", email, networkAddress)) {
			return false;
		}
		jdbc.sql("INSERT INTO password_reset (id, email, network_address) VALUES (:id, :email, :address)")
			.param("id", id)
			.param("email", email)
			.param("address", networkAddress)
			.update();
		return true;
	}

	/** From now on the code works. */
	void ready(UUID id, String codeHash) {
		jdbc.sql("UPDATE password_reset SET code_hash = :codeHash WHERE id = :id")
			.param("id", id)
			.param("codeHash", codeHash)
			.update();
	}

	/** Uses up one guess. Empty when the code is over 15 minutes old or there are no guesses left. */
	Optional<PasswordReset> attempt(UUID id) {
		return jdbc.sql("""
				UPDATE password_reset SET attempts = attempts + 1
				WHERE id = :id AND attempts < :max AND created_at > now() - interval '15 minutes'
				  AND code_hash IS NOT NULL
				RETURNING email, code_hash
				""")
			.param("id", id)
			.param("max", CodeLimits.MAX_ATTEMPTS)
			.query((rs, _) -> new PasswordReset(id, rs.getString("email"), rs.getString("code_hash")))
			.optional();
	}

	/** Ends every code sent to this email. */
	void deleteAll(String email) {
		jdbc.sql("DELETE FROM password_reset WHERE email = :email").param("email", email).update();
	}
}
