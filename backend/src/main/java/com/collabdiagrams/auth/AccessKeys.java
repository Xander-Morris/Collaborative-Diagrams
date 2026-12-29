package com.collabdiagrams.auth;

import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.Optional;
import java.util.UUID;

import org.apache.commons.codec.digest.DigestUtils;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Keys that let someone's AI act as them. Everyone has at most one, which ends along with their earlier logins. */
@Repository
class AccessKeys {

	private static final String CURRENT = """
			FROM access_key k JOIN app_user u ON u.id = k.user_id AND u.login_version = k.login_version
			""";

	/** @param usedAt when an AI last got in with it, to the nearest minute, or null when none has */
	record Status(OffsetDateTime createdAt, OffsetDateTime usedAt) {
	}

	private final SecureRandom random = new SecureRandom();

	private final JdbcClient jdbc;

	AccessKeys(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/** Makes a key, in place of any they had. This is the only time it can be seen. */
	String create(UserPrincipal person) {
		var bytes = new byte[32];
		random.nextBytes(bytes);
		// The start is for people and secret scanners to recognize.
		var key = "diagrams_" + Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
		jdbc.sql("""
				INSERT INTO access_key (user_id, key_hash, login_version) VALUES (:user, :hash, :version)
				ON CONFLICT (user_id) DO UPDATE
				SET key_hash = excluded.key_hash, login_version = excluded.login_version, created_at = now(), used_at = NULL
				""")
			.param("user", person.id())
			.param("hash", hash(key))
			.param("version", person.loginVersion())
			.update();
		return key;
	}

	/** What is known about this person's key, or empty when they have none that works. */
	Optional<Status> status(UUID userId) {
		return jdbc.sql("SELECT k.created_at, k.used_at " + CURRENT + "WHERE k.user_id = :user")
			.param("user", userId)
			.query(Status.class)
			.optional();
	}

	void remove(UUID userId) {
		jdbc.sql("DELETE FROM access_key WHERE user_id = :user").param("user", userId).update();
	}

	/** Whose key this is, or empty when it doesn't work. Remembers that it was used. */
	Optional<UserPrincipal> verify(String key) {
		var hash = hash(key);
		var person = jdbc.sql("SELECT k.user_id, k.login_version " + CURRENT + "WHERE k.key_hash = :hash")
			.param("hash", hash)
			.query((rs, _) -> new UserPrincipal(rs.getObject("user_id", UUID.class), rs.getInt("login_version")))
			.optional();
		// An AI makes many requests in a row, and most of them needn't write.
		person.ifPresent(_ -> jdbc.sql("""
				UPDATE access_key SET used_at = now()
				WHERE key_hash = :hash AND (used_at IS NULL OR used_at < now() - interval '1 minute')
				""").param("hash", hash).update());
		return person;
	}

	/** Keys are long and random, so unlike passwords they don't need a slow hash. */
	private static byte[] hash(String key) {
		return DigestUtils.sha256(key);
	}
}
