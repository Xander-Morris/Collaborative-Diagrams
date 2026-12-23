package com.collabdiagrams;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class AuthTest extends IntegrationTest {

	@Test
	void signedOutRequestsAreUnauthorized() {
		assertThat(anonymous().get("/api/me").status()).isEqualTo(401);
		assertThat(anonymous().get("/api/boards").status()).isEqualTo(401);
	}

	@Test
	void guestSessionPersistsAcrossRequests() {
		var ada = guest("Ada");
		var me = ada.get("/api/me");
		assertThat(me.status()).isEqualTo(200);
		assertThat(me.text("displayName")).isEqualTo("Ada");
		assertThat(me.body().get("guest").asBoolean()).isTrue();
	}

	@Test
	void guestWithoutANameGetsOne() {
		assertThat(guest("  ").get("/api/me").text("displayName")).startsWith("Guest ");
	}

	@Test
	void signingInTwiceKeepsTheSameAccount() {
		var ada = guest("Ada");
		assertThat(ada.post("/api/auth/guest", Map.of()).text("id")).isEqualTo(ada.userId());
	}

	@Test
	void writesWithoutACsrfTokenAreForbidden() {
		// No earlier GET, so there is no CSRF cookie to echo.
		assertThat(anonymous().post("/api/auth/guest", Map.of()).status()).isEqualTo(403);
	}

	@Test
	void logoutEndsTheSession() {
		var ada = guest("Ada");
		assertThat(ada.post("/api/auth/logout", null).status()).isEqualTo(204);
		assertThat(ada.get("/api/me").status()).isEqualTo(401);
	}

	@Test
	void anAccountWorksFromAnotherBrowser() {
		var ada = account("Ada");
		assertThat(ada.get("/api/me").body().get("guest").asBoolean()).isFalse();

		var elsewhere = anonymous();
		assertThat(elsewhere.logIn(ada.email().toUpperCase(), "correct horse").status()).isEqualTo(200);
		assertThat(elsewhere.get("/api/me").text("id")).isEqualTo(ada.userId());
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
		var guest = guest("Copycat");
		var response = guest.post("/api/auth/signup",
				Map.of("displayName", "Copycat", "email", ada.email().toUpperCase(), "password", "another password"));
		assertThat(response.status()).isEqualTo(409);
		assertThat(guest.get("/api/me").body().get("guest").asBoolean()).isTrue();
	}

	@Test
	void invalidSignUpsAreRejected() {
		var guest = guest("Ada");
		var valid = Map.of("displayName", "Ada", "email", guest.email(), "password", "correct horse");
		for (var bad : List.of(Map.of("displayName", " "), Map.of("email", "nope"), Map.of("password", "short"),
				Map.of("password", "é".repeat(60)))) {
			var body = new HashMap<>(valid);
			body.putAll(bad);
			assertThat(guest.post("/api/auth/signup", body).status()).as("%s", bad).isEqualTo(400);
		}
	}

	@Test
	void signingUpKeepsAGuestsBoards() {
		var ada = guest("Guest");
		var id = ada.userId();
		var board = "/api/boards/" + ada.createBoard("Plan");
		ada.signUp("Ada");
		assertThat(ada.userId()).isEqualTo(id);
		assertThat(ada.get("/api/me").text("displayName")).isEqualTo("Ada");
		assertThat(ada.get(board).text("role")).isEqualTo("owner");
		assertThat(ada.get(board).body().get("expiresAt").isNull()).isTrue();
		assertThat(ada.get("/api/boards/" + ada.createBoard("Next")).body().get("expiresAt").isNull()).isTrue();
	}

	@Test
	void loggingInBringsAGuestsBoardsAlong() {
		var ada = account("Ada");
		var shared = "/api/boards/" + ada.createBoard("Shared");
		ada.patch(shared, Map.of("linkAccess", "editor"));

		var visitor = guest("Guest");
		var made = "/api/boards/" + visitor.createBoard("Made as a guest");
		visitor.post(shared + "/join", null);
		assertThat(visitor.logIn(ada.email(), "correct horse").status()).isEqualTo(200);

		assertThat(visitor.get(made).text("role")).isEqualTo("owner");
		assertThat(visitor.get(made).body().get("expiresAt").isNull()).isTrue();
		// Still the owner, and listed once.
		assertThat(ada.get(shared).text("role")).isEqualTo("owner");
		assertThat(ada.get(shared + "/members").body().size()).isEqualTo(1);
	}

	@Test
	void livenessIsPublic() {
		assertThat(anonymous().get("/actuator/health/liveness").status()).isEqualTo(200);
	}
}
