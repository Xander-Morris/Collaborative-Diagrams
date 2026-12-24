package com.collabdiagrams.sync;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.util.Base64;
import java.util.Optional;
import java.util.UUID;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Short-lived signed passes for opening a WebSocket. In production the socket goes to a different site than the page,
 * so the session cookie isn't sent with it.
 */
@Component
class Tickets {

	static final Duration LIFETIME = Duration.ofSeconds(30);

	/** @param loginVersion of the login it was issued to, which may have ended since */
	record Ticket(UUID boardId, UUID userId, int loginVersion) {
	}

	/** Reset by every use, and shared, so {@link #sign} takes turns. */
	private final Mac mac;

	private final Clock clock;

	@Autowired
	Tickets(@Value("${app.ticket-secret}") String secret) throws GeneralSecurityException {
		this(secret, Clock.systemUTC());
	}

	Tickets(String secret, Clock clock) throws GeneralSecurityException {
		var bytes = secret.getBytes(StandardCharsets.UTF_8);
		if (bytes.length == 0) {
			bytes = new byte[32];
			new SecureRandom().nextBytes(bytes);
		}
		this.mac = Mac.getInstance("HmacSHA256");
		mac.init(new SecretKeySpec(bytes, "HmacSHA256"));
		this.clock = clock;
	}

	String issue(UUID boardId, UUID userId, int loginVersion) {
		var payload = boardId + "." + userId + "." + loginVersion + "." + clock.instant().plus(LIFETIME).getEpochSecond();
		return payload + "." + sign(payload);
	}

	/** Empty when the ticket is forged, malformed, or expired. */
	Optional<Ticket> verify(String ticket) {
		var end = ticket.lastIndexOf('.');
		if (end < 0) {
			return Optional.empty();
		}
		var payload = ticket.substring(0, end);
		var given = ticket.substring(end + 1).getBytes(StandardCharsets.UTF_8);
		if (!MessageDigest.isEqual(sign(payload).getBytes(StandardCharsets.UTF_8), given)) {
			return Optional.empty();
		}
		var parts = payload.split("\\.");
		if (clock.instant().getEpochSecond() > Long.parseLong(parts[3])) {
			return Optional.empty();
		}
		return Optional.of(new Ticket(UUID.fromString(parts[0]), UUID.fromString(parts[1]), Integer.parseInt(parts[2])));
	}

	private synchronized String sign(String payload) {
		return Base64.getUrlEncoder()
			.withoutPadding()
			.encodeToString(mac.doFinal(payload.getBytes(StandardCharsets.UTF_8)));
	}
}
