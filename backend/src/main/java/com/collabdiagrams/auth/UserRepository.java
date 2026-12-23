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
			SELECT id, display_name, color, email, password_hash FROM app_user
			""";

	private final JdbcClient jdbc;

	UserRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	record Login(User user, String passwordHash) {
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
				rs.getString("email"));
	}
}
