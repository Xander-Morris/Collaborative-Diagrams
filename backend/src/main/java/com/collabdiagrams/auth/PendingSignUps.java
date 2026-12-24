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

	/** Returns false, and saves nothing, when this email or network address has caused too many codes. */
	@Transactional
	boolean add(PendingSignUp signUp, String networkAddress) {
		if (!limits.allow("pending_sign_up", signUp.email(), networkAddress)) {
			return false;
		}
		jdbc.sql("""
				INSERT INTO pending_sign_up (id, email, display_name, password_hash, code_hash, network_address)
				VALUES (:id, :email, :name, :passwordHash, :codeHash, :address)
				""")
			.param("id", signUp.id())
			.param("email", signUp.email())
			.param("name", signUp.displayName())
			.param("passwordHash", signUp.passwordHash())
			.param("codeHash", signUp.codeHash())
			.param("address", networkAddress)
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
			.param("max", CodeLimits.MAX_ATTEMPTS)
			.query((rs, _) -> new PendingSignUp(id, rs.getString("email"), rs.getString("display_name"),
					rs.getString("password_hash"), rs.getString("code_hash")))
			.optional();
	}

	void delete(UUID id) {
		jdbc.sql("DELETE FROM pending_sign_up WHERE id = :id").param("id", id).update();
	}
}
