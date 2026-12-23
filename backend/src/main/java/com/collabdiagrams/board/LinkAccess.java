package com.collabdiagrams.board;

import java.util.Locale;
import java.util.Optional;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;

/** What anyone holding the board's link may do. */
public enum LinkAccess {

	NONE, VIEWER, EDITOR;

	public Optional<Role> role() {
		return switch (this) {
			case NONE -> Optional.empty();
			case VIEWER -> Optional.of(Role.VIEWER);
			case EDITOR -> Optional.of(Role.EDITOR);
		};
	}

	@JsonValue
	public String value() {
		return name().toLowerCase(Locale.ROOT);
	}

	@JsonCreator
	public static LinkAccess of(String value) {
		return valueOf(value.toUpperCase(Locale.ROOT));
	}
}
