package com.collabdiagrams;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.stream.Stream;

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
		var stranger = anonymous();
		var wrongEmail = stranger.logIn(stranger.email(), "correct horse");
		assertThat(wrongPassword.status()).isEqualTo(401);
		assertThat(wrongEmail.status()).isEqualTo(401);
		assertThat(wrongPassword.text("detail")).isEqualTo(wrongEmail.text("detail"));
	}

	@Test
	void tenWrongPasswordsLockAnEmailForFifteenMinutes() {
		var ada = account("Ada");
		for (int guess = 0; guess < 10; guess++) {
			// Neither moving around nor changing the case gives more guesses.
			var email = guess % 2 == 0 ? ada.email() : ada.email().toUpperCase();
			assertThat(anonymous().logIn(email, "wrong password").status()).isEqualTo(401);
		}
		assertThat(anonymous().logIn(ada.email(), "correct horse").status()).isEqualTo(429);
		assertThat(ada.get("/api/me").status()).as("already logged in").isEqualTo(200);

		passFifteenMinutes("email:" + ada.email());
		assertThat(anonymous().logIn(ada.email(), "correct horse").status()).isEqualTo(200);
	}

	/** Otherwise the limit would reveal who has an account. */
	@Test
	void emailsWithoutAnAccountAreLockedToo() {
		var email = anonymous().email();
		for (int guess = 0; guess < 10; guess++) {
			assertThat(anonymous().logIn(email, "wrong password").status()).isEqualTo(401);
		}
		assertThat(anonymous().logIn(email, "wrong password").status()).isEqualTo(429);
	}

	@Test
	void loggingInDoesNotUseUpGuesses() {
		var ada = account("Ada");
		for (int visit = 0; visit < 11; visit++) {
			assertThat(anonymous().logIn(ada.email(), "correct horse").status()).isEqualTo(200);
		}
	}

	@Test
	void guessingAtManyEmailsLocksTheAddress() {
		var ada = account("Ada");
		var address = TestClient.randomAddress();
		for (int guess = 0; guess < 49; guess++) {
			assertThat(guessFrom(address)).isEqualTo(401);
		}
		for (int visit = 0; visit < 2; visit++) {
			assertThat(anonymous().forwardedFor(address).logIn(ada.email(), "correct horse").status()).isEqualTo(200);
		}
		assertThat(guessFrom(address)).isEqualTo(401);
		assertThat(anonymous().forwardedFor(address).logIn(ada.email(), "correct horse").status()).isEqualTo(429);
		assertThat(anonymous().logIn(ada.email(), "correct horse").status()).as("from elsewhere").isEqualTo(200);

		passFifteenMinutes("address:" + address);
		assertThat(guessFrom(address)).isEqualTo(401);
	}

	/** A proxy adds the real address after whatever the visitor sent. */
	@Test
	void theAddressCannotBeFaked() {
		var address = TestClient.randomAddress();
		for (int guess = 0; guess < 50; guess++) {
			assertThat(guessFrom(TestClient.randomAddress() + ", " + address)).isEqualTo(401);
		}
		assertThat(guessFrom(TestClient.randomAddress() + ", " + address)).isEqualTo(429);
	}

	@Test
	void guessingAllAtOnceGivesNoExtraGuesses() throws Exception {
		var ada = account("Ada");
		Callable<Integer> guess = () -> anonymous().logIn(ada.email(), "wrong password").status();
		try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
			var statuses = threads.invokeAll(Stream.generate(() -> guess).limit(20).toList())
				.stream()
				.map(done -> done.resultNow())
				.toList();
			assertThat(statuses).filteredOn(status -> status == 401).hasSize(10);
			assertThat(statuses).filteredOn(status -> status == 429).hasSize(10);
		}
	}

	/** Tries an email nobody else has tried. */
	private int guessFrom(String forwardedFor) {
		var visitor = anonymous().forwardedFor(forwardedFor);
		return visitor.logIn(visitor.email(), "wrong password").status();
	}

	private void passFifteenMinutes(String subject) {
		jdbc.sql("UPDATE login_attempts SET started_at = now() - interval '16 minutes' WHERE subject = :subject")
			.param("subject", subject)
			.update();
	}

	@Test
	void anEmailCanSignUpOnce() {
		var ada = account("Ada");
		var copycat = anonymous();
		assertThat(copycat.startSignUp("Copycat", ada.email().toUpperCase()).status()).isEqualTo(409);
		assertThat(copycat.get("/api/me").status()).isEqualTo(401);
	}

	@Test
	void thereIsNoAccountUntilTheCodeIsEntered() {
		var ada = anonymous();
		var started = ada.startSignUp("Ada", ada.email());
		assertThat(started.status()).isEqualTo(202);
		assertThat(ada.get("/api/me").status()).isEqualTo(401);
		assertThat(ada.logIn(ada.email(), "correct horse").status()).isEqualTo(401);

		var code = TestClient.emailedCode(ada.email());
		assertThat(ada.verify(started.text("id"), wrong(code)).status()).isEqualTo(400);
		assertThat(ada.get("/api/me").status()).isEqualTo(401);
		assertThat(ada.verify(started.text("id"), code).status()).isEqualTo(201);
		assertThat(ada.get("/api/me").text("email")).isEqualTo(ada.email());
		assertThat(ada.verify(started.text("id"), code).status()).as("used twice").isEqualTo(400);
	}

	/** Otherwise the owner of an email could be tricked into confirming an account with someone else's password. */
	@Test
	void aCodeOnlyFinishesTheSignUpItWasSentFor() {
		var ada = anonymous();
		var mallory = anonymous();
		var adas = ada.startSignUp("Ada", ada.email()).text("id");
		var adasCode = TestClient.emailedCode(ada.email());
		var mallorys = mallory.startSignUp("Mallory", ada.email()).text("id");
		var mallorysCode = TestClient.emailedCode(ada.email());
		// One time in a million the codes are the same.
		if (!adasCode.equals(mallorysCode)) {
			assertThat(ada.verify(adas, mallorysCode).status()).isEqualTo(400);
		}
		assertThat(ada.verify(adas, adasCode).status()).isEqualTo(201);
		assertThat(mallory.verify(mallorys, mallorysCode).status()).as("the email is taken now").isEqualTo(409);
	}

	@Test
	void codesStopWorkingAfterFiveGuesses() {
		var ada = anonymous();
		var id = ada.startSignUp("Ada", ada.email()).text("id");
		var code = TestClient.emailedCode(ada.email());
		for (int guess = 0; guess < 5; guess++) {
			assertThat(ada.verify(id, wrong(code)).status()).isEqualTo(400);
		}
		assertThat(ada.verify(id, code).status()).isEqualTo(400);
	}

	@Test
	void codesExpire() {
		var ada = anonymous();
		var id = ada.startSignUp("Ada", ada.email()).text("id");
		jdbc.sql("UPDATE pending_sign_up SET created_at = now() - interval '16 minutes' WHERE id = :id")
			.param("id", UUID.fromString(id))
			.update();
		assertThat(ada.verify(id, TestClient.emailedCode(ada.email())).status()).isEqualTo(400);
	}

	@Test
	void anEmailIsSentFiveCodesAnHour() {
		var ada = anonymous();
		for (int sent = 0; sent < 5; sent++) {
			assertThat(ada.startSignUp("Ada", ada.email()).status()).isEqualTo(202);
		}
		assertThat(ada.startSignUp("Ada", ada.email()).status()).isEqualTo(429);
		jdbc.sql("UPDATE pending_sign_up SET created_at = now() - interval '61 minutes' WHERE email = :email")
			.param("email", ada.email())
			.update();
		assertThat(ada.startSignUp("Ada", ada.email()).status()).isEqualTo(202);
	}

	@Test
	void anAddressIsSentTwentyCodesAnHour() {
		var address = TestClient.randomAddress();
		for (int sent = 0; sent < 19; sent++) {
			assertThat(signUpFrom(address)).isEqualTo(202);
		}
		// Finished sign ups don't count, so that a whole class can join from one address.
		for (int joined = 0; joined < 2; joined++) {
			anonymous().forwardedFor(address).signUp("Ada");
		}
		assertThat(signUpFrom(address)).isEqualTo(202);
		assertThat(signUpFrom(address)).isEqualTo(429);
		assertThat(signUpFrom(TestClient.randomAddress())).as("from elsewhere").isEqualTo(202);

		jdbc.sql("UPDATE pending_sign_up SET created_at = now() - interval '61 minutes' WHERE network_address = :address")
			.param("address", address)
			.update();
		assertThat(signUpFrom(address)).isEqualTo(202);
	}

	@Test
	void signingUpAllAtOnceSendsNoExtraCodes() throws Exception {
		var address = TestClient.randomAddress();
		Callable<Integer> signUp = () -> signUpFrom(address);
		try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
			var statuses = threads.invokeAll(Stream.generate(() -> signUp).limit(25).toList())
				.stream()
				.map(done -> done.resultNow())
				.toList();
			assertThat(statuses).filteredOn(status -> status == 202).hasSize(20);
			assertThat(statuses).filteredOn(status -> status == 429).hasSize(5);
		}
	}

	/** Signs up with an email nobody else has used. */
	private int signUpFrom(String address) {
		var visitor = anonymous().forwardedFor(address);
		return visitor.startSignUp("Ada", visitor.email()).status();
	}

	private static String wrong(String code) {
		return code.equals("000000") ? "000001" : "000000";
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
	void anEmailedCodeSetsANewPassword() {
		var ada = account("Ada");
		var forgetful = anonymous();
		var started = forgetful.startReset(ada.email().toUpperCase());
		assertThat(started.status()).isEqualTo(202);
		var code = TestClient.emailedCode(ada.email());
		assertThat(code).hasSize(8);
		assertThat(forgetful.finishReset(started.text("id"), wrong(code), "new password").status()).isEqualTo(400);
		assertThat(forgetful.get("/api/me").status()).isEqualTo(401);

		assertThat(forgetful.finishReset(started.text("id"), code, "new password").status()).isEqualTo(200);
		assertThat(forgetful.get("/api/me").text("id")).isEqualTo(ada.userId());
		assertThat(anonymous().logIn(ada.email(), "correct horse").status()).isEqualTo(401);
		assertThat(anonymous().logIn(ada.email(), "new password").status()).isEqualTo(200);
	}

	/** Whoever made the reset necessary may still be logged in. */
	@Test
	void resettingLogsOutEveryOtherBrowser() {
		var ada = account("Ada");
		var elsewhere = anonymous();
		elsewhere.logIn(ada.email(), "correct horse");
		var lin = account("Lin");
		// From a browser that is itself logged in, which has to stay so.
		assertThat(reset(ada, ada.email())).isEqualTo(200);
		assertThat(ada.get("/api/me").status()).isEqualTo(200);
		assertThat(elsewhere.get("/api/me").status()).isEqualTo(401);
		assertThat(lin.get("/api/me").status()).isEqualTo(200);
	}

	@Test
	void resettingEndsALoginLock() {
		var ada = account("Ada");
		for (int guess = 0; guess < 10; guess++) {
			anonymous().logIn(ada.email(), "wrong password");
		}
		assertThat(anonymous().logIn(ada.email(), "correct horse").status()).isEqualTo(429);
		assertThat(reset(anonymous(), ada.email())).isEqualTo(200);
		assertThat(anonymous().logIn(ada.email(), "new password").status()).isEqualTo(200);
	}

	@Test
	void aResetUsesUpEveryCodeSentBefore() {
		var ada = account("Ada");
		var earlier = anonymous().startReset(ada.email()).text("id");
		var earlierCode = TestClient.emailedCode(ada.email());
		var id = anonymous().startReset(ada.email()).text("id");
		var code = TestClient.emailedCode(ada.email());
		assertThat(anonymousWithCsrf().finishReset(id, code, "new password").status()).isEqualTo(200);
		assertThat(anonymousWithCsrf().finishReset(id, code, "other password").status()).isEqualTo(400);
		assertThat(anonymousWithCsrf().finishReset(earlier, earlierCode, "other password").status()).isEqualTo(400);
	}

	@Test
	void resettingDoesNotRevealWhoHasAnAccount() {
		var stranger = anonymous();
		var started = stranger.startReset(stranger.email());
		assertThat(started.status()).isEqualTo(202);
		assertThat(TestClient.MAIL.resolve(URLEncoder.encode(stranger.email(), StandardCharsets.UTF_8) + ".txt"))
			.doesNotExist();
		var guessed = stranger.finishReset(started.text("id"), "00000000", "new password");
		assertThat(guessed.status()).isEqualTo(400);

		var ada = account("Ada");
		var id = stranger.startReset(ada.email()).text("id");
		var wrong = stranger.finishReset(id, wrong(TestClient.emailedCode(ada.email())), "new password");
		assertThat(wrong.text("detail")).isEqualTo(guessed.text("detail"));
	}

	@Test
	void resetCodesStopWorkingAfterFiveGuessesOrFifteenMinutes() {
		var ada = account("Ada");
		var visitor = anonymous();
		var guessed = visitor.startReset(ada.email()).text("id");
		var code = TestClient.emailedCode(ada.email());
		for (int guess = 0; guess < 5; guess++) {
			assertThat(visitor.finishReset(guessed, wrong(code), "new password").status()).isEqualTo(400);
		}
		assertThat(visitor.finishReset(guessed, code, "new password").status()).isEqualTo(400);

		var late = visitor.startReset(ada.email()).text("id");
		jdbc.sql("UPDATE password_reset SET created_at = now() - interval '16 minutes' WHERE id = :id")
			.param("id", UUID.fromString(late))
			.update();
		assertThat(visitor.finishReset(late, TestClient.emailedCode(ada.email()), "new password").status())
			.isEqualTo(400);
		assertThat(anonymous().logIn(ada.email(), "correct horse").status()).isEqualTo(200);
	}

	@Test
	void resetCodesAreLimitedPerEmailAndPerAddress() {
		var ada = account("Ada");
		for (int sent = 0; sent < 5; sent++) {
			assertThat(anonymous().startReset(ada.email()).status()).isEqualTo(202);
		}
		assertThat(anonymous().startReset(ada.email()).status()).isEqualTo(429);

		var address = TestClient.randomAddress();
		for (int sent = 0; sent < 20; sent++) {
			assertThat(anonymous().forwardedFor(address).startReset(anonymous().email()).status()).isEqualTo(202);
		}
		assertThat(anonymous().forwardedFor(address).startReset(anonymous().email()).status()).isEqualTo(429);
	}

	@Test
	void anAccountDeletedDuringAResetStaysDeleted() {
		var ada = account("Ada");
		var visitor = anonymous();
		var id = visitor.startReset(ada.email()).text("id");
		jdbc.sql("DELETE FROM app_user WHERE id = :id").param("id", UUID.fromString(ada.userId())).update();
		assertThat(visitor.finishReset(id, TestClient.emailedCode(ada.email()), "new password").status())
			.isEqualTo(400);
	}

	@Test
	void aBadNewPasswordIsRefusedWithoutUsingUpTheCode() {
		var ada = account("Ada");
		var visitor = anonymous();
		var id = visitor.startReset(ada.email()).text("id");
		var code = TestClient.emailedCode(ada.email());
		for (int tries = 0; tries < 3; tries++) {
			assertThat(visitor.finishReset(id, code, "short").status()).isEqualTo(400);
			assertThat(visitor.finishReset(id, code, "é".repeat(60)).status()).isEqualTo(400);
		}
		assertThat(visitor.finishReset(id, code, "new password").status()).isEqualTo(200);
	}

	private TestClient anonymousWithCsrf() {
		var visitor = anonymous();
		visitor.get("/api/me");
		return visitor;
	}

	private static int reset(TestClient browser, String email) {
		var id = browser.startReset(email).text("id");
		return browser.finishReset(id, TestClient.emailedCode(email), "new password").status();
	}

	@Test
	void livenessIsPublic() {
		assertThat(anonymous().get("/actuator/health/liveness").status()).isEqualTo(200);
	}
}
