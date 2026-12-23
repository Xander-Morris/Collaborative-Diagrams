package com.collabdiagrams.board;

import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.UUID;

import com.collabdiagrams.web.ApiException;

/** Position in a list ordered by {@code updated_at DESC, id DESC}. Opaque to clients. */
record BoardCursor(OffsetDateTime updatedAt, UUID id) {

	String encode() {
		return Base64.getUrlEncoder()
			.withoutPadding()
			.encodeToString((updatedAt + "|" + id).getBytes(StandardCharsets.UTF_8));
	}

	static BoardCursor decode(String value) {
		try {
			var parts = new String(Base64.getUrlDecoder().decode(value), StandardCharsets.UTF_8).split("\\|", 2);
			return new BoardCursor(OffsetDateTime.parse(parts[0]), UUID.fromString(parts[1]));
		}
		catch (RuntimeException ex) {
			throw ApiException.badRequest("Invalid cursor");
		}
	}
}
