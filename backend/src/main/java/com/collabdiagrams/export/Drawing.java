package com.collabdiagrams.export;

import java.awt.Color;
import java.awt.geom.Rectangle2D;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import com.collabdiagrams.export.RichText.Run;
import com.collabdiagrams.export.RichText.Style;
import com.collabdiagrams.export.Shapes.Box;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * A board as a list of things to draw, back to front, which each kind of file then writes in its own way. Follows how
 * the canvas looks: {@code ShapeNode.tsx} and {@code Connector.tsx} in the frontend.
 */
record Drawing(List<Mark> marks, Rectangle2D bounds) {

	private static final double MARGIN = 32;

	/** How tall a line is for each pixel of its text. In the frontend, {@code leading-[calc(20/14)]}. */
	private static final double SHAPE_LEADING = 20 / 14.0;

	private static final double SHAPE_PADDING_X = 12;

	private static final double SHAPE_PADDING_Y = 8;

	private static final int LABEL_TEXT = 12;

	private static final double LABEL_LEADING = 16 / 12.0;

	private static final double LABEL_PADDING_X = 6;

	private static final double LABEL_PADDING_Y = 2;

	private static final double LABEL_MAX_WIDTH = 192;

	private static final double LABEL_CORNER = 4.8;

	private static final Color SHADOW = new Color(0, 0, 0, 10);

	/** In character-code order, as in {@code stacking.ts}. */
	private static final Comparator<JsonNode> BACK_TO_FRONT = Comparator
		.comparing((JsonNode element) -> element.get("z").stringValue())
		.thenComparing(element -> element.get("id").stringValue());

	sealed interface Mark {
	}

	/** A shape at a position. {@code fill} and {@code stroke} may be null. */
	record Path(double x, double y, Outline outline, Color fill, Color stroke, boolean dashed) implements Mark {
	}

	/**
	 * One line of text. {@code x} is its middle when centred, and otherwise its left edge. {@code color} is for runs
	 * without their own.
	 */
	record Text(double x, double baseline, List<Run> runs, boolean centered, Color color) implements Mark {

		Color color(Run run) {
			return run.style().color() == null ? color : Palette.of(run.style().color()).text();
		}
	}

	/** A file from the board, stretched over a box. */
	record Picture(double x, double y, double w, double h, String media) implements Mark {
	}

	/** A line of text with the room it needs. */
	private record TextLine(List<Run> runs, double width, double above, double below) {

		double height() {
			return above + below;
		}
	}

	static Drawing of(Collection<ObjectNode> elements, Typeface typeface) {
		if (elements.isEmpty()) {
			throw new ExportFailed("This board is empty");
		}
		return new Builder(typeface).draw(elements.stream().sorted(BACK_TO_FRONT).toList());
	}

	private static final class Builder {

		private final Typeface typeface;

		private final List<Mark> marks = new ArrayList<>();

		private final Map<String, Box> boxes = new HashMap<>();

		private Rectangle2D bounds;

		Builder(Typeface typeface) {
			this.typeface = typeface;
		}

		Drawing draw(List<ObjectNode> elements) {
			var byKind = elements.stream()
				.collect(Collectors.partitioningBy(element -> element.get("kind").stringValue().equals("node")));
			var nodes = byKind.get(true);
			var connectors = byKind.get(false);
			nodes.forEach(node -> boxes.put(node.get("id").stringValue(),
					new Box(node.get("shape").stringValue(), node.get("x").doubleValue(), node.get("y").doubleValue(),
							node.get("w").doubleValue(), node.get("h").doubleValue())));
			// The canvas keeps every connector behind every shape, with the labels in between.
			connectors.forEach(this::connector);
			connectors.forEach(this::connectorLabel);
			nodes.forEach(this::node);
			return new Drawing(marks, new Rectangle2D.Double(bounds.getX() - MARGIN, bounds.getY() - MARGIN,
					bounds.getWidth() + 2 * MARGIN, bounds.getHeight() + 2 * MARGIN));
		}

		private Shapes.Ends ends(ObjectNode connector) {
			return Shapes.connectorEnds(boxes.get(connector.get("from").stringValue()),
					boxes.get(connector.get("to").stringValue()));
		}

		private void connector(ObjectNode connector) {
			var ends = ends(connector);
			var arrow = Shapes.arrow(ends.start(), ends.end());
			var dashed = connector.get("style").stringValue().equals("dashed");
			marks.add(new Path(0, 0, arrow.line(), null, Palette.MUTED, dashed));
			marks.add(new Path(0, 0, arrow.head(), Palette.MUTED, null, false));
		}

		private void connectorLabel(ObjectNode connector) {
			var label = connector.get("label").stringValue();
			if (label.isEmpty()) {
				return;
			}
			var ends = ends(connector);
			var x = (ends.start().getX() + ends.end().getX()) / 2;
			var y = (ends.start().getY() + ends.end().getY()) / 2;
			var lines = lines(RichText.plain(withoutLastBreak(label), LABEL_TEXT), LABEL_LEADING,
					LABEL_MAX_WIDTH - 2 * LABEL_PADDING_X);
			var width = widest(lines) + 2 * LABEL_PADDING_X;
			var height = height(lines) + 2 * LABEL_PADDING_Y;
			marks.add(new Path(x - width / 2, y - height / 2, Shapes.rounded(width, height, LABEL_CORNER), Palette.PAGE,
					null, false));
			include(x - width / 2, y - height / 2, width, height);
			text(lines, x, y - height / 2 + LABEL_PADDING_Y, true, Palette.HEADING);
		}

		private void node(ObjectNode node) {
			var box = boxes.get(node.get("id").stringValue());
			var colors = Palette.of(node.get("color").stringValue());
			var isText = box.shape().equals("text");
			include(box.x(), box.y(), box.w(), box.h());
			if (node.has("media") && box.shape().equals("image")) {
				marks.add(new Picture(box.x(), box.y(), box.w(), box.h(), node.get("media").stringValue()));
				return;
			}
			if (node.has("media") || node.has("youtube")) {
				video(box);
				return;
			}
			if (!isText) {
				var outline = Shapes.outline(box.shape(), box.w(), box.h());
				var isSticky = box.shape().equals("sticky");
				if (isSticky) {
					shadow(box);
				}
				// Connectors are behind every shape, so a filled group would hide those between the shapes in it.
				var fill = box.shape().equals("group") ? null : colors.fill();
				marks.add(new Path(box.x(), box.y(), outline, fill, isSticky ? null : colors.line(), false));
			}

			var label = node.get("label").stringValue();
			if (label.isEmpty()) {
				return;
			}
			var lines = lines(RichText.parse(withoutLastBreak(label), node.path("format").stringValue("")),
					SHAPE_LEADING, box.w() - 2 * SHAPE_PADDING_X);
			var height = height(lines) + 2 * SHAPE_PADDING_Y;
			var width = widest(lines);
			var top = box.y() + switch (box.shape()) {
				case "text", "group" -> 0;
				case "triangle" -> box.h() - height;
				default -> (box.h() - height) / 2;
			};
			var x = isText ? box.x() + SHAPE_PADDING_X : box.x() + box.w() / 2;
			// Text that doesn't fit spills out of its shape, and shouldn't be cut off.
			include(isText ? x : x - width / 2, top, width, height);
			text(lines, x, top + SHAPE_PADDING_Y, !isText, isText ? colors.text() : Palette.HEADING);
		}

		/** A video is a box with a play button, since drawing part of one would take a video decoder. */
		private void video(Box box) {
			marks.add(new Path(box.x(), box.y(), Shapes.outline("rectangle", box.w(), box.h()), Palette.MISSING, null,
					false));
			var size = Math.min(box.w(), box.h()) / 4;
			marks.add(new Path(box.x() + (box.w() - size) / 2, box.y() + (box.h() - size) / 2,
					new Outline().move(0, 0).line(size, size / 2).line(0, size).close(), Palette.MUTED, null, false));
		}

		/** Sticky notes look like paper. Stacked faint boxes stand in for a blur, which PDF doesn't have. */
		private void shadow(Box box) {
			for (int spread = 0; spread <= 3; spread++) {
				marks.add(new Path(box.x() - spread, box.y() + 3 - spread,
						Shapes.rounded(box.w() + 2 * spread, box.h() + 2 * spread, spread + 1), SHADOW, null, false));
			}
		}

		/** Breaks text into the lines that fit a width. */
		private List<TextLine> lines(RichText text, double leading, double width) {
			return text.lines()
				.stream()
				.flatMap(line -> typeface.wrap(line.runs().stream().map(Builder::clean).toList(), width)
					.stream()
					.map(runs -> measure(runs, line.size(), leading)))
				.toList();
		}

		/** Like the browser, lines up the letters of every size, and leaves at least the room that plain text needs. */
		private TextLine measure(List<Run> runs, int size, double leading) {
			double above = 0;
			double below = 0;
			for (var style : Stream.concat(Stream.of(Style.plain(size)), runs.stream().map(Run::style)).toList()) {
				var ascent = typeface.ascent(style);
				var descent = typeface.descent(style);
				var spare = (style.size() * leading - ascent - descent) / 2;
				above = Math.max(above, ascent + spare);
				below = Math.max(below, descent + spare);
			}
			return new TextLine(runs, typeface.width(runs), above, below);
		}

		private void text(List<TextLine> lines, double x, double top, boolean centered, Color color) {
			for (var line : lines) {
				var baseline = top + line.above();
				highlights(line, centered ? x - line.width() / 2 : x, baseline);
				if (!line.runs().isEmpty()) {
					marks.add(new Text(x, baseline, line.runs(), centered, color));
				}
				top += line.height();
			}
		}

		private void highlights(TextLine line, double left, double baseline) {
			for (var run : line.runs()) {
				var width = typeface.width(run);
				var highlight = run.style().highlight();
				if (highlight != null && Palette.of(highlight).highlight() != null) {
					var ascent = typeface.ascent(run.style());
					marks.add(new Path(left, baseline - ascent,
							Shapes.outline("rectangle", width, ascent + typeface.descent(run.style())),
							Palette.of(highlight).highlight(), null, false));
				}
				left += width;
			}
		}

		private static double widest(List<TextLine> lines) {
			return lines.stream().mapToDouble(TextLine::width).max().orElseThrow();
		}

		private static double height(List<TextLine> lines) {
			return lines.stream().mapToDouble(TextLine::height).sum();
		}

		private void include(double x, double y, double w, double h) {
			var area = new Rectangle2D.Double(x, y, w, h);
			bounds = bounds == null ? area : bounds.createUnion(area);
		}

		/** Like the browser, a line break at the very end doesn't start another line. */
		private static String withoutLastBreak(String label) {
			return label.replaceFirst("\n$", "");
		}

		/** Text without tabs, or the control characters that XML and fonts can't hold. */
		private static Run clean(Run run) {
			return new Run(run.text()
				.replace("\t", "        ")
				.replaceAll("[^\\x20-\\x7E\\xA0-\\uD7FF\\uE000-\\uFFFD\\x{10000}-\\x{10FFFF}]", ""), run.style());
		}
	}
}
