package com.collabdiagrams.board;

import java.util.Locale;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;

/** What someone may do on a board, weakest first so roles can be compared. */
public enum Role {

	VIEWER, EDITOR, OWNER;

	public boolean atLeast(Role other) {
		return compareTo(other) >= 0;
	}

	@JsonValue
	public String value() {
		return name().toLowerCase(Locale.ROOT);
	}

	@JsonCreator
	public static Role of(String value) {
		return valueOf(value.toUpperCase(Locale.ROOT));
	}
}
