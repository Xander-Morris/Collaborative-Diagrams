package com.collabdiagrams.auth;

import java.util.UUID;

/** {@code email} is null for guests. */
public record User(UUID id, String displayName, String color, String email, boolean guest) {
}
