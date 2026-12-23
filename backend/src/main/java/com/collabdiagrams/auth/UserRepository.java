package com.collabdiagrams.auth;

import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class UserRepository {

	private final JdbcClient jdbc;

	UserRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	public void insertGuest(UUID id, String displayName, String color) {
		jdbc.sql("INSERT INTO app_user (id, display_name, color) VALUES (:id, :name, :color)")
			.param("id", id)
			.param("name", displayName)
			.param("color", color)
			.update();
	}

	public Optional<User> find(UUID id) {
		return jdbc.sql("SELECT id, display_name, color, github_id IS NULL AS guest FROM app_user WHERE id = :id")
			.param("id", id)
			.query((rs, _) -> new User(rs.getObject("id", UUID.class), rs.getString("display_name"),
					rs.getString("color"), rs.getBoolean("guest")))
			.optional();
	}
}
