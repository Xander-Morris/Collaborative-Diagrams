package com.collabdiagrams.export;

import java.util.Arrays;
import java.util.List;

import com.collabdiagrams.export.RichText.Run;
import com.collabdiagrams.export.RichText.Style;
import org.springframework.stereotype.Component;

/** How large plain text is on the canvas, for making shapes that it fits in. */
@Component
public class LabelSize {

	public record Size(double w, double h) {
	}

	private static final Style STYLE = Style.plain(14);

	private static final int LINE_HEIGHT = 20;

	private final Typeface typeface;

	LabelSize(Typeface typeface) {
		this.typeface = typeface;
	}

	/** The size of the text itself, without padding, when no line may be wider than this. */
	public Size measure(String label, double maxWidth) {
		var lines = Arrays.stream(label.split("\n", -1))
			.flatMap(line -> typeface.wrap(List.of(new Run(line, STYLE)), maxWidth).stream())
			.toList();
		var width = lines.stream().mapToDouble(typeface::width).max().orElseThrow();
		return new Size(width, lines.size() * LINE_HEIGHT);
	}
}
