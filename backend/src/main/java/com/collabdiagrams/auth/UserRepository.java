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
			SELECT id, display_name, color, email, password_hash, github_id IS NULL AND email IS NULL AS guest
			FROM app_user
			""";

	private final JdbcClient jdbc;

	UserRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	record Login(User user, String passwordHash) {
	}

	public void insertGuest(UUID id, String displayName, String color) {
		jdbc.sql("INSERT INTO app_user (id, display_name, color) VALUES (:id, :name, :color)")
			.param("id", id)
			.param("name", displayName)
			.param("color", color)
			.update();
	}

	/** Turns a guest into an account that logs in with a password. */
	void addLogin(UUID guestId, String displayName, String email, String passwordHash) {
		jdbc.sql("""
				UPDATE app_user SET display_name = :name, email = :email, password_hash = :hash
				WHERE id = :id AND email IS NULL
				""")
			.param("id", guestId)
			.param("name", displayName)
			.param("email", email)
			.param("hash", passwordHash)
			.update();
	}

	public Optional<User> find(UUID id) {
		return jdbc.sql(SELECT + "WHERE id = :id").param("id", id).query(UserRepository::user).optional();
	}

	public Optional<User> findByEmail(String email) {
		return findLogin(email).map(Login::user);
	}

	Optional<Login> findLogin(String email) {
		return jdbc.sql(SELECT + "WHERE email = :email")
			.param("email", email)
			.query((rs, row) -> new Login(user(rs, row), rs.getString("password_hash")))
			.optional();
	}

	private static User user(ResultSet rs, int row) throws SQLException {
		return new User(rs.getObject("id", UUID.class), rs.getString("display_name"), rs.getString("color"),
				rs.getString("email"), rs.getBoolean("guest"));
	}
}
