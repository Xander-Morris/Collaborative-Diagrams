package com.collabdiagrams;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * Runs the whole server against a real Postgres: the one at {@code TEST_DATABASE_URL} when set, otherwise a
 * Testcontainers instance. Tests create their own users and boards, so they never depend on a clean database.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
		useMainMethod = SpringBootTest.UseMainMethod.ALWAYS)
@ActiveProfiles("fake-login")
public abstract class IntegrationTest {

	@LocalServerPort
	protected int port;

	private static final class Container {

		static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:18-alpine");

		static {
			POSTGRES.start();
		}
	}

	@DynamicPropertySource
	static void database(DynamicPropertyRegistry registry) {
		registry.add("FAKE_LOGIN_URL", () -> FakeLogin.URL);
		// Low, so that most tests with several edits also go through snapshots.
		registry.add("app.snapshot-interval", () -> 5);
		registry.add("app.peer-interval", () -> "1s");
		registry.add("app.agent.pace", () -> "5ms");
		registry.add("app.agent.stay", () -> "1s");
		var url = System.getenv("TEST_DATABASE_URL");
		if (url != null) {
			registry.add("spring.datasource.url", () -> url);
			return;
		}
		registry.add("spring.datasource.url", () -> Container.POSTGRES.getJdbcUrl());
		registry.add("spring.datasource.username", () -> Container.POSTGRES.getUsername());
		registry.add("spring.datasource.password", () -> Container.POSTGRES.getPassword());
	}

	/** A signed-out browser. */
	protected TestClient anonymous() {
		return new TestClient(port);
	}

	/** The same person, using the server on another port. */
	protected static TestClient elsewhere(TestClient person, int port) {
		var client = new TestClient(port);
		client.logInAs(person);
		return client;
	}

	/** Someone with an account and an email nobody else has. */
	protected TestClient account(String name) {
		var client = anonymous();
		client.signUp(name);
		return client;
	}
}
