package com.collabdiagrams.auth;

import java.util.UUID;

public record User(UUID id, String displayName, String color, boolean guest) {
}
