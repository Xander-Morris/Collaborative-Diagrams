package com.collabdiagrams;

import java.time.Duration;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.stream.IntStream;

import com.collabdiagrams.auth.UserPrincipal;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.oauth2.client.OAuth2AuthorizedClient;
import org.springframework.security.oauth2.client.OAuth2AuthorizedClientService;

import static org.assertj.core.api.Assertions.assertThat;

class AuthTest extends IntegrationTest {

	private static final Duration REMEMBERED = Duration.ofDays(90);

	@Autowired
	private JdbcClient jdbc;

	@Autowired
	private OAuth2AuthorizedClientService tokens;

	@Test
	void signedOutRequestsAreUnauthorized() {
		assertThat(anonymous().get("/api/me").status()).isEqualTo(401);
		assertThat(anonymous().get("/api/boards").status()).isEqualTo(401);
	}

	@Test
	void nobodyGetsInWithoutAnAccount() {
		var visitor = anonymous();
		visitor.get("/api/me"); // Picks up the CSRF cookie.
		assertThat(visitor.post("/api/auth/login", Map.of("email", "ada@example.com")).status()).isEqualTo(401);
		assertThat(visitor.post("/api/boards", Map.of("title", "Plan")).status()).isEqualTo(401);
		assertThat(visitor.get("/api/me").status()).isEqualTo(401);
	}

	@Test
	void signingUpWithGoogleSignsIn() {
		var ada = anonymous();
		assertThat(ada.logIn("google", FakeLogin.google(ada.email(), ada.email().toUpperCase(), " Ada ")))
			.isEqualTo("/login");
		var me = ada.get("/api/me");
		assertThat(me.status()).isEqualTo(200);
		assertThat(me.text("displayName")).isEqualTo("Ada");
		assertThat(me.text("email")).isEqualTo(ada.email());
	}

	@Test
	void signingUpWithGitHubUsesThePrimaryEmail() {
		var ada = anonymous();
		assertThat(ada.logIn("github", FakeLogin.gitHub(ada.email(), ada.email(), "Ada"))).isEqualTo("/login");
		var me = ada.get("/api/me");
		assertThat(me.text("displayName")).isEqualTo("Ada");
		assertThat(me.text("email")).isEqualTo(ada.email());
	}

	@Test
	void peopleWithoutANameGetAnother() {
		assertThat(nameFor(Map.of("name", " "))).isEqualTo("octocat");
		assertThat(nameFor(Map.of("name", "", "login", ""))).startsWith("someone-");
		assertThat(nameFor(Map.of("name", "🦊".repeat(70)))).isEqualTo("🦊".repeat(60));
	}

	private String nameFor(Map<String, String> changes) {
		var visitor = anonymous();
		var profile = new HashMap<>(FakeLogin.gitHub(visitor.email(), "someone-" + visitor.email(), "Ada"));
		profile.putAll(changes);
		visitor.logIn("github", profile);
		return visitor.get("/api/me").text("displayName");
	}

	@Test
	void peopleGoOnToWhereTheyWereGoing() {
		var ada = anonymous();
		var profile = FakeLogin.code(FakeLogin.google(ada.email(), ada.email(), "Ada"));
		var state = ada.startLogIn("google", "?redirect=/boards/b1?a=b%26c");
		assertThat(ada.finishLogIn("google", state, profile)).isEqualTo("/login?redirect=%2Fboards%2Fb1%3Fa%3Db%26c");
		assertThat(ada.finishLogIn("google", ada.startLogIn("google", ""), profile)).isEqualTo("/login");
	}

	@Test
	void changingMindsReturnsToTheLoginPage() {
		var ada = anonymous();
		var state = ada.startLogIn("github", "?redirect=/boards/b1");
		assertThat(ada.comeBack("github", "?error=access_denied&state=" + state))
			.isEqualTo("/login?redirect=%2Fboards%2Fb1&error=access_denied");
		assertThat(ada.get("/api/me").status()).isEqualTo(401);
	}

	/** Otherwise a link could log someone in to an account that isn't theirs. */
	@Test
	void loggingInHasToStartInTheSameBrowser() {
		var mallory = anonymous();
		var state = mallory.startLogIn("google", "");
		var code = FakeLogin.code(FakeLogin.google(mallory.email(), mallory.email(), "Mallory"));
		var ada = anonymous();
		assertThat(ada.finishLogIn("google", state, code)).isEqualTo("/login?error=authorization_request_not_found");
		assertThat(ada.cookie("SESSION")).isNull();
		ada.startLogIn("google", "");
		assertThat(ada.finishLogIn("google", state, code)).isEqualTo("/login?error=authorization_request_not_found");
		assertThat(ada.get("/api/me").status()).isEqualTo(401);
	}

	@Test
	void anUnprovenEmailIsRefused() {
		var ada = account("Ada");
		var mallory = anonymous();
		var google = new HashMap<>(FakeLogin.google(mallory.email(), ada.email(), "Mallory"));
		google.put("email_verified", false);
		assertThat(mallory.logIn("google", google)).isEqualTo("/login?error=email_unverified");

		var gitHub = new HashMap<>(FakeLogin.gitHub(mallory.email(), ada.email(), "Mallory"));
		gitHub.put("emails", List.of(FakeLogin.gitHubEmail(ada.email(), true, false),
				FakeLogin.gitHubEmail(mallory.email(), false, true)));
		assertThat(mallory.logIn("github", gitHub)).isEqualTo("/login?error=email_unverified");
		gitHub.remove("emails");
		assertThat(mallory.logIn("github", gitHub)).isEqualTo("/login?error=email_unavailable");
		assertThat(mallory.get("/api/me").status()).isEqualTo(401);
	}

	@Test
	void anAccountWorksFromAnotherBrowserEvenAfterItsEmailChanges() {
		var ada = account("Ada");
		var elsewhere = anonymous();
		elsewhere.logIn("google", FakeLogin.google(ada.email(), "new-" + ada.email(), "Ada Lovelace"));
		var me = elsewhere.get("/api/me");
		assertThat(me.text("id")).isEqualTo(ada.userId());
		assertThat(me.text("email")).isEqualTo(ada.email());
		assertThat(me.text("displayName")).isEqualTo("Ada");
		assertThat(ada.get("/api/me").status()).as("still logged in here").isEqualTo(200);
	}

	/** Emails weren't always checked, so whoever made the account may not be who proved the email is theirs. */
	@Test
	void theSameEmailIsTheSameAccountAndEndsEarlierLogins() {
		var ada = account("Ada");
		var elsewhere = elsewhere(ada, port);
		var lin = account("Lin");
		// From a browser that is itself logged in, which has to stay so.
		ada.linkGitHub();
		assertThat(ada.get("/api/me").text("id")).isEqualTo(ada.userId());
		assertThat(elsewhere.get("/api/me").status()).isEqualTo(401);
		assertThat(lin.get("/api/me").status()).isEqualTo(200);

		elsewhere.logInAs(ada);
		assertThat(elsewhere.get("/api/me").text("id")).as("Google still works").isEqualTo(ada.userId());
		assertThat(ada.get("/api/me").status()).as("nothing new was linked").isEqualTo(200);
	}

	/** Companies give a leaver's address to someone new. */
	@Test
	void anEmailThatChangedHandsDoesNotOpenTheOldAccount() {
		var ada = account("Ada");
		var successor = anonymous();
		assertThat(successor.logIn("google", FakeLogin.google(successor.email(), ada.email(), "Lin")))
			.isEqualTo("/login?error=email_taken");
		assertThat(successor.get("/api/me").status()).isEqualTo(401);
		assertThat(ada.get("/api/me").status()).isEqualTo(200);
	}

	@Test
	void signingUpTwiceAtOnceMakesOneAccount() throws Exception {
		var email = anonymous().email();
		Callable<String> signUp = () -> anonymous().logIn("google", FakeLogin.google(email, email, "Ada"));
		try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
			for (var done : threads.invokeAll(IntStream.range(0, 8).mapToObj(_ -> signUp).toList())) {
				assertThat(done.get()).isEqualTo("/login");
			}
		}
		assertThat(jdbc.sql("SELECT count(*) FROM app_user WHERE email = :email")
			.param("email", email)
			.query(Integer.class)
			.single()).isEqualTo(1);
	}

	@Test
	void writesWithoutACsrfTokenAreForbidden() {
		// No earlier GET, so there is no CSRF cookie to echo.
		assertThat(anonymous().post("/api/auth/logout", null).status()).isEqualTo(403);
	}

	@Test
	void logoutEndsTheSession() {
		var ada = account("Ada");
		assertThat(ada.post("/api/auth/logout", null).status()).isEqualTo(204);
		assertThat(ada.get("/api/me").status()).isEqualTo(401);
	}

	@Test
	void theServerRemembersALoginFor90Days() {
		var ada = account("Ada");
		elsewhere(ada, port);
		assertThat(jdbc.sql("SELECT max_inactive_interval FROM spring_session WHERE principal_name = :id")
			.param("id", ada.userId())
			.query(Long.class)
			.list()).hasSize(2).containsOnly(REMEMBERED.toSeconds());
		// Leaving to log in again and never coming back doesn't shorten it.
		ada.startLogIn("github", "");
		assertThat(sessionLifetime(ada)).isEqualTo(REMEMBERED);
	}

	/** Anyone can cause these, so they mustn't pile up. */
	@Test
	void loginsThatAreNeverFinishedAreForgottenSoon() {
		var visitor = anonymous();
		visitor.startLogIn("google", "");
		assertThat(sessionLifetime(visitor)).isEqualTo(Duration.ofMinutes(15));
	}

	private Duration sessionLifetime(TestClient browser) {
		var session = new String(Base64.getDecoder().decode(browser.cookie("SESSION")));
		return Duration.ofSeconds(jdbc.sql("SELECT max_inactive_interval FROM spring_session WHERE session_id = :id")
			.param("id", session)
			.query(Long.class)
			.single());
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
	void loggingInChangesTheSessionId() {
		var ada = anonymous();
		var state = ada.startLogIn("google", "");
		var before = ada.cookie("SESSION");
		ada.finishLogIn("google", state, FakeLogin.code(FakeLogin.google(ada.email(), ada.email(), "Ada")));
		assertThat(ada.cookie("SESSION")).isNotEqualTo(before);
	}

	@Test
	void neitherTheProfileNorTheProvidersTokenIsKept() {
		var ada = account("Ada");
		assertThat(new UserPrincipal(UUID.fromString(ada.userId()), 0).getAttributes()).isEmpty();
		assertThat(tokens.<OAuth2AuthorizedClient>loadAuthorizedClient(
				"google", ada.userId())).isNull();
	}

	@Test
	void aSessionForADeletedAccountIsSignedOut() {
		var ada = account("Ada");
		jdbc.sql("DELETE FROM app_user WHERE id = :id").param("id", UUID.fromString(ada.userId())).update();
		assertThat(ada.get("/api/me").status()).isEqualTo(401);
	}

	/** Sessions are deleted only after the number goes up, and that can fail. */
	@Test
	void anEarlierLoginIsRefusedEvenIfItsSessionIsStillThere() {
		var ada = account("Ada");
		jdbc.sql("UPDATE app_user SET login_version = login_version + 1 WHERE id = :id")
			.param("id", UUID.fromString(ada.userId()))
			.update();
		assertThat(ada.get("/api/boards").status()).isEqualTo(401);
		assertThat(ada.post("/api/boards", Map.of("title", "Plan")).status()).isEqualTo(401);
		ada.logIn("google", FakeLogin.google(ada.email(), ada.email(), "Ada"));
		assertThat(ada.get("/api/boards").status()).isEqualTo(200);
	}

	@Test
	void livenessIsPublic() {
		assertThat(anonymous().get("/actuator/health/liveness").status()).isEqualTo(200);
	}
}
