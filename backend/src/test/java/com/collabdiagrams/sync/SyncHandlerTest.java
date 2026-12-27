package com.collabdiagrams.sync;

import java.time.Clock;
import java.time.Duration;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

import com.collabdiagrams.board.BoardRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Connections that end at awkward moments, which a real socket can't be made to do on cue. */
class SyncHandlerTest {

	private static final int WAIT_MS = 5000;

	private final JsonMapper json = JsonMapper.shared();

	private final RoomManager rooms = mock(RoomManager.class);

	private final Map<String, Object> attributes = new HashMap<>();

	private final WebSocketSession session = mock(WebSocketSession.class);

	private final UUID board = UUID.randomUUID();

	private Tickets tickets;

	private SyncHandler handler;

	@BeforeEach
	void setUp() throws Exception {
		tickets = new Tickets("key", Clock.systemUTC());
		handler = new SyncHandler(rooms, tickets, new Messages(json), json, null, Duration.ofMillis(1));
		when(session.getAttributes()).thenReturn(attributes);
		when(rooms.acquire(board))
			.thenReturn(new Room(board, mock(BoardRepository.class), null, null, null, null, new Messages(json), null));
	}

	private void hello() throws Exception {
		var hello = Map.of("type", "hello", "ticket", tickets.issue(board, UUID.randomUUID(), 0));
		handler.handleMessage(session, new TextMessage(json.writeValueAsString(hello)));
	}

	@Test
	void silentStrangersAreDisconnected() throws Exception {
		when(session.isOpen()).thenReturn(true);
		handler.afterConnectionEstablished(session);
		verify(session, timeout(WAIT_MS)).close(argThat(status -> status.getCode() == 4401));
	}

	@Test
	void thoseWhoSaidHelloAreNot() throws Exception {
		when(session.isOpen()).thenReturn(true);
		hello();
		var checked = mock(WebSocketSession.class);
		when(checked.isOpen()).thenReturn(true);
		when(checked.getAttributes()).thenReturn(attributes);
		handler.afterConnectionEstablished(checked);
		verify(checked, timeout(WAIT_MS)).getAttributes();
		verify(checked, never()).close(any());
	}

	@Test
	void someoneWhoAlreadyLeftIsNotClosedAgain() throws Exception {
		when(session.isOpen()).thenReturn(false);
		handler.afterConnectionEstablished(session);
		verify(session, timeout(WAIT_MS)).isOpen();
		verify(session, never()).close(any());
	}

	@Test
	void leavingDuringHelloStillReleasesTheRoom() throws Exception {
		when(session.isOpen()).thenReturn(false);
		hello();
		verify(rooms).release(board);
		assertThat(attributes).isEmpty();
	}
}
