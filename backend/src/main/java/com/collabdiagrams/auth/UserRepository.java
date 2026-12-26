package com.collabdiagrams.auth;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Emails are always passed in and stored in the form {@link AuthService#normalize} gives. */
@Repository
public class UserRepository {

	private static final String SELECT = "SELECT id, display_name, color, email FROM app_user ";

	private final JdbcClient jdbc;

	UserRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/** @param version goes up when the account is linked or deleted, which ends every earlier login */
	record Login(UUID id, int version) {
	}

	/** Empty when the email, or this provider's id, already has an account. */
	Optional<Login> insert(User user, Provider provider, String providerId) {
		return jdbc.sql("""
				INSERT INTO app_user (id, display_name, color, email, %s)
				VALUES (:id, :name, :color, :email, :providerId)
				ON CONFLICT DO NOTHING
				RETURNING id, login_version
				""".formatted(provider.column))
			.param("id", user.id())
			.param("name", user.displayName())
			.param("color", user.color())
			.param("email", user.email())
			.param("providerId", providerId)
			.query(UserRepository::login)
			.optional();
	}

	/**
	 * Lets the account with this email log in with this provider, and ends every earlier login. Empty when it already
	 * uses a different id there.
	 */
	Optional<Login> link(String email, Provider provider, String providerId) {
		return jdbc.sql("""
				UPDATE app_user SET %1$s = :providerId, login_version = login_version + 1
				WHERE email = :email AND (%1$s IS NULL OR %1$s = :providerId)
				RETURNING id, login_version
				""".formatted(provider.column))
			.param("email", email)
			.param("providerId", providerId)
			.query(UserRepository::login)
			.optional();
	}

	/**
	 * Forgets who someone was. The row stays, because the history of other people's boards refers to it, and it can
	 * never be logged in to again.
	 */
	void erase(UUID id) {
		jdbc.sql("""
				UPDATE app_user SET display_name = 'Deleted user', email = NULL, google_id = NULL, github_id = NULL,
				       login_version = login_version + 1
				WHERE id = :id
				""").param("id", id).update();
	}

	/** Empty when the account was deleted. */
	public Optional<User> find(UUID id) {
		return jdbc.sql(SELECT + "WHERE id = :id AND email IS NOT NULL").param("id", id).query(UserRepository::user).optional();
	}

	public Optional<User> findByEmail(String email) {
		return jdbc.sql(SELECT + "WHERE email = :email").param("email", email).query(UserRepository::user).optional();
	}

	Optional<Login> findLogin(Provider provider, String providerId) {
		return jdbc.sql("SELECT id, login_version FROM app_user WHERE %s = :providerId".formatted(provider.column))
			.param("providerId", providerId)
			.query(UserRepository::login)
			.optional();
	}

	/** Matches nobody's login when the account is gone. */
	public int loginVersion(UUID id) {
		return jdbc.sql("SELECT login_version FROM app_user WHERE id = :id")
			.param("id", id)
			.query(Integer.class)
			.optional()
			.orElse(-1);
	}

	private static Login login(ResultSet rs, int row) throws SQLException {
		return new Login(rs.getObject("id", UUID.class), rs.getInt("login_version"));
	}

	private static User user(ResultSet rs, int row) throws SQLException {
		return new User(rs.getObject("id", UUID.class), rs.getString("display_name"), rs.getString("color"),
				rs.getString("email"));
	}
}
