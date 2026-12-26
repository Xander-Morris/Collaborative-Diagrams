package com.collabdiagrams.media;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Optional;
import java.util.regex.Pattern;

/** The files a board can show. Every current browser plays them, and none can hold a script. */
enum MediaType {

	PNG("image/png", "\\x89PNG.*"), JPEG("image/jpeg", "\\xFF\\xD8\\xFF.*"), GIF("image/gif", "GIF8.*"),
	WEBP("image/webp", "RIFF.{4}WEBP"), MP4("video/mp4", ".{4}ftyp(iso|mp4|avc1|M4V|MSNV|dash).*"),
	WEBM("video/webm", "\\x1A\\x45\\xDF\\xA3.*");

	private static final int START = 12;

	private final String value;

	private final Pattern start;

	MediaType(String value, String start) {
		this.value = value;
		this.start = Pattern.compile(start, Pattern.DOTALL);
	}

	String value() {
		return value;
	}

	/** Goes by how the file starts, because what the browser says about it could be made up. */
	static Optional<MediaType> of(byte[] file) {
		var start = new String(file, 0, Math.min(START, file.length), StandardCharsets.ISO_8859_1);
		return Arrays.stream(values()).filter(type -> type.start.matcher(start).matches()).findFirst();
	}
}
