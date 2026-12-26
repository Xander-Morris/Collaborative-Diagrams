package com.collabdiagrams.export;

import java.awt.Font;
import java.awt.FontFormatException;
import java.awt.font.FontRenderContext;
import java.awt.font.LineBreakMeasurer;
import java.awt.font.TextAttribute;
import java.io.IOException;
import java.io.InputStream;
import java.text.AttributedString;
import java.util.ArrayList;
import java.util.List;

import org.springframework.stereotype.Component;

/** Geist, the app's font. Characters it lacks, such as emoji, use whatever fonts the server has. */
@Component
class Typeface {

	private static final FontRenderContext CONTEXT = new FontRenderContext(null, true, true);

	private final Font geist;

	private final Font fallback = new Font(Font.SANS_SERIF, Font.PLAIN, 1);

	Typeface() throws IOException, FontFormatException {
		try (var file = open()) {
			geist = Font.createFont(Font.TRUETYPE_FONT, file);
		}
	}

	static InputStream open() {
		return Typeface.class.getResourceAsStream("/fonts/Geist-Regular.ttf");
	}

	/** Part of a line that is all in one font. */
	record Run(String text, Font font, double width) {
	}

	/** How far below the top of a line of this height its letters stand. */
	double baseline(int size, double lineHeight) {
		var metrics = geist.deriveFont((float) size).getLineMetrics("", CONTEXT);
		return (lineHeight - metrics.getAscent() - metrics.getDescent()) / 2 + metrics.getAscent();
	}

	double width(String text, int size) {
		return runs(text, size).stream().mapToDouble(Run::width).sum();
	}

	List<Run> runs(String text, int size) {
		var runs = new ArrayList<Run>();
		int start = 0;
		while (start < text.length()) {
			var inGeist = geist.canDisplay(text.codePointAt(start));
			int end = start;
			while (end < text.length() && geist.canDisplay(text.codePointAt(end)) == inGeist) {
				end += Character.charCount(text.codePointAt(end));
			}
			var part = text.substring(start, end);
			var font = (inGeist ? geist : fallback).deriveFont((float) size);
			runs.add(new Run(part, font, font.getStringBounds(part, CONTEXT).getWidth()));
			start = end;
		}
		return runs;
	}

	/** Breaks text into lines the way the browser does: between words, or inside one that is too long for a line. */
	List<String> wrap(String text, int size, double width) {
		var lines = new ArrayList<String>();
		// Like the browser, a line break at the very end doesn't start another line.
		for (var paragraph : text.replaceFirst("\n$", "").split("\n", -1)) {
			if (paragraph.isEmpty()) {
				lines.add("");
				continue;
			}
			var styled = new AttributedString(paragraph);
			int from = 0;
			for (var run : runs(paragraph, size)) {
				styled.addAttribute(TextAttribute.FONT, run.font(), from, from + run.text().length());
				from += run.text().length();
			}
			var measurer = new LineBreakMeasurer(styled.getIterator(), CONTEXT);
			while (measurer.getPosition() < paragraph.length()) {
				int start = measurer.getPosition();
				int end = measurer.nextOffset((float) Math.max(1, width));
				measurer.setPosition(end);
				lines.add(paragraph.substring(start, end).stripTrailing());
			}
		}
		return lines;
	}
}
