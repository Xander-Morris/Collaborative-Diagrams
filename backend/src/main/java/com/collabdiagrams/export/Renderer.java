package com.collabdiagrams.export;

import java.awt.Color;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Base64;
import java.util.Collection;
import java.util.TreeMap;

import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import javax.xml.stream.XMLOutputFactory;
import javax.xml.stream.XMLStreamException;
import javax.xml.stream.XMLStreamWriter;

import com.collabdiagrams.export.RichText.Style;
import de.rototor.pdfbox.graphics2d.PdfBoxGraphics2D;
import de.rototor.pdfbox.graphics2d.PdfBoxGraphics2DFontTextDrawer;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.springframework.stereotype.Component;

import static com.collabdiagrams.export.Outline.number;

/** Turns a drawing into a file. */
@Component
class Renderer {

	/** Files are held in memory and in the database. */
	static final int MAX_BYTES = 20 * 1024 * 1024;

	/** Twice the size on screen, so that it stays sharp when enlarged. */
	private static final double PNG_SCALE = 2;

	/** Four bytes each, so 64 MB while drawing. */
	private static final double PNG_MAX_PIXELS = 16_000_000;

	private static final double PNG_MAX_SIDE = 20_000;

	/** A CSS pixel in PDF units. */
	private static final double PDF_SCALE = 0.75;

	/** The largest page that PDF readers accept. */
	private static final double PDF_MAX_SIDE = 14_400;

	private final Typeface typeface;

	Renderer(Typeface typeface) {
		this.typeface = typeface;
	}

	byte[] render(Drawing drawing, Format format, Pictures pictures) throws IOException, XMLStreamException {
		var file = new LimitedOutput();
		FileWriter writer = switch (format) {
			case PNG -> this::png;
			case SVG -> this::svg;
			case PDF -> this::pdf;
		};
		writer.write(drawing, pictures, file);
		return file.toByteArray();
	}

	private interface FileWriter {

		void write(Drawing drawing, Pictures pictures, OutputStream file) throws IOException, XMLStreamException;
	}

	private void png(Drawing drawing, Pictures pictures, OutputStream file) throws IOException {
		var width = drawing.bounds().getWidth();
		var height = drawing.bounds().getHeight();
		// A board can have two shapes a million pixels apart, so there is no size that suits them all.
		var scale = Math.min(PNG_SCALE, Math.min(PNG_MAX_SIDE / Math.max(width, height),
				Math.sqrt(PNG_MAX_PIXELS / (width * height))));
		var image = new BufferedImage((int) Math.max(1, width * scale), (int) Math.max(1, height * scale),
				BufferedImage.TYPE_INT_RGB);
		var graphics = image.createGraphics();
		graphics.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
		graphics.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
		graphics.setRenderingHint(RenderingHints.KEY_FRACTIONALMETRICS, RenderingHints.VALUE_FRACTIONALMETRICS_ON);
		graphics.setRenderingHint(RenderingHints.KEY_STROKE_CONTROL, RenderingHints.VALUE_STROKE_PURE);
		graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
		// Rounding the size down can leave part of a pixel at the edge.
		graphics.setColor(Palette.PAGE);
		graphics.fillRect(0, 0, image.getWidth(), image.getHeight());
		graphics.scale(scale, scale);
		Painter.paint(drawing, typeface, pictures, graphics);
		graphics.dispose();
		try (var output = new MemoryCacheImageOutputStream(file)) {
			ImageIO.write(image, "png", output);
		}
	}

	private void pdf(Drawing drawing, Pictures pictures, OutputStream file) throws IOException {
		var width = drawing.bounds().getWidth();
		var height = drawing.bounds().getHeight();
		var scale = Math.min(PDF_SCALE, PDF_MAX_SIDE / Math.max(width, height));
		try (var document = new PDDocument(); var fonts = new PdfBoxGraphics2DFontTextDrawer()) {
			// Keeps text as text, so it can be selected. Without a font here, letters are drawn as shapes.
			for (var style : styles(drawing)) {
				try (var font = Typeface.open(Typeface.file(style))) {
					fonts.registerFont(typeface.name(style), font);
				}
			}
			var page = new PDPage(new PDRectangle((float) (width * scale), (float) (height * scale)));
			document.addPage(page);
			var graphics = new PdfBoxGraphics2D(document, page.getMediaBox());
			graphics.setFontTextDrawer(fonts);
			graphics.scale(scale, scale);
			Painter.paint(drawing, typeface, pictures, graphics);
			graphics.dispose();
			try (var content = new PDPageContentStream(document, page)) {
				content.drawForm(graphics.getXFormObject());
			}
			document.save(file);
		}
	}

	private void svg(Drawing drawing, Pictures pictures, OutputStream file)
			throws IOException, XMLStreamException {
		var bounds = drawing.bounds();
		var xml = XMLOutputFactory.newDefaultFactory().createXMLStreamWriter(file, "UTF-8");
		xml.writeStartElement("svg");
		xml.writeDefaultNamespace("http://www.w3.org/2000/svg");
		xml.writeAttribute("width", number(bounds.getWidth()));
		xml.writeAttribute("height", number(bounds.getHeight()));
		xml.writeAttribute("viewBox", "%s %s %s %s".formatted(number(bounds.getX()), number(bounds.getY()),
				number(bounds.getWidth()), number(bounds.getHeight())));
		xml.writeStartElement("style");
		for (var style : styles(drawing)) {
			try (var font = Typeface.open(Typeface.file(style))) {
				xml.writeCharacters("@font-face{font-family:\"%s\";font-weight:%s;font-style:%s;src:url(data:font/ttf;base64,%s)}"
					.formatted(Typeface.family(style), style.bold() ? "bold" : "normal",
							style.italic() ? "italic" : "normal",
							Base64.getEncoder().encodeToString(font.readAllBytes())));
			}
		}
		xml.writeEndElement();
		xml.writeEmptyElement("rect");
		xml.writeAttribute("x", number(bounds.getX()));
		xml.writeAttribute("y", number(bounds.getY()));
		xml.writeAttribute("width", number(bounds.getWidth()));
		xml.writeAttribute("height", number(bounds.getHeight()));
		color(xml, "fill", Palette.PAGE);
		for (var mark : drawing.marks()) {
			switch (mark) {
				case Drawing.Path path -> path(xml, path);
				case Drawing.Text text -> text(xml, text);
				case Drawing.Picture picture -> picture(xml, picture, pictures);
			}
		}
		xml.writeEndElement();
		xml.close();
	}

	/** One style for each font file that a drawing uses. */
	private static Collection<Style> styles(Drawing drawing) {
		var byFile = new TreeMap<String, Style>();
		for (var mark : drawing.marks()) {
			if (mark instanceof Drawing.Text text) {
				text.runs().forEach(run -> byFile.put(Typeface.file(run.style()), run.style()));
			}
		}
		return byFile.values();
	}

	private static void path(XMLStreamWriter xml, Drawing.Path path) throws XMLStreamException {
		xml.writeEmptyElement("path");
		xml.writeAttribute("transform", "translate(" + number(path.x()) + " " + number(path.y()) + ")");
		xml.writeAttribute("d", path.outline().svg());
		color(xml, "fill", path.fill());
		if (path.stroke() != null) {
			color(xml, "stroke", path.stroke());
			xml.writeAttribute("stroke-width", number(Painter.STROKE));
			xml.writeAttribute("stroke-linejoin", "round");
		}
		if (path.dashed()) {
			xml.writeAttribute("stroke-dasharray", Painter.DASH + " " + Painter.GAP);
		}
	}

	/** Holds the file as it is, so a GIF still moves. */
	private static void picture(XMLStreamWriter xml, Drawing.Picture picture, Pictures pictures)
			throws XMLStreamException {
		var file = pictures.file(picture.media());
		xml.writeEmptyElement(file.isPresent() ? "image" : "rect");
		xml.writeAttribute("x", number(picture.x()));
		xml.writeAttribute("y", number(picture.y()));
		xml.writeAttribute("width", number(picture.w()));
		xml.writeAttribute("height", number(picture.h()));
		if (file.isEmpty()) {
			color(xml, "fill", Palette.MISSING);
			return;
		}
		xml.writeAttribute("preserveAspectRatio", "none");
		xml.writeAttribute("href", "data:" + file.get().type() + ";base64,"
				+ Base64.getEncoder().encodeToString(file.get().bytes()));
	}

	private static void text(XMLStreamWriter xml, Drawing.Text text) throws XMLStreamException {
		xml.writeStartElement("text");
		// Keeps several spaces in a row.
		xml.writeAttribute("xml:space", "preserve");
		xml.writeAttribute("x", number(text.x()));
		xml.writeAttribute("y", number(text.baseline()));
		if (text.centered()) {
			xml.writeAttribute("text-anchor", "middle");
		}
		for (var run : text.runs()) {
			var style = run.style();
			xml.writeStartElement("tspan");
			xml.writeAttribute("font-family", Typeface.family(style) + ", system-ui, sans-serif");
			xml.writeAttribute("font-size", number(style.size()));
			if (style.bold()) {
				xml.writeAttribute("font-weight", "bold");
			}
			if (style.italic()) {
				xml.writeAttribute("font-style", "italic");
			}
			if (style.underline()) {
				xml.writeAttribute("text-decoration", "underline");
			}
			color(xml, "fill", text.color(run));
			xml.writeCharacters(run.text());
			xml.writeEndElement();
		}
		xml.writeEndElement();
	}

	private static void color(XMLStreamWriter xml, String attribute, Color color) throws XMLStreamException {
		if (color == null) {
			xml.writeAttribute(attribute, "none");
			return;
		}
		xml.writeAttribute(attribute, "#%06x".formatted(color.getRGB() & 0xffffff));
		if (color.getAlpha() < 255) {
			xml.writeAttribute(attribute + "-opacity", number(color.getAlpha() / 255.0));
		}
	}

	/** Gives up on a file as soon as it gets too large, rather than after using the memory for it. */
	static final class LimitedOutput extends ByteArrayOutputStream {

		@Override
		public void write(int value) {
			require(1);
			super.write(value);
		}

		@Override
		public void write(byte[] bytes, int offset, int length) {
			require(length);
			super.write(bytes, offset, length);
		}

		private void require(int more) {
			if (count + more > MAX_BYTES) {
				throw new ExportFailed("This board is too large to export");
			}
		}
	}
}
