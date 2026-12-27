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
				SET key_hash = excluded.key_hash, login_version = excluded.login_version, created_at = now()
				""")
			.param("user", person.id())
			.param("hash", hash(key))
			.param("version", person.loginVersion())
			.update();
		return key;
	}

	/** When this person's key was made, or empty when they have none that works. */
	Optional<OffsetDateTime> createdAt(UUID userId) {
		return jdbc.sql("SELECT k.created_at " + CURRENT + "WHERE k.user_id = :user")
			.param("user", userId)
			.query(OffsetDateTime.class)
			.optional();
	}

	void remove(UUID userId) {
		jdbc.sql("DELETE FROM access_key WHERE user_id = :user").param("user", userId).update();
	}

	/** Whose key this is, or empty when it doesn't work. */
	Optional<UserPrincipal> verify(String key) {
		return jdbc.sql("SELECT k.user_id, k.login_version " + CURRENT + "WHERE k.key_hash = :hash")
			.param("hash", hash(key))
			.query((rs, _) -> new UserPrincipal(rs.getObject("user_id", UUID.class), rs.getInt("login_version")))
			.optional();
	}

	/** Keys are long and random, so unlike passwords they don't need a slow hash. */
	private static byte[] hash(String key) {
		return DigestUtils.sha256(key);
	}
}
