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
import java.util.concurrent.ThreadLocalRandom;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Behaves like the browser app: keeps cookies and echoes the CSRF cookie in a header. */
public class TestClient {

	/** Where the server under test puts its email. Starts with ".." like the default, which once stopped it starting. */
	static final Path MAIL = Path.of("..", "backend", "target", "mail");

	private static final JsonMapper JSON = JsonMapper.shared();

	private final CookieManager cookies = new CookieManager();

	private final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies).build();

	private final String baseUrl;

	private String userId;

	/** What a proxy would say about where this browser is. Its own, so that tests don't use up each other's limits. */
	private String forwardedFor = randomAddress();

	private final String email = UUID.randomUUID() + "@example.com";

	TestClient(int port) {
		this.baseUrl = "http://localhost:" + port;
	}

	static String randomAddress() {
		var random = ThreadLocalRandom.current();
		return "2001:db8::%x:%x:%x".formatted(random.nextInt(1, 0x10000), random.nextInt(1, 0x10000),
				random.nextInt(1, 0x10000));
	}

	TestClient forwardedFor(String addresses) {
		forwardedFor = addresses;
		return this;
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

	public void signUp(String name) {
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
			return text.replaceAll("(?s).*code is (\\d+).*", "$1");
		}
		catch (IOException ex) {
			throw new UncheckedIOException(ex);
		}
	}

	public Response startReset(String email) {
		get("/api/me"); // Picks up the CSRF cookie.
		return post("/api/auth/reset", Map.of("email", email));
	}

	Response finishReset(String resetId, String code, String password) {
		return post("/api/auth/reset/verify", Map.of("id", resetId, "code", code, "password", password));
	}

	/** Resets the password of this person's account with an emailed code, which logs in here and nowhere else. */
	public void resetPassword() {
		var id = startReset(email).text("id");
		if (finishReset(id, emailedCode(email), "new password").status() != 200) {
			throw new IllegalStateException("The password was not reset");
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

	/** Gets something that isn't JSON. */
	public HttpResponse<byte[]> download(String path) {
		return receive(HttpRequest.newBuilder(URI.create(baseUrl + path)).build());
	}

	private HttpResponse<byte[]> receive(HttpRequest request) {
		try {
			return http.send(request, HttpResponse.BodyHandlers.ofByteArray());
		}
		catch (IOException ex) {
			throw new UncheckedIOException(ex);
		}
		catch (InterruptedException ex) {
			throw new IllegalStateException(ex);
		}
	}

	/** Asks for part of a file, as browsers do for videos. */
	public HttpResponse<byte[]> download(String path, String range) {
		return receive(HttpRequest.newBuilder(URI.create(baseUrl + path)).header("Range", range).build());
	}

	/** Sends a file as it is. */
	public Response upload(String path, byte[] file) {
		var response = receive(HttpRequest.newBuilder(URI.create(baseUrl + path))
			.header("X-XSRF-TOKEN", cookie("XSRF-TOKEN"))
			.header("Content-Type", "application/octet-stream")
			.POST(HttpRequest.BodyPublishers.ofByteArray(file))
			.build());
		return new Response(response.statusCode(), JSON.readTree(response.body()), response.headers());
	}

	private Response send(String method, String path, Object body) {
		var request = HttpRequest.newBuilder(URI.create(baseUrl + path));
		request.header("X-Forwarded-For", forwardedFor);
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
