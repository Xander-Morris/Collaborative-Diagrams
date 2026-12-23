package com.collabdiagrams;

import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;

import static org.assertj.core.api.Assertions.assertThat;

class AuthTest extends IntegrationTest {

	private static final Duration REMEMBERED = Duration.ofDays(90);

	@Autowired
	private JdbcClient jdbc;

	@Test
	void signedOutRequestsAreUnauthorized() {
		assertThat(anonymous().get("/api/me").status()).isEqualTo(401);
		assertThat(anonymous().get("/api/boards").status()).isEqualTo(401);
	}

	@Test
	void nobodyGetsInWithoutAnAccount() {
		var visitor = anonymous();
		visitor.get("/api/me"); // Picks up the CSRF cookie.
		assertThat(visitor.post("/api/auth/guest", Map.of("displayName", "Ada")).status()).isEqualTo(401);
		assertThat(visitor.post("/api/boards", Map.of("title", "Plan")).status()).isEqualTo(401);
		assertThat(visitor.get("/api/me").status()).isEqualTo(401);
	}

	@Test
	void signingUpSignsIn() {
		var ada = account("Ada");
		var me = ada.get("/api/me");
		assertThat(me.status()).isEqualTo(200);
		assertThat(me.text("id")).isEqualTo(ada.userId());
		assertThat(me.text("displayName")).isEqualTo("Ada");
		assertThat(me.text("email")).isEqualTo(ada.email());
	}

	@Test
	void writesWithoutACsrfTokenAreForbidden() {
		// No earlier GET, so there is no CSRF cookie to echo.
		var login = Map.of("email", "ada@example.com", "password", "correct horse");
		assertThat(anonymous().post("/api/auth/login", login).status()).isEqualTo(403);
	}

	@Test
	void logoutEndsTheSession() {
		var ada = account("Ada");
		assertThat(ada.post("/api/auth/logout", null).status()).isEqualTo(204);
		assertThat(ada.get("/api/me").status()).isEqualTo(401);
	}

	@Test
	void anAccountWorksFromAnotherBrowser() {
		var ada = account("Ada");
		var elsewhere = anonymous();
		assertThat(elsewhere.logIn(ada.email().toUpperCase(), "correct horse").status()).isEqualTo(200);
		assertThat(elsewhere.get("/api/me").text("id")).isEqualTo(ada.userId());
	}

	@Test
	void theBrowserStaysLoggedInAfterItCloses() {
		var ada = account("Ada");
		assertThat(anonymous().logIn(ada.email(), "correct horse").cookieLifetime("SESSION")).contains(REMEMBERED);
		// The server keeps its side for as long as the browser does.
		assertThat(jdbc.sql("SELECT max_inactive_interval FROM spring_session WHERE principal_name = :id")
			.param("id", ada.userId())
			.query(Long.class)
			.list()).hasSize(2).containsOnly(REMEMBERED.toSeconds());
	}

	@Test
	void everyVisitRenewsTheLogin() {
		var ada = account("Ada");
		var session = ada.cookie("SESSION");
		assertThat(ada.get("/api/me").cookieLifetime("SESSION")).contains(REMEMBERED);
		assertThat(ada.cookie("SESSION")).isEqualTo(session);
		assertThat(ada.get("/api/me").status()).isEqualTo(200);
		assertThat(anonymous().get("/api/me").cookieLifetime("SESSION")).isEmpty();
	}

	@Test
	void aSessionForADeletedAccountIsSignedOut() {
		var ada = account("Ada");
		jdbc.sql("DELETE FROM app_user WHERE id = :id").param("id", UUID.fromString(ada.userId())).update();
		assertThat(ada.get("/api/me").status()).isEqualTo(401);
	}

	@Test
	void wrongEmailsAndPasswordsLookTheSame() {
		var ada = account("Ada");
		var wrongPassword = anonymous().logIn(ada.email(), "wrong password");
		var wrongEmail = anonymous().logIn("nobody@example.com", "correct horse");
		assertThat(wrongPassword.status()).isEqualTo(401);
		assertThat(wrongEmail.status()).isEqualTo(401);
		assertThat(wrongPassword.text("detail")).isEqualTo(wrongEmail.text("detail"));
	}

	@Test
	void anEmailCanSignUpOnce() {
		var ada = account("Ada");
		var copycat = anonymous();
		copycat.get("/api/me");
		var response = copycat.post("/api/auth/signup",
				Map.of("displayName", "Copycat", "email", ada.email().toUpperCase(), "password", "another password"));
		assertThat(response.status()).isEqualTo(409);
		assertThat(copycat.get("/api/me").status()).isEqualTo(401);
	}

	@Test
	void invalidSignUpsAreRejected() {
		var visitor = anonymous();
		visitor.get("/api/me");
		var valid = Map.of("displayName", "Ada", "email", visitor.email(), "password", "correct horse");
		for (var bad : List.of(Map.of("displayName", " "), Map.of("email", "nope"), Map.of("password", "short"),
				Map.of("password", "é".repeat(60)))) {
			var body = new HashMap<>(valid);
			body.putAll(bad);
			assertThat(visitor.post("/api/auth/signup", body).status()).as("%s", bad).isEqualTo(400);
		}
	}

	@Test
	void livenessIsPublic() {
		assertThat(anonymous().get("/actuator/health/liveness").status()).isEqualTo(200);
	}
}
