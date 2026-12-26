package com.collabdiagrams;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.CookieManager;
import java.net.HttpCookie;
import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpHeaders;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.springframework.web.util.UriComponentsBuilder;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Behaves like the browser app: keeps cookies and echoes the CSRF cookie in a header. */
public class TestClient {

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

		String location() {
			return headers.firstValue("Location").orElseThrow();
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

	/** Signs up, or logs in to the account this person already has. */
	public void signUp(String name) {
		logIn("google", FakeLogin.google(email, email, name));
		userId = get("/api/me").text("id");
	}

	/** Uses the account {@link #signUp} made from this browser too. */
	void logInAs(TestClient person) {
		logIn("google", FakeLogin.google(person.email, person.email, "Ignored"));
	}

	/** Logs in with GitHub to an account that so far only used Google, which ends every other login. */
	public void linkGitHub() {
		logIn("github", FakeLogin.gitHub(email, email, "Ignored"));
	}

	/** Goes to Google or GitHub, agrees to share this profile, and comes back. Returns where that leads. */
	String logIn(String provider, Map<String, ?> profile) {
		return finishLogIn(provider, startLogIn(provider, ""), FakeLogin.code(profile));
	}

	/** Returns the state, which the provider hands back. */
	String startLogIn(String provider, String query) {
		var location = get("/api/auth/start/" + provider + query).location();
		if (!location.startsWith(FakeLogin.URL + "/" + provider + "/authorize?")) {
			throw new IllegalStateException("Sent to " + location);
		}
		var address = UriComponentsBuilder.fromUriString(location).build(true).getQueryParams();
		return URLDecoder.decode(address.getFirst("state"), StandardCharsets.UTF_8);
	}

	String finishLogIn(String provider, String state, String code) {
		return comeBack(provider, "?code=" + code + "&state=" + URLEncoder.encode(state, StandardCharsets.UTF_8));
	}

	String comeBack(String provider, String query) {
		return get("/api/auth/finish/" + provider + query).location().replace(baseUrl, "");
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
