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

import com.collabdiagrams.export.Shapes.Box;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * A board as a list of things to draw, back to front, which each kind of file then writes in its own way. Follows how
 * the canvas looks: {@code ShapeNode.tsx} and {@code Connector.tsx} in the frontend.
 */
record Drawing(List<Mark> marks, Rectangle2D bounds) {

	private static final double MARGIN = 32;

	private static final int SHAPE_TEXT = 14;

	private static final double SHAPE_LINE = 20;

	private static final double SHAPE_PADDING_X = 12;

	private static final double SHAPE_PADDING_Y = 8;

	private static final int LABEL_TEXT = 12;

	private static final double LABEL_LINE = 16;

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

	/** One line of text. {@code x} is its middle when centred, and otherwise its left edge. */
	record Text(double x, double baseline, String text, int size, boolean centered, Color color) implements Mark {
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
			var label = clean(connector);
			if (label.isEmpty()) {
				return;
			}
			var ends = ends(connector);
			var x = (ends.start().getX() + ends.end().getX()) / 2;
			var y = (ends.start().getY() + ends.end().getY()) / 2;
			var lines = typeface.wrap(label, LABEL_TEXT, LABEL_MAX_WIDTH - 2 * LABEL_PADDING_X);
			var width = widest(lines, LABEL_TEXT) + 2 * LABEL_PADDING_X;
			var height = lines.size() * LABEL_LINE + 2 * LABEL_PADDING_Y;
			marks.add(new Path(x - width / 2, y - height / 2, Shapes.rounded(width, height, LABEL_CORNER), Palette.PAGE,
					null, false));
			include(x - width / 2, y - height / 2, width, height);
			text(lines, x, y - height / 2 + LABEL_PADDING_Y, LABEL_TEXT, LABEL_LINE, true, Palette.HEADING);
		}

		private void node(ObjectNode node) {
			var box = boxes.get(node.get("id").stringValue());
			var colors = Palette.of(node.get("color").stringValue());
			var isText = box.shape().equals("text");
			include(box.x(), box.y(), box.w(), box.h());
			if (!isText) {
				var outline = Shapes.outline(box.shape(), box.w(), box.h());
				var isSticky = box.shape().equals("sticky");
				if (isSticky) {
					shadow(box);
				}
				marks.add(new Path(box.x(), box.y(), outline, colors.fill(), isSticky ? null : colors.line(), false));
			}

			var label = clean(node);
			if (label.isEmpty()) {
				return;
			}
			var lines = typeface.wrap(label, SHAPE_TEXT, box.w() - 2 * SHAPE_PADDING_X);
			var height = lines.size() * SHAPE_LINE + 2 * SHAPE_PADDING_Y;
			var width = widest(lines, SHAPE_TEXT);
			var top = box.y() + switch (box.shape()) {
				case "text" -> 0;
				case "triangle" -> box.h() - height;
				default -> (box.h() - height) / 2;
			};
			var x = isText ? box.x() + SHAPE_PADDING_X : box.x() + box.w() / 2;
			// Text that doesn't fit spills out of its shape, and shouldn't be cut off.
			include(isText ? x : x - width / 2, top, width, height);
			text(lines, x, top + SHAPE_PADDING_Y, SHAPE_TEXT, SHAPE_LINE, !isText,
					isText ? colors.text() : Palette.HEADING);
		}

		/** Sticky notes look like paper. Stacked faint boxes stand in for a blur, which PDF doesn't have. */
		private void shadow(Box box) {
			for (int spread = 0; spread <= 3; spread++) {
				marks.add(new Path(box.x() - spread, box.y() + 3 - spread,
						Shapes.rounded(box.w() + 2 * spread, box.h() + 2 * spread, spread + 1), SHADOW, null, false));
			}
		}

		private void text(List<String> lines, double x, double top, int size, double lineHeight, boolean centered,
				Color color) {
			var baseline = top + typeface.baseline(size, lineHeight);
			for (var line : lines) {
				if (!line.isEmpty()) {
					marks.add(new Text(x, baseline, line, size, centered, color));
				}
				baseline += lineHeight;
			}
		}

		private double widest(List<String> lines, int size) {
			return lines.stream().mapToDouble(line -> typeface.width(line, size)).max().orElseThrow();
		}

		private void include(double x, double y, double w, double h) {
			var area = new Rectangle2D.Double(x, y, w, h);
			bounds = bounds == null ? area : bounds.createUnion(area);
		}

		/** The label without tabs, or the control characters that XML and fonts can't hold. */
		private static String clean(ObjectNode element) {
			return element.get("label")
				.stringValue()
				.replace("\t", "        ")
				.replaceAll("[^\\n\\x20-\\x7E\\xA0-\\uD7FF\\uE000-\\uFFFD\\x{10000}-\\x{10FFFF}]", "");
		}
	}
}
