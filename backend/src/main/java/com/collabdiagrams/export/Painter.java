package com.collabdiagrams.export;

import java.awt.BasicStroke;
import java.awt.Graphics2D;
import java.awt.Shape;
import java.awt.geom.AffineTransform;
import java.awt.geom.Rectangle2D;

/** Draws a board with Java's own graphics, which PNG and PDF share. */
final class Painter {

	/** In the frontend, strokes are {@code stroke-[1.5]} and dashes are {@code 6 5}. */
	static final float STROKE = 1.5f;

	static final int DASH = 6;

	static final int GAP = 5;

	private static final BasicStroke SOLID = new BasicStroke(STROKE, BasicStroke.CAP_BUTT, BasicStroke.JOIN_ROUND);

	private static final BasicStroke DASHED = new BasicStroke(STROKE, BasicStroke.CAP_BUTT, BasicStroke.JOIN_ROUND, 1,
			new float[] { DASH, GAP }, 0);

	private Painter() {
	}

	static void paint(Drawing drawing, Typeface typeface, Pictures pictures, Graphics2D graphics) {
		graphics.translate(-drawing.bounds().getX(), -drawing.bounds().getY());
		graphics.setColor(Palette.PAGE);
		graphics.fill(drawing.bounds());
		for (var mark : drawing.marks()) {
			switch (mark) {
				case Drawing.Path path -> path(path, graphics);
				case Drawing.Text text -> text(text, typeface, graphics);
				case Drawing.Picture picture -> picture(picture, pictures, graphics);
			}
		}
	}

	private static void picture(Drawing.Picture picture, Pictures pictures, Graphics2D graphics) {
		pictures.decode(picture.media()).ifPresentOrElse(
				image -> graphics.drawImage(image, new AffineTransform(picture.w() / image.getWidth(), 0, 0,
						picture.h() / image.getHeight(), picture.x(), picture.y()), null),
				() -> {
					graphics.setColor(Palette.MISSING);
					graphics.fill(new Rectangle2D.Double(picture.x(), picture.y(), picture.w(), picture.h()));
				});
	}

	private static void path(Drawing.Path path, Graphics2D graphics) {
		Shape shape = path.outline().path().createTransformedShape(
				AffineTransform.getTranslateInstance(path.x(), path.y()));
		if (path.fill() != null) {
			graphics.setColor(path.fill());
			graphics.fill(shape);
		}
		if (path.stroke() != null) {
			graphics.setColor(path.stroke());
			graphics.setStroke(path.dashed() ? DASHED : SOLID);
			graphics.draw(shape);
		}
	}

	private static void text(Drawing.Text text, Typeface typeface, Graphics2D graphics) {
		var x = text.centered() ? text.x() - typeface.width(text.runs()) / 2 : text.x();
		for (var run : text.runs()) {
			graphics.setColor(text.color(run));
			var start = x;
			for (var piece : typeface.pieces(run)) {
				graphics.setFont(piece.font());
				graphics.drawString(piece.text(), (float) x, (float) text.baseline());
				x += piece.width();
			}
			if (run.style().underline()) {
				var thickness = typeface.underlineThickness(run.style());
				graphics.fill(new Rectangle2D.Double(start,
						text.baseline() + typeface.underlineOffset(run.style()) - thickness / 2, x - start, thickness));
			}
		}
	}
}
