package com.collabdiagrams.export;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;

/**
 * Words with their looks, which a board stores apart as {@code label} and {@code format}. The same as
 * {@code richText.ts} in the frontend, which describes how a format is written.
 */
record RichText(List<Line> lines) {

	private static final int NORMAL_SIZE = 14;

	private static final int[] HEADING_SIZES = { 32, 28, 24, 20, 18, 16 };

	/** {@code size} is that of its ordinary text, which even an empty line is as tall as. */
	record Line(int size, List<Run> runs) {
	}

	record Run(String text, Style style) {
	}

	/** {@code font} may be one this version doesn't know. {@code color} and {@code highlight} may be null. */
	record Style(String font, int size, boolean bold, boolean italic, boolean underline, String color,
			String highlight) {

		static Style plain(int size) {
			return new Style("geist", size, false, false, false, null, null);
		}

		private static Style parse(String code, int lineSize) {
			var values = new HashMap<String, String>();
			for (var attribute : code.split(",")) {
				values.put(attribute.substring(0, Math.min(1, attribute.length())),
						attribute.substring(Math.min(2, attribute.length())));
			}
			return new Style(values.getOrDefault("f", "geist"),
					Integer.parseInt(values.getOrDefault("s", String.valueOf(lineSize))), values.containsKey("b"),
					values.containsKey("i"), values.containsKey("u"), values.get("c"), values.get("h"));
		}
	}

	/** Text that is all alike. */
	static RichText plain(String text, int size) {
		return new RichText(Arrays.stream(text.split("\n", -1))
			.map(line -> new Line(size, line.isEmpty() ? List.of() : List.of(new Run(line, Style.plain(size)))))
			.toList());
	}

	/** Someone may have shortened the text without knowing of its new format, so ranges can be too long. */
	static RichText parse(String label, String format) {
		var codes = new String[label.length()];
		Arrays.fill(codes, "");
		var headings = new HashMap<Integer, Integer>();
		for (var token : format.isEmpty() ? new String[0] : format.split(" ")) {
			var parts = token.split(":");
			var range = parts[0].split("-");
			var from = Integer.parseInt(range[0]);
			if (range.length == 1) {
				headings.put(from, Integer.parseInt(parts[1]));
				continue;
			}
			for (int at = from; at < Math.min(Integer.parseInt(range[1]), codes.length); at++) {
				codes[at] = parts[1];
			}
		}

		var lines = new ArrayList<Line>();
		int start = 0;
		for (var text : label.split("\n", -1)) {
			var heading = headings.get(lines.size());
			var size = heading == null ? NORMAL_SIZE : HEADING_SIZES[heading - 1];
			var runs = new ArrayList<Run>();
			int from = 0;
			for (int to = 1; to <= text.length(); to++) {
				if (to == text.length() || !codes[start + to].equals(codes[start + from])) {
					runs.add(new Run(text.substring(from, to), Style.parse(codes[start + from], size)));
					from = to;
				}
			}
			lines.add(new Line(size, runs));
			start += text.length() + 1;
		}
		return new RichText(lines);
	}
}
