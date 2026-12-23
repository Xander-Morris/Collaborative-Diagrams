package com.collabdiagrams.board;

import java.time.OffsetDateTime;
import java.util.UUID;

/** A board as one user sees it: {@code role} is that user's effective role. */
public record Board(UUID id, String title, LinkAccess linkAccess, Role role, OffsetDateTime createdAt,
		OffsetDateTime updatedAt, OffsetDateTime expiresAt) {
}
