package com.collabdiagrams.sync;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;

import com.collabdiagrams.auth.LoggedOut;
import com.collabdiagrams.board.BoardService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import tools.jackson.core.json.JsonWriteFeature;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectWriter;
import tools.jackson.databind.json.JsonMapper;

/**
 * Tells the other servers what happens here, through Postgres NOTIFY. {@link PeerListener} is the receiving end.
 * <p>
 * Transactions that notify commit one at a time across the whole database. So operations are announced after they
 * commit rather than as part of it, by a single thread that sends everything waiting as one batch.
 */
@Component
class Peers implements DisposableBean {

	static final String CHANNEL = "board_peers";

	/** Postgres allows just under 8000 bytes in one notification. */
	private static final int MAX_PART = 7900;

	private static final int MAX_BATCH = 500;

	private static final int MAX_QUEUED = 10_000;

	private static final Logger logger = LoggerFactory.getLogger(Peers.class);

	private final UUID server = UUID.randomUUID();

	private final BlockingQueue<PeerMessage> outbound = new LinkedBlockingQueue<>(MAX_QUEUED);

	private final JdbcClient jdbc;

	/** Writes only ASCII, so that characters and bytes are the same when splitting. */
	private final ObjectWriter writer;

	private final Duration interval;

	private final Thread sender;

	Peers(JdbcClient jdbc, JsonMapper json, @Value("${app.peer-interval}") Duration interval) {
		this.jdbc = jdbc;
		this.writer = json.writerFor(new TypeReference<Collection<PeerMessage>>() {
		}).with(JsonWriteFeature.ESCAPE_NON_ASCII);
		this.interval = interval;
		this.sender = Thread.ofVirtual().name("peer-sender").start(this::sendQueued);
	}

	/** This server's name among the others, new each time it starts. */
	UUID server() {
		return server;
	}

	/** How often servers check in with each other, which is what makes up for lost messages. */
	Duration interval() {
		return interval;
	}

	/** Never waits. When the database can't keep up, messages are dropped and the next check-in makes up for them. */
	void publish(PeerMessage message) {
		outbound.offer(message);
	}

	/** Runs inside the transaction that changes access, so that this message can't be lost if the server stops. */
	@EventListener
	void onAccessChanged(BoardService.AccessChanged event) {
		send(List.of(new PeerMessage.Access(event.boardId())));
	}

	/** Also runs inside the transaction. */
	@EventListener
	void onDetailsChanged(BoardService.DetailsChanged event) {
		send(List.of(new PeerMessage.Details(event.boardId())));
	}

	/** Also runs inside the transaction. */
	@EventListener
	void onLoggedOut(LoggedOut event) {
		send(List.of(new PeerMessage.LoggedOut(event.userId())));
	}

	private void sendQueued() {
		try {
			while (true) {
				// A set, because one mention of a repeated message is enough.
				var batch = new LinkedHashSet<PeerMessage>();
				batch.add(outbound.take());
				outbound.drainTo(batch, MAX_BATCH);
				try {
					send(batch);
				}
				catch (RuntimeException ex) {
					logger.warn("Could not tell other servers about {} changes", batch.size(), ex);
				}
			}
		}
		catch (InterruptedException ex) {
			// Shutting down.
		}
	}

	private void send(Collection<PeerMessage> batch) {
		var text = writer.writeValueAsString(batch);
		var parts = new ArrayList<String>();
		for (int start = 0; start < text.length(); start += MAX_PART) {
			var end = Math.min(text.length(), start + MAX_PART);
			// Numbered because Postgres drops repeated text within a transaction.
			parts.add(new Part(server, parts.size(), end == text.length(), text.substring(start, end)).encode());
		}
		jdbc.sql("SELECT pg_notify(?, part) FROM unnest(?::text[]) AS part")
			.param(CHANNEL)
			.param(parts.toArray(String[]::new))
			.query((_, _) -> true)
			.list();
	}

	/** A piece of a batch. The pieces of one batch always arrive together and in order. */
	record Part(UUID server, int index, boolean last, String text) {

		String encode() {
			return server + " " + index + " " + last + " " + text;
		}

		static Part decode(String encoded) {
			var fields = encoded.split(" ", 4);
			return new Part(UUID.fromString(fields[0]), Integer.parseInt(fields[1]), Boolean.parseBoolean(fields[2]),
					fields[3]);
		}
	}

	@Override
	public void destroy() {
		sender.interrupt();
	}
}
