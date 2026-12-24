package com.collabdiagrams.auth;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** The limits on emailed codes. Each kind of code has a table, with a row for each one sent in the last hour. */
@Repository
class CodeLimits {

	/** Wrong guesses before a code stops working. */
	static final int MAX_ATTEMPTS = 5;

	/** Limits both how much mail a stranger can cause and how many codes they can guess. */
	private static final int MAX_PER_EMAIL_PER_HOUR = 5;

	/**
	 * Stops one visitor from sending mail to many strangers. Codes that were used are deleted and so don't count, which
	 * lets an office or school share an address.
	 */
	private static final int MAX_PER_ADDRESS_PER_HOUR = 20;

	private final JdbcClient jdbc;

	CodeLimits(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/**
	 * Whether another code may be sent. Needs the transaction that saves it, because requests with the same email or
	 * address take turns until that ends. Otherwise they could all pass the count at once.
	 */
	@Transactional(propagation = Propagation.MANDATORY)
	boolean allow(String table, String email, String networkAddress) {
		jdbc.sql("DELETE FROM " + table + " WHERE created_at < now() - interval '1 hour'").update();
		// Always the email first, so that two requests can't each wait for the other.
		return recent(table, "email", email) < MAX_PER_EMAIL_PER_HOUR
				&& recent(table, "network_address", networkAddress) < MAX_PER_ADDRESS_PER_HOUR;
	}

	private int recent(String table, String column, String value) {
		jdbc.sql("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))")
			.param("key", table + "." + column + ":" + value)
			.query((_, _) -> true)
			.single();
		return jdbc.sql("SELECT count(*) FROM " + table + " WHERE " + column + " = :value")
			.param("value", value)
			.query(Integer.class)
			.single();
	}
}
