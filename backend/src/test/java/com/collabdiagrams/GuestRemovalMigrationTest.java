package com.collabdiagrams;

import java.util.List;
import java.util.UUID;

import javax.sql.DataSource;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;

import static org.assertj.core.api.Assertions.assertThat;

/** Upgrades a database from when people could use the app as guests. Runs in a schema of its own. */
class GuestRemovalMigrationTest extends IntegrationTest {

	private static final String SCHEMA = "guest_removal_test";

	@Autowired
	private DataSource database;

	@Autowired
	private JdbcClient jdbc;

	private Flyway upTo(String version) {
		return Flyway.configure()
			.dataSource(database)
			.schemas(SCHEMA)
			.target(version)
			.cleanDisabled(false)
			.load();
	}

	@AfterEach
	void dropSchema() {
		upTo("latest").clean();
	}

	@Test
	void guestsAreSignedOutButNothingPeopleCanStillSeeIsLost() {
		upTo("latest").clean();
		upTo("3").migrate();
		var guest = user(null);
		var ada = user("ada@example.com");
		session(guest);
		session(ada);
		board("expired", guest, "now() - interval '1 hour'");
		board("shared by a guest", guest, "now() + interval '1 hour'");
		board("kept", ada, "NULL");

		upTo("4").migrate();

		assertThat(strings("SELECT principal_name FROM %s.spring_session")).containsExactly(ada.toString());
		assertThat(strings("SELECT title FROM %s.board")).containsExactlyInAnyOrder("shared by a guest", "kept");
	}

	private UUID user(String email) {
		var id = UUID.randomUUID();
		jdbc.sql("INSERT INTO %s.app_user (id, display_name, color, email) VALUES (:id, 'X', '#000', :email)"
			.formatted(SCHEMA)).param("id", id).param("email", email).update();
		return id;
	}

	private void session(UUID user) {
		jdbc.sql("INSERT INTO %s.spring_session VALUES (:id, :id, 0, 0, 0, 0, :user)".formatted(SCHEMA))
			.param("id", UUID.randomUUID().toString())
			.param("user", user.toString())
			.update();
	}

	private void board(String title, UUID owner, String expiresAt) {
		jdbc.sql("INSERT INTO %s.board (id, owner_id, title, expires_at) VALUES (:id, :owner, :title, %s)"
			.formatted(SCHEMA, expiresAt))
			.param("id", UUID.randomUUID())
			.param("owner", owner)
			.param("title", title)
			.update();
	}

	private List<String> strings(String sql) {
		return jdbc.sql(sql.formatted(SCHEMA)).query(String.class).list();
	}
}
