package com.collabdiagrams;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

/** The packaged server also serves the frontend. {@code src/test/resources/static} stands in for a built one. */
class FrontendTest extends IntegrationTest {

	@ParameterizedTest
	@ValueSource(strings = { "/", "/index.html", "/login", "/boards", "/boards/6b2f7c1e?from=link" })
	void everyPageIsTheAppEvenWhenLoggedOut(String path) {
		var page = anonymous().download(path);
		assertThat(page.statusCode()).isEqualTo(200);
		assertThat(new String(page.body())).contains("The app");
		// A new version has to show up on the next visit.
		assertThat(page.headers().firstValue("Cache-Control")).contains("no-cache");
	}

	@Test
	void hashedFilesAreKeptByTheBrowser() {
		var script = anonymous().download("/assets/app-1a2b.js");
		assertThat(new String(script.body())).contains("app()");
		assertThat(script.headers().firstValue("Cache-Control").orElseThrow()).contains("immutable");
		assertThat(anonymous().download("/assets/old.js").statusCode()).isEqualTo(404);
	}

	@Test
	void theApiNeverAnswersWithAPage() {
		assertThat(anonymous().get("/api/nothing").status()).isEqualTo(401);
		assertThat(account("Ada").get("/api/nothing").status()).isEqualTo(404);
	}
}
