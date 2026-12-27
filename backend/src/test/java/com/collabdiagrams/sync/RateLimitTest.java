package com.collabdiagrams.sync;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.UUID;

import com.collabdiagrams.IntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

import static com.collabdiagrams.sync.Elements.create;
import static com.collabdiagrams.sync.Elements.node;
import static com.collabdiagrams.sync.Elements.op;
import static org.assertj.core.api.Assertions.assertThat;

/** With limits low enough to reach. */
@TestPropertySource(properties = { "app.limits.edits-per-second=20", "app.limits.edit-burst=5",
		"app.limits.requests-per-second=1", "app.limits.request-burst=10" })
class RateLimitTest extends IntegrationTest {

	@Test
	void aFloodOfEditsIsSlowedDownButNothingIsLost() {
		var person = account("Fast");
		var client = SyncClient.join(port, person, person.createBoard("Flood"), null);
		client.next("welcome");

		var start = System.nanoTime();
		var sent = new ArrayList<UUID>();
		for (var i = 0; i < 25; i++) {
			sent.add(client.submit(op(create(node("n" + i)))));
		}
		var saved = new ArrayList<UUID>();
		for (var i = 0; i < 25; i++) {
			saved.add(UUID.fromString(client.next("committed").get("opId").stringValue()));
		}
		assertThat(saved).isEqualTo(sent);
		// 5 at once, then 20 at 20 a second.
		assertThat(Duration.ofNanos(System.nanoTime() - start)).isGreaterThan(Duration.ofMillis(800));
	}

	@Test
	void tooManyRequestsAreRefusedForThatPersonOnly() throws Exception {
		var person = account("Fast");
		var key = person.post("/api/me/key", null).text("key");
		var other = account("Other");
		var response = person.get("/api/me");
		for (var i = 0; i < 100 && response.status() == 200; i++) {
			response = person.get("/api/me");
		}
		assertThat(response.status()).isEqualTo(429);
		assertThat(response.text("detail")).contains("too fast");
		assertThat(response.headers().firstValue("Retry-After")).hasValue("1");
		assertThat(other.get("/api/me").status()).isEqualTo(200);

		// Their AI shares the limit.
		var request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/mcp"))
			.header("Authorization", "Bearer " + key)
			.POST(HttpRequest.BodyPublishers.noBody())
			.build();
		try (var http = HttpClient.newHttpClient()) {
			assertThat(http.send(request, HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(429);
		}
	}
}
