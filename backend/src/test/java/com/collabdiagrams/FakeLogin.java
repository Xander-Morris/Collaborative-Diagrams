package com.collabdiagrams;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.Map;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import tools.jackson.databind.json.JsonMapper;

/**
 * Stands in for Google and GitHub. It remembers nothing: the code it would send back holds the whole profile, and so
 * does the token the server gets for that code.
 */
final class FakeLogin {

	static final String URL = start();

	private static final JsonMapper JSON = JsonMapper.shared();

	private FakeLogin() {
	}

	/** @param id theirs at Google, which stays the same when their email changes */
	static Map<String, Object> google(String id, String email, String name) {
		return Map.of("sub", id, "email", email, "email_verified", true, "name", name);
	}

	static Map<String, Object> gitHub(String id, String email, String name) {
		return Map.of("id", id, "login", "octocat", "name", name, "emails", List
			.of(gitHubEmail("other-" + email, false, true), gitHubEmail(email, true, true)));
	}

	static Map<String, Object> gitHubEmail(String email, boolean primary, boolean verified) {
		return Map.of("email", email, "primary", primary, "verified", verified);
	}

	/** What the provider sends back with someone who agreed to share this. */
	static String code(Map<String, ?> profile) {
		return Base64.getUrlEncoder().withoutPadding().encodeToString(JSON.writeValueAsBytes(profile));
	}

	private static String start() {
		try {
			var server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
			server.createContext("/token", FakeLogin::token);
			server.createContext("/google/user", exchange -> reply(exchange, 200, profile(exchange)));
			server.createContext("/github/user", exchange -> reply(exchange, 200, profile(exchange)));
			server.createContext("/github/user/emails", exchange -> {
				var emails = JSON.readTree(profile(exchange)).get("emails");
				reply(exchange, emails == null ? 500 : 200, JSON.writeValueAsBytes(emails));
			});
			server.start();
			return "http://localhost:" + server.getAddress().getPort();
		}
		catch (IOException ex) {
			throw new UncheckedIOException(ex);
		}
	}

	private static void token(HttpExchange exchange) throws IOException {
		var form = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
		var code = form.replaceAll("(?:.*&)?code=([^&]*).*", "$1");
		var token = Map.of("access_token", URLDecoder.decode(code, StandardCharsets.UTF_8), "token_type", "bearer");
		reply(exchange, 200, JSON.writeValueAsBytes(token));
	}

	private static byte[] profile(HttpExchange exchange) {
		var token = exchange.getRequestHeaders().getFirst("Authorization").substring("Bearer ".length());
		return Base64.getUrlDecoder().decode(token);
	}

	private static void reply(HttpExchange exchange, int status, byte[] json) throws IOException {
		exchange.getResponseHeaders().add("Content-Type", "application/json");
		exchange.sendResponseHeaders(status, json.length);
		try (var body = exchange.getResponseBody()) {
			body.write(json);
		}
	}
}
