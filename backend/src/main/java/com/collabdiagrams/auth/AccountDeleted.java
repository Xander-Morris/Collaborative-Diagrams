package com.collabdiagrams.auth;

import java.util.UUID;

/** Someone is deleting their account. Published inside the transaction that does it. */
public record AccountDeleted(UUID userId) {
}
