package com.collabdiagrams.sync;

import java.io.IOException;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;

/** How a connection copes with a bad network. */
class ConnectionTest {

	private static final int WAIT_MS = 5000;

	private final WebSocketSession session = mock(WebSocketSession.class);

	private final CountDownLatch network = new CountDownLatch(1);

	private final Connection connection = new Connection(session,
			new Tickets.Ticket(UUID.randomUUID(), UUID.randomUUID(), 0), null);

	@AfterEach
	void stop() {
		network.countDown();
		connection.stopWriter();
	}

	/** Leaves the writer stuck on a message, as when the other end has stopped reading. */
	private void stall() throws Exception {
		doAnswer(_ -> {
			network.await();
			return null;
		}).when(session).sendMessage(any());
		connection.send("stuck");
		verify(session, timeout(WAIT_MS)).sendMessage(any());
	}

	@Test
	void aClientThatFallsTooFarBehindIsCutOff() throws Exception {
		stall();
		for (int i = 0; i < 1024; i++) {
			connection.send("waiting");
		}
		verify(session, never()).close(any());
		connection.send("one too many");
		verify(session, timeout(WAIT_MS)).close(argThat(status -> status.getCode() == 1013));
	}

	@Test
	void pointersAreSkippedForAClientThatIsBehind() throws Exception {
		stall();
		connection.sendIfKeepingUp("pointer 1");
		for (int i = 0; i < 63; i++) {
			connection.send("edit");
		}
		connection.sendIfKeepingUp("pointer 2");
		connection.send("last");
		network.countDown();
		verify(session, timeout(WAIT_MS)).sendMessage(new TextMessage("last"));
		verify(session).sendMessage(new TextMessage("pointer 1"));
		verify(session, never()).sendMessage(new TextMessage("pointer 2"));
	}

	@Test
	void aFailedSendClosesTheConnection() throws Exception {
		doThrow(new IOException("reset")).when(session).sendMessage(any());
		// Closing a broken connection can fail as well.
		doThrow(new IOException("reset")).when(session).close(any());
		connection.send("hello");
		verify(session, timeout(WAIT_MS)).close(CloseStatus.SESSION_NOT_RELIABLE);
		assertThat(connection.role()).isNull();
	}
}
