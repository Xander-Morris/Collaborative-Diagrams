package com.collabdiagrams;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.CookieManager;
import java.net.HttpCookie;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpHeaders;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Behaves like the browser app: keeps cookies and echoes the CSRF cookie in a header. */
public class TestClient {

	/** Where the server under test puts its email. */
	static final Path MAIL = Path.of("target", "mail");

	private static final JsonMapper JSON = JsonMapper.shared();

	private final CookieManager cookies = new CookieManager();

	private final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies).build();

	private final String baseUrl;

	private String userId;

	private final String email = UUID.randomUUID() + "@example.com";

	TestClient(int port) {
		this.baseUrl = "http://localhost:" + port;
	}

	public record Response(int status, JsonNode body, HttpHeaders headers) {

		public String text(String field) {
			return body.get(field).asString();
		}

		/** How long the browser is told to keep a cookie this response sets, or empty when it sets none. */
		public Optional<Duration> cookieLifetime(String name) {
			return headers.allValues("Set-Cookie")
				.stream()
				.flatMap(header -> HttpCookie.parse(header).stream())
				.filter(cookie -> cookie.getName().equals(name))
				.map(cookie -> Duration.ofSeconds(cookie.getMaxAge()))
				.findFirst();
		}
	}

	void signUp(String name) {
		userId = verify(startSignUp(name, email).text("id"), emailedCode(email)).text("id");
	}

	Response startSignUp(String name, String email) {
		get("/api/me"); // Picks up the CSRF cookie.
		return post("/api/auth/signup", Map.of("displayName", name, "email", email, "password", "correct horse"));
	}

	Response verify(String signUpId, String code) {
		return post("/api/auth/verify", Map.of("id", signUpId, "code", code));
	}

	/** The code in the latest email to an address. */
	static String emailedCode(String email) {
		try {
			var text = Files.readString(MAIL.resolve(URLEncoder.encode(email, StandardCharsets.UTF_8) + ".txt"));
			return text.replaceAll("(?s).*code is (\\d{6}).*", "$1");
		}
		catch (IOException ex) {
			throw new UncheckedIOException(ex);
		}
	}

	Response logIn(String email, String password) {
		get("/api/me");
		return post("/api/auth/login", Map.of("email", email, "password", password));
	}

	/** The address {@link #signUp} uses. */
	public String email() {
		return email;
	}

	public String userId() {
		return userId;
	}

	public String cookie(String name) {
		return cookies.getCookieStore()
			.getCookies()
			.stream()
			.filter(c -> c.getName().equals(name))
			.map(HttpCookie::getValue)
			.findFirst()
			.orElse(null);
	}

	public String createBoard(String title) {
		return post("/api/boards", Map.of("title", title)).text("id");
	}

	public Response get(String path) {
		return send("GET", path, null);
	}

	public Response post(String path, Object body) {
		return send("POST", path, body);
	}

	public Response patch(String path, Object body) {
		return send("PATCH", path, body);
	}

	public Response put(String path, Object body) {
		return send("PUT", path, body);
	}

	public Response delete(String path) {
		return send("DELETE", path, null);
	}

	private Response send(String method, String path, Object body) {
		var request = HttpRequest.newBuilder(URI.create(baseUrl + path));
		var csrf = cookie("XSRF-TOKEN");
		if (csrf != null) {
			request.header("X-XSRF-TOKEN", csrf);
		}
		if (body == null) {
			request.method(method, HttpRequest.BodyPublishers.noBody());
		}
		else {
			request.header("Content-Type", "application/json");
			request.method(method, HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body)));
		}
		try {
			var response = http.send(request.build(), HttpResponse.BodyHandlers.ofString());
			var json = response.body().isEmpty() ? null : JSON.readTree(response.body());
			return new Response(response.statusCode(), json, response.headers());
		}
		catch (IOException ex) {
			throw new UncheckedIOException(ex);
		}
		catch (InterruptedException ex) {
			throw new IllegalStateException(ex);
		}
	}
}
