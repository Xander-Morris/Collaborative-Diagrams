package com.collabdiagrams.sync;

import java.io.IOException;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;

import com.collabdiagrams.board.Role;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

/**
 * A client's WebSocket. Messages wait in a bounded queue for this connection's own writer thread, so the room never
 * waits on a slow network. A client that falls too far behind is cut off and catches up when it reconnects.
 */
final class Connection implements Subscriber {

	private static final int MAX_QUEUED = 1024;

	/** With more than this waiting, the client is behind and gets only what it needs. */
	private static final int KEEPING_UP = 64;

	private static final CloseStatus TOO_SLOW = new CloseStatus(1013, "Too slow");

	private final WebSocketSession session;

	private final UUID boardId;

	private final UUID userId;

	private final int loginVersion;

	private final Room room;

	private final BlockingQueue<String> outbound = new ArrayBlockingQueue<>(MAX_QUEUED);

	private final Thread writer;

	private volatile Role role;

	Connection(WebSocketSession session, Tickets.Ticket ticket, Room room) {
		this.session = session;
		this.boardId = ticket.boardId();
		this.userId = ticket.userId();
		this.loginVersion = ticket.loginVersion();
		this.room = room;
		this.writer = Thread.ofVirtual().name("socket-writer").start(this::write);
	}

	UUID boardId() {
		return boardId;
	}

	Room room() {
		return room;
	}

	@Override
	public UUID userId() {
		return userId;
	}

	@Override
	public int loginVersion() {
		return loginVersion;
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
		if (!outbound.offer(message)) {
			close(TOO_SLOW);
		}
	}

	@Override
	public void sendIfKeepingUp(String message) {
		if (outbound.size() < KEEPING_UP) {
			send(message);
		}
	}

	@Override
	public void close(CloseStatus status) {
		// Closing can block on the network too.
		Thread.startVirtualThread(() -> {
			writer.interrupt();
			SyncHandler.close(session, status);
		});
	}

	void stopWriter() {
		writer.interrupt();
	}

	private void write() {
		try {
			while (true) {
				session.sendMessage(new TextMessage(outbound.take()));
			}
		}
		catch (InterruptedException ex) {
			// Closed.
		}
		catch (IOException | IllegalStateException ex) {
			SyncHandler.close(session, CloseStatus.SESSION_NOT_RELIABLE);
		}
	}
}
