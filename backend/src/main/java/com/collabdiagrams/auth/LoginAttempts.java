package com.collabdiagrams.auth;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Limits how many passwords can be guessed. Kept in the database so that every server shares the counts. */
@Repository
class LoginAttempts {

	/** Protects one account from many guesses, wherever they come from. */
	private static final int MAX_PER_EMAIL = 10;

	/** Protects many accounts from a few guesses each. Higher, because an office or school can share one address. */
	private static final int MAX_PER_ADDRESS = 50;

	private final JdbcClient jdbc;

	LoginAttempts(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/**
	 * Counts an attempt before its password is checked, so that guessing all at once doesn't help. Returns false when
	 * there have been too many.
	 */
	boolean start(String email, String address) {
		jdbc.sql("DELETE FROM login_attempts WHERE started_at < now() - interval '15 minutes'").update();
		// The address goes first, so that one that is out of guesses can't go on to lock people's emails.
		return count(addressSubject(address)) <= MAX_PER_ADDRESS && count(emailSubject(email)) <= MAX_PER_EMAIL;
	}

	/** Takes back an attempt that turned out to be the right password. */
	void succeeded(String email, String address) {
		uncount(addressSubject(address));
		uncount(emailSubject(email));
	}

	/** Ends the lock on an email whose owner has proven who they are. */
	void forget(String email) {
		jdbc.sql("DELETE FROM login_attempts WHERE subject = :subject").param("subject", emailSubject(email)).update();
	}

	private int count(String subject) {
		return jdbc.sql("""
				INSERT INTO login_attempts (subject, attempts) VALUES (:subject, 1)
				ON CONFLICT (subject) DO UPDATE SET attempts = login_attempts.attempts + 1
				RETURNING attempts
				""")
			.param("subject", subject)
			.query(Integer.class)
			.single();
	}

	private void uncount(String subject) {
		jdbc.sql("UPDATE login_attempts SET attempts = attempts - 1 WHERE subject = :subject AND attempts > 0")
			.param("subject", subject)
			.update();
	}

	private static String emailSubject(String email) {
		return "email:" + email;
	}

	private static String addressSubject(String address) {
		return "address:" + address;
	}
}
