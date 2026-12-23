package com.collabdiagrams.auth;

import java.util.UUID;

/**
 * A guest signed up or logged in, so what they made should now belong to their account. Signing up keeps the guest's id,
 * so then both ids are the same. Published inside the transaction.
 */
public record GuestSignedIn(UUID guestId, UUID userId) {
}
