package com.collabdiagrams.sync;

import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import com.collabdiagrams.board.Role;
import org.springframework.web.socket.CloseStatus;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Someone connected straight to a {@link Room}, with no network in between. */
final class RecordingSubscriber implements Subscriber {

	private final UUID userId;

	private final LinkedBlockingQueue<JsonNode> inbox = new LinkedBlockingQueue<>();

	private final CompletableFuture<CloseStatus> closed = new CompletableFuture<>();

	private volatile Role role;

	RecordingSubscriber(UUID userId) {
		this.userId = userId;
	}

	/** The next message of this type, skipping others. */
	JsonNode next(String type) throws InterruptedException {
		while (true) {
			var message = inbox.poll(10, TimeUnit.SECONDS);
			if (message == null) {
				throw new AssertionError("No " + type + " arrived");
			}
			if (message.get("type").stringValue().equals(type)) {
				return message;
			}
		}
	}

	CloseStatus closeStatus() {
		return closed.orTimeout(10, TimeUnit.SECONDS).join();
	}

	@Override
	public UUID userId() {
		return userId;
	}

	@Override
	public int loginVersion() {
		return 0;
	}

	@Override
	public Role role() {
		return role;
	}

	@Override
	public void role(Role role) {
		this.role = role;
	}

	@Override
	public void send(String message) {
		inbox.add(JsonMapper.shared().readTree(message));
	}

	@Override
	public void sendIfKeepingUp(String message) {
		send(message);
	}

	@Override
	public void close(CloseStatus status) {
		closed.complete(status);
	}
}
