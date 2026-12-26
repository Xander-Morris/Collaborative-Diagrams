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
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Stream;

import com.collabdiagrams.export.RichText.Run;
import com.collabdiagrams.export.RichText.Style;
import org.springframework.stereotype.Component;

/**
 * The fonts that text can have. Characters they lack, such as emoji, use whatever fonts the server has.
 *
 * <p>
 * The Liberation fonts stand in for Arial, Times New Roman, and Courier New, which aren't free. Their letters are
 * exactly as wide, so lines break in the same places.
 */
@Component
class Typeface {

	private static final FontRenderContext CONTEXT = new FontRenderContext(null, true, true);

	private static final String GEIST = "Geist";

	/** The names that {@code richText.ts} gives them. */
	private static final Map<String, String> FAMILIES = Map.of("arial", "LiberationSans", "times", "LiberationSerif",
			"courier", "LiberationMono");

	private static final List<String> FACES = List.of("Regular", "Bold", "Italic", "BoldItalic");

	/** By file. */
	private final Map<String, Font> fonts = new HashMap<>();

	Typeface() throws IOException, FontFormatException {
		for (var family : Stream.concat(Stream.of(GEIST), FAMILIES.values().stream()).toList()) {
			for (var face : FACES) {
				try (var stream = open(family + "-" + face)) {
					fonts.put(family + "-" + face, Font.createFont(Font.TRUETYPE_FONT, stream));
				}
			}
		}
	}

	/** The file with the font for a style, without its extension. A font this version doesn't know becomes Geist. */
	static String file(Style style) {
		return family(style) + "-" + FACES.get((style.bold() ? 1 : 0) + (style.italic() ? 2 : 0));
	}

	static String family(Style style) {
		return FAMILIES.getOrDefault(style.font(), GEIST);
	}

	/** What the font calls itself. */
	String name(Style style) {
		return font(style).getFontName(Locale.ROOT);
	}

	static InputStream open(String file) {
		return Typeface.class.getResourceAsStream("/fonts/" + file + ".ttf");
	}

	/** Part of a line that is all in one font. */
	record Piece(String text, Font font, double width) {
	}

	private Font font(Style style) {
		return fonts.get(file(style)).deriveFont((float) style.size());
	}

	private static Font fallback(Style style) {
		var face = (style.bold() ? Font.BOLD : Font.PLAIN) | (style.italic() ? Font.ITALIC : Font.PLAIN);
		return new Font(Font.SANS_SERIF, face, style.size());
	}

	double ascent(Style style) {
		return font(style).getLineMetrics("", CONTEXT).getAscent();
	}

	double descent(Style style) {
		return font(style).getLineMetrics("", CONTEXT).getDescent();
	}

	/** How far below the baseline an underline is, to its middle. */
	double underlineOffset(Style style) {
		return font(style).getLineMetrics("", CONTEXT).getUnderlineOffset();
	}

	double underlineThickness(Style style) {
		return font(style).getLineMetrics("", CONTEXT).getUnderlineThickness();
	}

	double width(Run run) {
		return pieces(run).stream().mapToDouble(Piece::width).sum();
	}

	double width(List<Run> runs) {
		return runs.stream().mapToDouble(this::width).sum();
	}

	List<Piece> pieces(Run run) {
		var text = run.text();
		var wanted = font(run.style());
		var pieces = new ArrayList<Piece>();
		int start = 0;
		while (start < text.length()) {
			var known = wanted.canDisplay(text.codePointAt(start));
			int end = start;
			while (end < text.length() && wanted.canDisplay(text.codePointAt(end)) == known) {
				end += Character.charCount(text.codePointAt(end));
			}
			var part = text.substring(start, end);
			var font = known ? wanted : fallback(run.style());
			pieces.add(new Piece(part, font, font.getStringBounds(part, CONTEXT).getWidth()));
			start = end;
		}
		return pieces;
	}

	/**
	 * Breaks a line the way the browser does: between words, or inside one that is too long. Spaces at a break don't
	 * count. An empty line stays one line.
	 */
	List<List<Run>> wrap(List<Run> runs, double width) {
		var text = String.join("", runs.stream().map(Run::text).toList());
		if (text.isEmpty()) {
			return List.of(List.of());
		}
		var styled = new AttributedString(text);
		int from = 0;
		for (var run : runs) {
			for (var piece : pieces(run)) {
				styled.addAttribute(TextAttribute.FONT, piece.font(), from, from + piece.text().length());
				from += piece.text().length();
			}
		}
		var lines = new ArrayList<List<Run>>();
		var measurer = new LineBreakMeasurer(styled.getIterator(), CONTEXT);
		while (measurer.getPosition() < text.length()) {
			int start = measurer.getPosition();
			int end = measurer.nextOffset((float) Math.max(1, width));
			measurer.setPosition(end);
			lines.add(between(runs, start, start + text.substring(start, end).stripTrailing().length()));
		}
		return lines;
	}

	private static List<Run> between(List<Run> runs, int start, int end) {
		var result = new ArrayList<Run>();
		int from = 0;
		for (var run : runs) {
			int to = from + run.text().length();
			if (Math.max(start, from) < Math.min(end, to)) {
				result.add(new Run(run.text().substring(Math.max(start, from) - from, Math.min(end, to) - from),
						run.style()));
			}
			from = to;
		}
		return result;
	}
}
