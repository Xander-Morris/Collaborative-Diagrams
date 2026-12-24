package com.collabdiagrams.sync;

import java.sql.Connection;
import java.sql.SQLException;
import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import javax.sql.DataSource;

import com.collabdiagrams.IntegrationTest;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** When a server holds a database connection to listen on. {@link PeersTest} covers what it hears. */
class PeerListenerTest extends IntegrationTest {

	@Autowired
	private DataSource database;

	@Autowired
	private JdbcClient jdbc;

	@Autowired
	private OperationLog log;

	@Autowired
	private Snapshots snapshots;

	private final UUID board = UUID.randomUUID();

	/** Every connection the listener has asked for. */
	private final BlockingQueue<Connection> lent = new LinkedBlockingQueue<>();

	private Peers peers;

	private RoomManager rooms;

	private PeerListener listener;

	@BeforeEach
	void startAServerWithNoBoardsOpen() throws SQLException {
		var tracked = mock(DataSource.class);
		when(tracked.getConnection()).thenAnswer(_ -> {
			var connection = database.getConnection();
			lent.add(connection);
			return connection;
		});
		peers = new Peers(jdbc, JsonMapper.shared(), Duration.ofMillis(100));
		rooms = new RoomManager(null, null, log, snapshots, null, null, peers);
		listener = new PeerListener(tracked, rooms, peers, JsonMapper.shared());
	}

	@AfterEach
	void stop() {
		listener.destroy();
		peers.destroy();
	}

	private Connection nextConnection() throws InterruptedException {
		var connection = lent.poll(10, TimeUnit.SECONDS);
		assertThat(connection).isNotNull();
		return connection;
	}

	private static void awaitClosed(Connection connection) throws Exception {
		for (int tries = 0; tries < 200 && !connection.isClosed(); tries++) {
			Thread.sleep(50);
		}
		assertThat(connection.isClosed()).isTrue();
	}

	@Test
	void holdsAConnectionOnlyWhileABoardIsOpen() throws Exception {
		assertThat(lent.poll(300, TimeUnit.MILLISECONDS)).isNull();
		rooms.acquire(board);
		var first = nextConnection();
		rooms.release(board);
		awaitClosed(first);
		assertThat(lent.poll(300, TimeUnit.MILLISECONDS)).isNull();

		rooms.acquire(board);
		nextConnection();
		rooms.release(board);
	}

	@Test
	void stoppingWhileIdleEndsTheWait() throws Exception {
		Thread.sleep(100); // Now waiting for a board to open.
		listener.destroy();
		Thread.sleep(100);
		rooms.acquire(board);
		assertThat(lent.poll(300, TimeUnit.MILLISECONDS)).isNull();
		rooms.release(board);
	}

	@Test
	void stoppingLetsGoOfTheConnection() throws Exception {
		rooms.acquire(board);
		var connection = nextConnection();
		Thread.sleep(250); // Now waiting for notifications.
		listener.destroy();
		awaitClosed(connection);
		assertThat(lent.poll(1500, TimeUnit.MILLISECONDS)).as("reconnecting").isNull();
		rooms.release(board);
	}
}
