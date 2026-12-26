package com.collabdiagrams.export;

import java.util.Locale;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;
import org.springframework.http.MediaType;

/** The kinds of file a board can be exported to. */
enum Format {

	PNG(MediaType.IMAGE_PNG), SVG(MediaType.valueOf("image/svg+xml")), PDF(MediaType.APPLICATION_PDF);

	private final MediaType mediaType;

	Format(MediaType mediaType) {
		this.mediaType = mediaType;
	}

	MediaType mediaType() {
		return mediaType;
	}

	/** Also the file extension. */
	@JsonValue
	String value() {
		return name().toLowerCase(Locale.ROOT);
	}

	@JsonCreator
	static Format of(String value) {
		return valueOf(value.toUpperCase(Locale.ROOT));
	}
}
