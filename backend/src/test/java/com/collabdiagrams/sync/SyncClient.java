package com.collabdiagrams.sync;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import com.collabdiagrams.TestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** A raw protocol client. It has no retry or optimism, so tests see exactly what the server does. */
public final class SyncClient {

	private static final JsonMapper JSON = JsonMapper.shared();

	private static final HttpClient HTTP = HttpClient.newHttpClient();

	private final LinkedBlockingQueue<JsonNode> inbox = new LinkedBlockingQueue<>();

	/** Who is here and what they are doing. Separate, so tests about operations needn't expect it. */
	private final LinkedBlockingQueue<JsonNode> presence = new LinkedBlockingQueue<>();

	private final LinkedBlockingQueue<JsonNode> details = new LinkedBlockingQueue<>();

	private final CompletableFuture<Integer> closed = new CompletableFuture<>();

	private final WebSocket socket;

	private SyncClient(int port, String origin, boolean reading) {
		var builder = HTTP.newWebSocketBuilder();
		if (origin != null) {
			builder.header("Origin", origin);
		}
		this.socket = builder.buildAsync(URI.create("ws://localhost:" + port + "/ws"), new Listener(reading)).join();
	}

	static SyncClient connect(int port) {
		return new SyncClient(port, null, true);
	}

	static SyncClient connectFrom(int port, String origin) {
		return new SyncClient(port, origin, true);
	}

	/** Connects and says hello. The welcome message is still in the inbox. */
	public static SyncClient join(int port, TestClient user, String boardId, Long lastSeq) {
		return join(connect(port), user, boardId, lastSeq);
	}

	/** Joins like a client on a stalled network, which takes in nothing until {@link #startReading}. */
	static SyncClient joinWithoutReading(int port, TestClient user, String boardId) {
		return join(new SyncClient(port, null, false), user, boardId, null);
	}

	private static SyncClient join(SyncClient client, TestClient user, String boardId, Long lastSeq) {
		var ticket = user.post("/api/boards/" + boardId + "/ticket", null).text("ticket");
		client.send(lastSeq == null ? Map.of("type", "hello", "ticket", ticket)
				: Map.of("type", "hello", "ticket", ticket, "lastSeq", lastSeq));
		return client;
	}

	void startReading() {
		socket.request(1);
	}

	void send(Object message) {
		sendText(JSON.writeValueAsString(message));
	}

	void sendText(String text) {
		socket.sendText(text, true).join();
	}

	void submit(UUID opId, List<Map<String, Object>> changes) {
		send(Map.of("type", "submit", "opId", opId, "changes", changes));
	}

	public UUID submit(List<Map<String, Object>> changes) {
		var opId = UUID.randomUUID();
		submit(opId, changes);
		return opId;
	}

	JsonNode next() {
		return next(inbox);
	}

	/** The next {@code people} or {@code presence} message. */
	public JsonNode nextPresence() {
		return next(presence);
	}

	/** Waits to hear that the board's title, description, or sharing changed. */
	void awaitDetails() {
		next(details);
	}

	private JsonNode next(LinkedBlockingQueue<JsonNode> queue) {
		try {
			var message = queue.poll(10, TimeUnit.SECONDS);
			if (message == null) {
				throw new AssertionError("No message arrived. Close code: " + closed.getNow(null));
			}
			return message;
		}
		catch (InterruptedException ex) {
			throw new IllegalStateException(ex);
		}
	}

	public JsonNode next(String type) {
		var message = next();
		if (!message.get("type").stringValue().equals(type)) {
			throw new AssertionError("Expected " + type + " but got " + message);
		}
		return message;
	}

	int closeCode() {
		return closed.orTimeout(10, TimeUnit.SECONDS).join();
	}

	/** Drops the connection without a goodbye, like a lost network. */
	public void drop() {
		socket.abort();
	}

	private final class Listener implements WebSocket.Listener {

		private final StringBuilder partial = new StringBuilder();

		private final boolean reading;

		Listener(boolean reading) {
			this.reading = reading;
		}

		@Override
		public void onOpen(WebSocket webSocket) {
			if (reading) {
				webSocket.request(1);
			}
		}

		@Override
		public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
			partial.append(data);
			if (last) {
				var message = JSON.readTree(partial.toString());
				var type = message.get("type").stringValue();
				(switch (type) {
					case "people", "presence" -> presence;
					case "details" -> details;
					default -> inbox;
				}).add(message);
				partial.setLength(0);
			}
			webSocket.request(1);
			return null;
		}

		@Override
		public CompletionStage<?> onClose(WebSocket webSocket, int statusCode, String reason) {
			closed.complete(statusCode);
			return null;
		}

		@Override
		public void onError(WebSocket webSocket, Throwable error) {
			closed.complete(1006);
		}
	}
}
