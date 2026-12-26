package com.collabdiagrams.export;

import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import javax.imageio.ImageIO;
import javax.xml.parsers.DocumentBuilderFactory;

import com.collabdiagrams.media.MediaStore;
import com.collabdiagrams.sync.Elements;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class RendererTest {

	private static final JsonMapper JSON = JsonMapper.shared();

	private static final Map<String, MediaStore.File> FILES = Map.of(
			"red", new MediaStore.File("image/png", picture(10, 10)),
			"large", new MediaStore.File("image/png", picture(4000, 2000)),
			"damaged", new MediaStore.File("image/png", Arrays.copyOf(picture(10, 10), 20)),
			"webp", new MediaStore.File("image/webp", "RIFF    WEBP".getBytes(StandardCharsets.UTF_8)));

	private static Typeface typeface;

	private static Renderer renderer;

	@BeforeAll
	static void load() throws Exception {
		typeface = new Typeface();
		renderer = new Renderer(typeface);
	}

	private static byte[] picture(int width, int height) {
		var image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
		var graphics = image.createGraphics();
		graphics.setColor(Color.RED);
		graphics.fillRect(0, 0, width, height);
		graphics.dispose();
		var file = new ByteArrayOutputStream();
		try {
			ImageIO.write(image, "png", file);
		}
		catch (IOException ex) {
			throw new UncheckedIOException(ex);
		}
		return file.toByteArray();
	}

	private static ObjectNode media(String shape, String file) {
		return node("m", Map.of("shape", shape, "label", "", "media", file));
	}

	private static ObjectNode node(String id, Map<String, Object> props) {
		return JSON.<ObjectNode>valueToTree(Elements.node(id)).setAll(JSON.<ObjectNode>valueToTree(props));
	}

	private static byte[] render(Format format, ObjectNode... elements) throws Exception {
		return renderer.render(Drawing.of(List.of(elements), typeface), format,
				media -> Optional.ofNullable(FILES.get(media)));
	}

	/** A red box and a sticky note with an arrow between them, 624 by 144 with margins. */
	private static ObjectNode[] board() {
		var connector = JSON.<ObjectNode>valueToTree(Elements.connector("c", "a", "b"));
		connector.put("style", "dashed").put("label", "calls");
		return new ObjectNode[] { node("a", Map.of("label", "Tom & <Jerry> 😀", "color", "red")),
				node("b", Map.of("x", 400, "shape", "sticky", "color", "yellow", "label", "")), connector,
				node("t", Map.of("shape", "text", "label", "Plain  words", "y", 40, "x", 200, "h", 40, "w", 150)) };
	}

	private static BufferedImage png(ObjectNode... elements) throws Exception {
		return ImageIO.read(new ByteArrayInputStream(render(Format.PNG, elements)));
	}

	@Test
	void pngIsTwiceTheSizeOnScreen() throws Exception {
		var image = png(board());
		assertThat(image.getWidth()).isEqualTo(1248);
		assertThat(image.getHeight()).isEqualTo(288);
		assertThat(new Color(image.getRGB(0, 0))).isEqualTo(Color.WHITE);
		assertThat(new Color(image.getRGB(1247, 287))).isEqualTo(Color.WHITE);
		assertThat(new Color(image.getRGB(100, 100))).isEqualTo(Palette.of("red").fill());
		assertThat(new Color(image.getRGB(1000, 100))).isEqualTo(Palette.of("yellow").fill());
	}

	@Test
	void pngOfAHugeBoardIsScaledDown() throws Exception {
		var square = png(node("a", Map.of()), node("b", Map.of("x", 10_000, "y", 10_000)));
		assertThat((long) square.getWidth() * square.getHeight()).isBetween(15_900_000L, 16_000_000L);
		var strip = png(node("a", Map.of("x", -1_000_000)), node("b", Map.of("x", 1_000_000)));
		assertThat(strip.getWidth()).isBetween(19_999, 20_000);
		assertThat(strip.getHeight()).isEqualTo(1);
	}

	@Test
	void picturesFillTheirBoxes() throws Exception {
		for (var file : List.of("red", "large")) {
			var image = png(media("image", file));
			assertThat(new Color(image.getRGB(70, 70))).isEqualTo(Color.RED);
			assertThat(new Color(image.getRGB(378, 218))).isEqualTo(Color.RED);
			assertThat(new Color(image.getRGB(60, 60))).isEqualTo(Color.WHITE);
		}
		try (var pdf = Loader.loadPDF(render(Format.PDF, media("image", "red")))) {
			assertThat(new PDFRenderer(pdf).renderImage(0).getRGB(80, 50)).isEqualTo(Color.RED.getRGB());
		}
	}

	@Test
	void aLargePictureIsReadAtALowerResolution() {
		Pictures pictures = media -> Optional.ofNullable(FILES.get(media));
		assertThat(pictures.decode("large").orElseThrow().getWidth()).isEqualTo(2000);
		assertThat(pictures.decode("red").orElseThrow().getWidth()).isEqualTo(10);
	}

	@Test
	void picturesThatCannotBeDrawnAreGrey() throws Exception {
		for (var file : List.of("missing", "damaged", "webp")) {
			assertThat(new Color(png(media("image", file)).getRGB(224, 144))).isEqualTo(Palette.MISSING);
		}
		assertThat(new String(render(Format.SVG, media("image", "missing")), StandardCharsets.UTF_8))
			.doesNotContain("<image").contains("fill=\"#ececef\"");
	}

	@Test
	void videosAreABoxWithAPlayButton() throws Exception {
		var youtube = node("y", Map.of("shape", "video", "label", "", "youtube", "dQw4w9WgXcQ"));
		for (var video : List.of(media("video", "movie"), youtube)) {
			var image = png(video);
			assertThat(new Color(image.getRGB(70, 70))).isEqualTo(Palette.MISSING);
			assertThat(new Color(image.getRGB(222, 144))).isEqualTo(Palette.MUTED);
		}
	}

	@Test
	void svgKeepsPicturesAsTheyAre() throws Exception {
		assertThat(new String(render(Format.SVG, media("image", "webp")), StandardCharsets.UTF_8))
			.contains("href=\"data:image/webp;base64,UklGRiAgICBXRUJQ\"", "preserveAspectRatio=\"none\"");
	}

	@Test
	void svgKeepsTextAndBringsItsFont() throws Exception {
		var file = render(Format.SVG, board());
		var svg = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(new ByteArrayInputStream(file));
		assertThat(svg.getDocumentElement().getAttribute("viewBox")).isEqualTo("-32 -32 624 144");
		var texts = svg.getElementsByTagName("text");
		assertThat(texts.getLength()).isEqualTo(3);
		assertThat(texts.item(0).getTextContent()).isEqualTo("calls");
		assertThat(texts.item(1).getTextContent()).isEqualTo("Tom & <Jerry> 😀");
		assertThat(texts.item(1).getAttributes().getNamedItem("text-anchor").getNodeValue()).isEqualTo("middle");
		assertThat(texts.item(2).getTextContent()).isEqualTo("Plain  words");
		assertThat(texts.item(2).getAttributes().getNamedItem("text-anchor")).isNull();
		assertThat(new String(file, StandardCharsets.UTF_8)).contains("font/ttf;base64,", "stroke-dasharray=\"6 5\"",
				"fill=\"#fde3e3\"", "fill=\"none\"", "fill-opacity=");
	}

	@Test
	void pdfIsOnePageWithTextThatCanBeSelected() throws Exception {
		try (var pdf = Loader.loadPDF(render(Format.PDF, board()))) {
			assertThat(pdf.getNumberOfPages()).isEqualTo(1);
			assertThat(pdf.getPage(0).getMediaBox().getWidth()).isEqualTo(468);
			assertThat(pdf.getPage(0).getMediaBox().getHeight()).isEqualTo(108);
			assertThat(new PDFTextStripper().getText(pdf)).contains("Tom & <Jerry>", "calls", "Plain");
		}
	}

	/** Every font and face, one to a line. */
	private static ObjectNode formatted() {
		return node("f", Map.of("shape", "text", "w", 300, "h", 200, "label", "Arial\nTimes\nCourier\nGeist", "format",
				"0:2 0-5:b,f-arial,h-yellow 6-11:i,f-times,c-red 12-19:b,i,u,f-courier 20-25:u,s-24"));
	}

	@Test
	void svgBringsOnlyTheFontsItUses() throws Exception {
		var svg = new String(render(Format.SVG, formatted()), StandardCharsets.UTF_8);
		assertThat(svg.split("@font-face", -1)).hasSize(5);
		assertThat(svg).contains("font-family=\"LiberationSans, ", "font-size=\"28\" font-weight=\"bold\"",
				"font-style=\"italic\"", "text-decoration=\"underline\"", "fill=\"#b3262b\"", "fill=\"#ffe14d\"");
	}

	@Test
	void pdfAndPngDrawEveryFont() throws Exception {
		try (var pdf = Loader.loadPDF(render(Format.PDF, formatted()))) {
			assertThat(new PDFTextStripper().getText(pdf)).contains("Arial", "Times", "Courier", "Geist");
		}
		var image = png(formatted());
		var colors = new HashSet<Integer>();
		for (int x = 0; x < image.getWidth(); x++) {
			for (int y = 0; y < image.getHeight(); y++) {
				colors.add(image.getRGB(x, y));
			}
		}
		assertThat(colors).contains(Palette.of("yellow").highlight().getRGB(), Palette.of("red").text().getRGB());
	}

	@Test
	void pdfOfAHugeBoardFitsTheLargestPage() throws Exception {
		try (var pdf = Loader.loadPDF(render(Format.PDF, node("a", Map.of()), node("b", Map.of("x", 1_000_000))))) {
			assertThat(pdf.getPage(0).getMediaBox().getWidth()).isEqualTo(14_400);
		}
	}

	@Test
	void aFileThatGetsTooLargeIsGivenUpOn() {
		var output = new Renderer.LimitedOutput();
		output.write(new byte[Renderer.MAX_BYTES - 1], 0, Renderer.MAX_BYTES - 1);
		output.write(1);
		assertThat(output.size()).isEqualTo(Renderer.MAX_BYTES);
		assertThatThrownBy(() -> output.write(1)).isInstanceOf(ExportFailed.class)
			.hasMessage("This board is too large to export");
		assertThatThrownBy(() -> output.write(new byte[5], 0, 5)).isInstanceOf(ExportFailed.class);
	}
}
