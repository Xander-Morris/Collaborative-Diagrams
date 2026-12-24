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

	/** Returns false, and saves nothing, when this email or network address has caused too many codes. */
	@Transactional
	boolean add(PasswordReset reset, String networkAddress) {
		if (!limits.allow("password_reset", reset.email(), networkAddress)) {
			return false;
		}
		jdbc.sql("""
				INSERT INTO password_reset (id, email, code_hash, network_address)
				VALUES (:id, :email, :codeHash, :address)
				""")
			.param("id", reset.id())
			.param("email", reset.email())
			.param("codeHash", reset.codeHash())
			.param("address", networkAddress)
			.update();
		return true;
	}

	/** Uses up one guess. Empty when the code is over 15 minutes old or there are no guesses left. */
	Optional<PasswordReset> attempt(UUID id) {
		return jdbc.sql("""
				UPDATE password_reset SET attempts = attempts + 1
				WHERE id = :id AND attempts < :max AND created_at > now() - interval '15 minutes'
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
