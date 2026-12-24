package com.collabdiagrams.sync;

import java.security.GeneralSecurityException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class TicketsTest {

	private static final Instant NOW = Instant.parse("2026-12-22T12:00:00Z");

	private final UUID board = UUID.randomUUID();

	private final UUID user = UUID.randomUUID();

	private static Tickets at(String secret, Instant time) throws GeneralSecurityException {
		return new Tickets(secret, Clock.fixed(time, ZoneOffset.UTC));
	}

	@Test
	void validUntilItExpires() throws GeneralSecurityException {
		var ticket = at("key", NOW).issue(board, user, 3);
		assertThat(at("key", NOW.plus(Tickets.LIFETIME)).verify(ticket)).contains(new Tickets.Ticket(board, user, 3));
		assertThat(at("key", NOW.plus(Tickets.LIFETIME).plusSeconds(1)).verify(ticket)).isEmpty();
	}

	@Test
	void rejectsForgeries() throws GeneralSecurityException {
		var tickets = at("key", NOW);
		var ticket = tickets.issue(board, user, 3);
		assertThat(at("other", NOW).verify(ticket)).isEmpty();
		assertThat(tickets.verify(ticket.replace(board.toString(), UUID.randomUUID().toString()))).isEmpty();
		assertThat(tickets.verify("")).isEmpty();
		assertThat(tickets.verify("a.b.c.d")).isEmpty();
	}

	@Test
	void withoutASecretEachServerSignsWithItsOwnKey() throws GeneralSecurityException {
		var tickets = at("", NOW);
		var ticket = tickets.issue(board, user, 3);
		assertThat(tickets.verify(ticket)).isPresent();
		assertThat(at("", NOW).verify(ticket)).isEmpty();
	}
}
