package com.collabdiagrams.auth;

import java.util.UUID;

/** Someone's password was reset or their account deleted, so every connection from an earlier login has to end. */
public record LoggedOut(UUID userId) {
}
