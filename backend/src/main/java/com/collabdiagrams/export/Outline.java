package com.collabdiagrams.export;

import java.awt.geom.Arc2D;
import java.awt.geom.Path2D;
import java.math.BigDecimal;
import java.math.RoundingMode;

/** A path built once and usable both as SVG path data and with Java's own graphics. */
final class Outline {

	private final StringBuilder svg = new StringBuilder();

	private final Path2D path = new Path2D.Double();

	private double x;

	private double y;

	Outline move(double toX, double toY) {
		path.moveTo(toX, toY);
		return append("M", toX, toY);
	}

	Outline line(double toX, double toY) {
		path.lineTo(toX, toY);
		return append("L", toX, toY);
	}

	Outline curve(double controlX, double controlY, double toX, double toY) {
		path.quadTo(controlX, controlY, toX, toY);
		svg.append('Q').append(number(controlX)).append(' ').append(number(controlY));
		return append(" ", toX, toY);
	}

	/** Half an ellipse, clockwise to a point level with this one. */
	Outline halfEllipse(double radiusY, double toX) {
		var start = toX > x ? 180 : 0;
		path.append(new Arc2D.Double(Math.min(x, toX), y - radiusY, Math.abs(toX - x), 2 * radiusY, start,
				-180, Arc2D.OPEN), true);
		svg.append('A').append(number(Math.abs(toX - x) / 2)).append(' ').append(number(radiusY)).append(" 0 0 1");
		return append(" ", toX, y);
	}

	Outline close() {
		path.closePath();
		svg.append('Z');
		return this;
	}

	private Outline append(String command, double toX, double toY) {
		svg.append(command).append(number(toX)).append(' ').append(number(toY));
		x = toX;
		y = toY;
		return this;
	}

	String svg() {
		return svg.toString();
	}

	Path2D path() {
		return path;
	}

	/** Short, and never in scientific notation. */
	static String number(double value) {
		return BigDecimal.valueOf(value).setScale(3, RoundingMode.HALF_UP).stripTrailingZeros().toPlainString();
	}
}
