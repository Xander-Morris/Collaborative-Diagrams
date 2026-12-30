package com.collabdiagrams.sync;

import java.io.IOException;
import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import com.collabdiagrams.ratelimit.RateLimitingService;
import org.apache.tomcat.websocket.Constants;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.adapter.standard.StandardWebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Speaks the sync protocol. A client sends {@code hello} with a ticket, then {@code submit} for each operation,
 * {@code presence} as they point and drag, and {@code ping} to check the connection is alive. Replies are described in {@link Messages}.
 */
@Component
class SyncHandler extends TextWebSocketHandler {

	private static final String CONNECTION = "connection";

	private static final Duration HELLO_TIMEOUT = Duration.ofSeconds(10);

	/**
	 * How long the reason for closing may wait for a message that is still being sent. Tomcat's own 50 ms is often gone
	 * by the time it gets its turn, and then the client sees a dropped connection with no reason.
	 */
	private static final Duration CLOSE_TIMEOUT = Duration.ofSeconds(5);

	/** The ticket expired or was invalid. Clients fetch a new one and retry. */
	private static final CloseStatus UNAUTHORIZED = new CloseStatus(4401, "Invalid ticket");

	private final RoomManager rooms;

	private final Tickets tickets;

	private final Messages messages;

	private final JsonMapper json;

	private final RateLimitingService limits;

	private final Duration helloTimeout;

	@Autowired
	SyncHandler(RoomManager rooms, Tickets tickets, Messages messages, JsonMapper json, RateLimitingService limits) {
		this(rooms, tickets, messages, json, limits, HELLO_TIMEOUT);
	}

	SyncHandler(RoomManager rooms, Tickets tickets, Messages messages, JsonMapper json, RateLimitingService limits,
			Duration helloTimeout) {
		this.rooms = rooms;
		this.tickets = tickets;
		this.messages = messages;
		this.json = json;
		this.limits = limits;
		this.helloTimeout = helloTimeout;
	}

	@Override
	public void afterConnectionEstablished(WebSocketSession session) {
		if (session instanceof StandardWebSocketSession standard) {
			standard.getNativeSession()
				.getUserProperties()
				.put(Constants.ABNORMAL_SESSION_CLOSE_SEND_TIMEOUT_PROPERTY, CLOSE_TIMEOUT.toMillis());
		}
		CompletableFuture.delayedExecutor(helloTimeout.toMillis(), TimeUnit.MILLISECONDS, Thread::startVirtualThread)
			.execute(() -> {
				if (session.isOpen() && connection(session) == null) {
					close(session, UNAUTHORIZED);
				}
			});
	}

	@Override
	protected void handleTextMessage(WebSocketSession session, TextMessage text) {
		try {
			var message = json.readTree(text.getPayload());
			var connection = connection(session);
			var type = message.path("type").stringValue("");
			if (connection == null && type.equals("hello")) {
				hello(session, message);
			}
			else if (connection != null && type.equals("submit")) {
				submit(connection, message);
			}
			else if (connection != null && type.equals("presence")) {
				connection.room().presence(connection, Presence.parse(message));
			}
			else if (connection != null && type.equals("ping")) {
				connection.send(Messages.PONG);
			}
			else {
				close(session, CloseStatus.POLICY_VIOLATION);
			}
		}
		catch (JacksonException | IllegalArgumentException ex) {
			close(session, CloseStatus.BAD_DATA);
		}
	}

	private void hello(WebSocketSession session, JsonNode message) {
		var ticket = tickets.verify(message.path("ticket").stringValue(""));
		if (ticket.isEmpty()) {
			close(session, UNAUTHORIZED);
			return;
		}
		var lastSeq = message.path("lastSeq").isIntegralNumber() ? message.get("lastSeq").longValue() : null;
		var connection = new Connection(session, ticket.get(), rooms.acquire(ticket.get().boardId()));
		session.getAttributes().put(CONNECTION, connection);
		connection.room().join(connection, lastSeq);
		if (!session.isOpen()) {
			// Closed while we were setting up, so the close callback may have found nothing to release.
			afterConnectionClosed(session, CloseStatus.NO_CLOSE_FRAME);
		}
	}

	private void submit(Connection connection, JsonNode message) {
		// Holds up only this connection, whose next message isn't read until this returns. Refusing the edit instead
		// would lose it, and coming back online sends many at once.
		limits.awaitEdit(connection.userId());
		var opId = UUID.fromString(message.path("opId").stringValue(""));
		try {
			connection.room().submit(connection, opId, Change.parse(message.path("changes")));
		}
		catch (OpRejected rejection) {
			connection.send(messages.rejected(opId, rejection));
		}
	}

	@Override
	public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
		if (session.getAttributes().remove(CONNECTION) instanceof Connection connection) {
			connection.stopWriter();
			connection.room().leave(connection);
			rooms.release(connection.boardId());
		}
	}

	private static Connection connection(WebSocketSession session) {
		return (Connection) session.getAttributes().get(CONNECTION);
	}

	static void close(WebSocketSession session, CloseStatus status) {
		try {
			session.close(status);
		}
		catch (IOException | IllegalStateException ex) {
			// Already gone.
		}
	}
}
