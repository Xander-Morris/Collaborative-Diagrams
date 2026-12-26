package com.collabdiagrams.export;

import java.awt.geom.Point2D;

/**
 * What each shape looks like, and where connectors meet it. The same as {@code shapes.ts} and {@code geometry.ts} in
 * the frontend. Both are tested against {@code protocol/drawing.json}.
 */
final class Shapes {

	private static final double HEAD_LENGTH = 10;

	private static final double HEAD_WIDTH = 5;

	private static final double[][] BOX = { { 0, 0 }, { 1, 0 }, { 1, 1 }, { 0, 1 } };

	private static final double[][] CIRCLE = new double[64][];

	static {
		for (int i = 0; i < CIRCLE.length; i++) {
			var angle = i / 64.0 * 2 * Math.PI;
			CIRCLE[i] = new double[] { 0.5 + Math.cos(angle) / 2, 0.5 + Math.sin(angle) / 2 };
		}
	}

	private Shapes() {
	}

	record Box(String shape, double x, double y, double w, double h) {

		Point2D center() {
			return new Point2D.Double(x + w / 2, y + h / 2);
		}
	}

	record Ends(Point2D start, Point2D end) {
	}

	/** Corners as fractions of the size. Convex, so a line from the centre crosses the outline once. */
	private static double[][] corners(String shape) {
		return switch (shape) {
			case "ellipse" -> CIRCLE;
			case "diamond" -> new double[][] { { 0.5, 0 }, { 1, 0.5 }, { 0.5, 1 }, { 0, 0.5 } };
			case "triangle" -> new double[][] { { 0.5, 0 }, { 1, 1 }, { 0, 1 } };
			case "parallelogram" -> new double[][] { { 0.2, 0 }, { 1, 0 }, { 0.8, 1 }, { 0, 1 } };
			case "hexagon" ->
				new double[][] { { 0.2, 0 }, { 0.8, 0 }, { 1, 0.5 }, { 0.8, 1 }, { 0.2, 1 }, { 0, 0.5 } };
			default -> BOX;
		};
	}

	/** With the shape's top left corner at 0, 0. */
	static Outline outline(String shape, double w, double h) {
		return switch (shape) {
			case "ellipse" ->
				new Outline().move(0, h / 2).halfEllipse(h / 2, w).halfEllipse(h / 2, 0).close();
			case "database" -> {
				var r = Math.min(h / 7, w / 4);
				// The lid's front edge runs clockwise like the body, or the two fills would cancel out.
				yield new Outline().move(0, r)
					.halfEllipse(r, w)
					.line(w, h - r)
					.halfEllipse(r, 0)
					.close()
					.move(w, r)
					.halfEllipse(r, 0);
			}
			case "text", "sticky", "rectangle", "diamond", "triangle", "parallelogram", "hexagon" -> {
				var corners = corners(shape);
				var outline = new Outline().move(corners[0][0] * w, corners[0][1] * h);
				for (int i = 1; i < corners.length; i++) {
					outline.line(corners[i][0] * w, corners[i][1] * h);
				}
				yield outline.close();
			}
			// Also the shapes the menu no longer offers, such as "service".
			default -> rounded(w, h, Math.min(12, Math.min(w / 4, h / 4)));
		};
	}

	static Outline rounded(double w, double h, double r) {
		return new Outline().move(r, 0)
			.line(w - r, 0)
			.curve(w, 0, w, r)
			.line(w, h - r)
			.curve(w, h, w - r, h)
			.line(r, h)
			.curve(0, h, 0, h - r)
			.line(0, r)
			.curve(0, 0, r, 0)
			.close();
	}

	/** Where a line from the middle of the shape towards {@code target} crosses its outline. */
	private static Point2D borderPoint(Box box, Point2D target) {
		var center = box.center();
		var dx = target.getX() - center.getX();
		var dy = target.getY() - center.getY();
		var corners = corners(box.shape());
		for (int i = 0; i < corners.length; i++) {
			var a = corners[i];
			var b = corners[(i + 1) % corners.length];
			var ex = (b[0] - a[0]) * box.w();
			var ey = (b[1] - a[1]) * box.h();
			var cross = dx * ey - dy * ex;
			var ax = box.x() + a[0] * box.w() - center.getX();
			var ay = box.y() + a[1] * box.h() - center.getY();
			// Dividing by zero, when parallel or when both shapes share a centre, gives numbers that fail the check.
			var along = (ax * ey - ay * ex) / cross;
			var side = (ax * dy - ay * dx) / cross;
			if (along > 0 && Math.abs(side - 0.5) <= 0.5) {
				return new Point2D.Double(center.getX() + along * dx, center.getY() + along * dy);
			}
		}
		return center;
	}

	/** A connector runs between the shapes' middles, trimmed to their outlines. */
	static Ends connectorEnds(Box from, Box to) {
		return new Ends(borderPoint(from, to.center()), borderPoint(to, from.center()));
	}

	record Arrow(Outline line, Outline head) {
	}

	static Arrow arrow(Point2D start, Point2D end) {
		var distance = start.distance(end);
		var length = distance == 0 ? 1 : distance;
		var ux = (end.getX() - start.getX()) / length;
		var uy = (end.getY() - start.getY()) / length;
		var baseX = end.getX() - ux * HEAD_LENGTH;
		var baseY = end.getY() - uy * HEAD_LENGTH;
		// The line stops inside the head, so its square end doesn't blunt the tip.
		return new Arrow(new Outline().move(start.getX(), start.getY()).line(baseX, baseY),
				new Outline().move(end.getX(), end.getY())
					.line(baseX - uy * HEAD_WIDTH, baseY + ux * HEAD_WIDTH)
					.line(baseX + uy * HEAD_WIDTH, baseY - ux * HEAD_WIDTH)
					.close());
	}
}
