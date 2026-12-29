package com.collabdiagrams.export;

import java.awt.Color;
import java.util.Map;

/**
 * The colours of the canvas in light mode. The same as {@code shape-colors.css} and {@code index.css} in the frontend.
 * {@code highlight} is null for a plain one.
 */
record Palette(Color fill, Color line, Color text, Color highlight) {

	static final Color HEADING = Color.decode("#17181c");

	static final Color MUTED = Color.decode("#696b76");

	static final Color PAGE = Color.WHITE;

	/** Stands in for a video, or a picture that can't be drawn. */
	static final Color MISSING = Color.decode("#ececef");

	private static final Palette PLAIN = new Palette(Color.WHITE, MUTED, HEADING, null);

	private static final Map<String, Palette> COLORS = Map.of(
			"red", of("#fde3e3", "#d13438", "#b3262b", "#f9a8a8"),
			"orange", of("#ffe6d1", "#d2660f", "#a34a05", "#ffbf80"),
			"yellow", of("#fdf0a6", "#b08a00", "#7d6100", "#ffe14d"),
			"green", of("#d9f2dd", "#2f8f46", "#22713a", "#98dfa5"),
			"teal", of("#d2f1ee", "#148a83", "#0c6e68", "#84ded6"),
			"blue", of("#dee8fe", "#3e63dd", "#2f50c0", "#a9c1ff"),
			"purple", of("#ebe1fb", "#7c4fd0", "#6639b9", "#cdb3f7"),
			"pink", of("#fbdfee", "#c93a86", "#a32568", "#f7a9d0"));

	private static Palette of(String fill, String line, String text, String highlight) {
		return new Palette(Color.decode(fill), Color.decode(line), Color.decode(text),
				Color.decode(highlight));
	}

	/** A colour this version doesn't know looks plain. */
	static Palette of(String color) {
		return COLORS.getOrDefault(color, PLAIN);
	}
}
