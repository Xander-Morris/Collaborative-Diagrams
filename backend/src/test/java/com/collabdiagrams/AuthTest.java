package com.collabdiagrams;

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
	void livenessIsPublic() {
		assertThat(anonymous().get("/actuator/health/liveness").status()).isEqualTo(200);
	}
}
