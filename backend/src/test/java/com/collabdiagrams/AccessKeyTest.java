package com.collabdiagrams;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** Who gets in with a key. What they can do then is in {@code BoardToolsTest}. */
class AccessKeyTest extends IntegrationTest {

	private static final String LIST_TOOLS = """
			{"jsonrpc": "2.0", "id": 1, "method": "tools/list"}
			""";

	private int status(String path, String authorization) throws Exception {
		var request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
			.header("Content-Type", "application/json")
			.header("Accept", "application/json, text/event-stream")
			.POST(HttpRequest.BodyPublishers.ofString(LIST_TOOLS));
		if (authorization != null) {
			request.header("Authorization", authorization);
		}
		try (var http = HttpClient.newHttpClient()) {
			return http.send(request.build(), HttpResponse.BodyHandlers.discarding()).statusCode();
		}
	}

	private int withKey(String key) throws Exception {
		return status("/mcp", "Bearer " + key);
	}

	private static String newKey(TestClient person) {
		return person.post("/api/me/key", null).text("key");
	}

	@Test
	void aKeyWorksUntilItIsReplacedOrRemoved() throws Exception {
		var ada = account("Ada");
		assertThat(ada.get("/api/me/key").body().get("createdAt").isNull()).isTrue();
		var first = newKey(ada);
		assertThat(ada.get("/api/me/key").body().get("createdAt").isNull()).isFalse();
		assertThat(withKey(first)).isEqualTo(200);

		var second = newKey(ada);
		assertThat(withKey(first)).isEqualTo(401);
		assertThat(withKey(second)).isEqualTo(200);

		assertThat(ada.delete("/api/me/key").status()).isEqualTo(204);
		assertThat(withKey(second)).isEqualTo(401);
	}

	@Test
	void peopleCanSeeWhetherTheirKeyHasBeenUsed() throws Exception {
		var ada = account("Ada");
		var key = newKey(ada);
		assertThat(ada.get("/api/me/key").body().get("usedAt").isNull()).isTrue();
		withKey("wrong");
		assertThat(ada.get("/api/me/key").body().get("usedAt").isNull()).isTrue();

		withKey(key);
		var used = ada.get("/api/me/key").body().get("usedAt");
		assertThat(used.isNull()).isFalse();
		// The next requests don't write again.
		withKey(key);
		assertThat(ada.get("/api/me/key").body().get("usedAt")).isEqualTo(used);

		// A new key hasn't been used, whatever the one before it did.
		newKey(ada);
		assertThat(ada.get("/api/me/key").body().get("usedAt").isNull()).isTrue();
	}

	@Test
	void nothingElseGetsIn() throws Exception {
		assertThat(status("/mcp", null)).isEqualTo(401);
		assertThat(status("/mcp", "Basic YTpi")).isEqualTo(401);
		assertThat(withKey("wrong")).isEqualTo(401);
		assertThat(withKey("")).isEqualTo(401);
		// Being logged in is not enough, or any website could use the AI's tools through someone's browser.
		assertThat(account("Ada").post("/mcp", null).status()).isEqualTo(401);
	}

	@Test
	void aKeyIsOnlyForTheTools() throws Exception {
		var key = newKey(account("Ada"));
		assertThat(status("/api/boards", "Bearer " + key)).isIn(401, 403);
		assertThat(status("/api/me/key", "Bearer " + key)).isIn(401, 403);
	}

	@Test
	void whateverEndsEarlierLoginsEndsTheKey() throws Exception {
		var linked = account("Ada");
		var key = newKey(linked);
		linked.linkGitHub();
		assertThat(withKey(key)).isEqualTo(401);
		assertThat(linked.get("/api/me/key").body().get("createdAt").isNull()).isTrue();

		var deleted = account("Lin");
		var last = newKey(deleted);
		assertThat(deleted.post("/api/me/delete", null).status()).isEqualTo(204);
		assertThat(withKey(last)).isEqualTo(401);
	}
}
