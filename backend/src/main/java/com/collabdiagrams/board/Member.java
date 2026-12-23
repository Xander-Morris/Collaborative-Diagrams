package com.collabdiagrams.board;

import java.util.UUID;

public record Member(UUID userId, String displayName, String color, Role role) {
}
