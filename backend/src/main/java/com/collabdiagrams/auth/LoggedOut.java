package com.collabdiagrams.auth;

import java.util.UUID;

/** Someone's account was deleted or got a new way to log in, so every connection from an earlier login has to end. */
public record LoggedOut(UUID userId) {
}
