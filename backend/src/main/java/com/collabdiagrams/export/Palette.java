package com.collabdiagrams.export;

import java.awt.Color;
import java.util.Map;

/** The colours of the canvas in light mode. The same as {@code canvas.css} and {@code index.css} in the frontend. */
record Palette(Color fill, Color line, Color text) {

	static final Color HEADING = Color.decode("#17181c");

	static final Color MUTED = Color.decode("#696b76");

	static final Color PAGE = Color.WHITE;

	private static final Palette PLAIN = new Palette(Color.WHITE, MUTED, HEADING);

	private static final Map<String, Palette> COLORS = Map.of(
			"red", of("#fde3e3", "#d13438", "#b3262b"),
			"orange", of("#ffe6d1", "#d2660f", "#a34a05"),
			"yellow", of("#fdf0a6", "#b08a00", "#7d6100"),
			"green", of("#d9f2dd", "#2f8f46", "#22713a"),
			"teal", of("#d2f1ee", "#148a83", "#0c6e68"),
			"blue", of("#dee8fe", "#3e63dd", "#2f50c0"),
			"purple", of("#ebe1fb", "#7c4fd0", "#6639b9"),
			"pink", of("#fbdfee", "#c93a86", "#a32568"));

	private static Palette of(String fill, String line, String text) {
		return new Palette(Color.decode(fill), Color.decode(line), Color.decode(text));
	}

	/** A colour this version doesn't know looks plain. */
	static Palette of(String color) {
		return COLORS.getOrDefault(color, PLAIN);
	}
}
