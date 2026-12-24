package com.collabdiagrams.sync;

import java.sql.Connection;
import java.sql.SQLException;
import java.time.Duration;
import java.util.List;

import javax.sql.DataSource;

import org.postgresql.PGConnection;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.stereotype.Component;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * Passes what other servers say to the rooms here. Holds one database connection while any board is open, and none
 * otherwise, so that a scale-to-zero database can go idle.
 */
@Component
class PeerListener implements DisposableBean {

	private static final Duration RETRY = Duration.ofSeconds(1);

	/** Notices a connection that died silently, since waiting for notifications has its own shorter limit. */
	private static final int NETWORK_TIMEOUT_MS = 30_000;

	private static final Logger logger = LoggerFactory.getLogger(PeerListener.class);

	private final DataSource database;

	private final RoomManager rooms;

	private final Peers peers;

	private final JsonMapper json;

	private final Thread thread;

	private final StringBuilder partial = new StringBuilder();

	private volatile boolean stopped;

	PeerListener(DataSource database, RoomManager rooms, Peers peers, JsonMapper json) {
		this.database = database;
		this.rooms = rooms;
		this.peers = peers;
		this.json = json;
		this.thread = Thread.ofVirtual().name("peer-listener").start(this::run);
	}

	private void run() {
		try {
			while (true) {
				rooms.awaitOpen();
				try (var connection = database.getConnection()) {
					listen(connection);
				}
				catch (SQLException ex) {
					if (stopped) {
						return;
					}
					logger.warn("Stopped hearing from other servers, trying again", ex);
					Thread.sleep(RETRY);
				}
			}
		}
		catch (InterruptedException ex) {
			// Shutting down.
		}
	}

	private void listen(Connection connection) throws SQLException {
		connection.setNetworkTimeout(Runnable::run, NETWORK_TIMEOUT_MS);
		var notifications = connection.unwrap(PGConnection.class);
		try (var statement = connection.createStatement()) {
			statement.execute("LISTEN " + Peers.CHANNEL);
			// Whatever was said before now was missed.
			rooms.forEach(Room::rejoinPeers);
			while (rooms.anyOpen()) {
				receive(notifications);
				// Already listening, so this only checks that the connection still works.
				statement.execute("LISTEN " + Peers.CHANNEL);
				rooms.forEach(Room::checkIn);
			}
			statement.execute("UNLISTEN *");
		}
	}

	/** Handles notifications as they arrive, until it is time to check in. */
	private void receive(PGConnection connection) throws SQLException {
		var end = System.nanoTime() + peers.interval().toNanos();
		long left;
		while ((left = Duration.ofNanos(end - System.nanoTime()).toMillis()) > 0) {
			for (var notification : connection.getNotifications((int) left)) {
				try {
					receive(Peers.Part.decode(notification.getParameter()));
				}
				catch (RuntimeException ex) {
					// Perhaps from a newer version, during a deploy.
					logger.warn("Ignored a message from another server", ex);
				}
			}
		}
	}

	private void receive(Peers.Part part) {
		if (part.server().equals(peers.server())) {
			return;
		}
		if (part.index() == 0) {
			partial.setLength(0);
		}
		partial.append(part.text());
		if (part.last()) {
			json.readValue(partial.toString(), new TypeReference<List<PeerMessage>>() {
			}).forEach(message -> rooms.with(message.board(), room -> room.hear(message)));
		}
	}

	@Override
	public void destroy() {
		stopped = true;
		thread.interrupt();
	}
}
