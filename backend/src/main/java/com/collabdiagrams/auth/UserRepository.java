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

	private static final String SELECT = """
			SELECT id, display_name, color, email, password_hash, login_version FROM app_user
			""";

	private final JdbcClient jdbc;

	UserRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/** @param version goes up when the password is reset or the account deleted, which ends every earlier login */
	record Login(User user, String passwordHash, int version) {
	}

	void insert(User user, String passwordHash) {
		jdbc.sql("""
				INSERT INTO app_user (id, display_name, color, email, password_hash)
				VALUES (:id, :name, :color, :email, :hash)
				""")
			.param("id", user.id())
			.param("name", user.displayName())
			.param("color", user.color())
			.param("email", user.email())
			.param("hash", passwordHash)
			.update();
	}

	/** Also ends every earlier login. Empty when no account has this email. */
	Optional<Login> changePassword(String email, String passwordHash) {
		return jdbc.sql("""
				UPDATE app_user SET password_hash = :hash, login_version = login_version + 1 WHERE email = :email
				RETURNING id, display_name, color, email, password_hash, login_version
				""")
			.param("hash", passwordHash)
			.param("email", email)
			.query(UserRepository::login)
			.optional();
	}

	/**
	 * Forgets who someone was. The row stays, because the history of other people's boards refers to it, and it can
	 * never be logged in to again.
	 */
	void erase(UUID id) {
		jdbc.sql("""
				UPDATE app_user SET display_name = 'Deleted user', email = NULL, password_hash = NULL, github_id = NULL,
				       login_version = login_version + 1
				WHERE id = :id
				""").param("id", id).update();
	}

	/** Empty when the account was deleted. */
	public Optional<User> find(UUID id) {
		return jdbc.sql(SELECT + "WHERE id = :id AND email IS NOT NULL").param("id", id).query(UserRepository::user).optional();
	}

	public Optional<User> findByEmail(String email) {
		return findLogin(email).map(Login::user);
	}

	Optional<Login> findLogin(String email) {
		return jdbc.sql(SELECT + "WHERE email = :email")
			.param("email", email)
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
		return new Login(user(rs, row), rs.getString("password_hash"), rs.getInt("login_version"));
	}

	private static User user(ResultSet rs, int row) throws SQLException {
		return new User(rs.getObject("id", UUID.class), rs.getString("display_name"), rs.getString("color"),
				rs.getString("email"));
	}
}
