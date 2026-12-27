package com.collabdiagrams.export;

import java.awt.Color;
import java.awt.geom.Point2D;
import java.awt.geom.Rectangle2D;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import com.collabdiagrams.export.RichText.Run;
import com.collabdiagrams.export.RichText.Style;
import com.collabdiagrams.export.Shapes.Box;
import com.collabdiagrams.sync.Elements;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.within;

class DrawingTest {

	private static final JsonMapper JSON = JsonMapper.shared();

	private static Typeface typeface;

	private static JsonNode cases;

	@BeforeAll
	static void load() throws Exception {
		typeface = new Typeface();
		cases = JSON.readTree(Path.of("../protocol/drawing.json").toFile());
	}

	private static ObjectNode node(String id, Map<String, Object> props) {
		return JSON.<ObjectNode>valueToTree(Elements.node(id)).setAll(JSON.<ObjectNode>valueToTree(props));
	}

	private static ObjectNode connector(String id, Map<String, Object> props) {
		return JSON.<ObjectNode>valueToTree(Elements.connector(id, "a", "b"))
			.setAll(JSON.<ObjectNode>valueToTree(props));
	}

	private static Drawing draw(ObjectNode... elements) {
		return Drawing.of(List.of(elements), typeface);
	}

	private static List<Drawing.Text> texts(Drawing drawing) {
		return drawing.marks().stream().filter(Drawing.Text.class::isInstance).map(Drawing.Text.class::cast).toList();
	}

	private static String words(Drawing.Text text) {
		return String.join("", text.runs().stream().map(Run::text).toList());
	}

	private static List<Drawing.Path> paths(Drawing drawing) {
		return drawing.marks().stream().filter(Drawing.Path.class::isInstance).map(Drawing.Path.class::cast).toList();
	}

	/** The commands and numbers of a path. Lines across and down, which only the browser writes, become ordinary ones. */
	private static List<Object> steps(String path) {
		var steps = new ArrayList<>();
		double x = 0;
		double y = 0;
		var matcher = Pattern.compile("([A-Z])([^A-Z]*)").matcher(path);
		while (matcher.find()) {
			var command = matcher.group(1);
			var numbers = new ArrayList<Double>(Arrays.stream(matcher.group(2).split(" "))
				.filter(part -> !part.isEmpty())
				.map(Double::valueOf)
				.toList());
			switch (command) {
				case "H" -> numbers.add(y);
				case "V" -> numbers.addFirst(x);
				default -> {
				}
			}
			steps.add("HV".contains(command) ? "L" : command);
			steps.addAll(numbers);
			if (!numbers.isEmpty()) {
				x = numbers.get(numbers.size() - 2);
				y = numbers.getLast();
			}
		}
		return steps;
	}

	private static void assertSamePath(String actual, String expected) {
		var ours = steps(actual);
		var theirs = steps(expected);
		assertThat(ours).as(actual + " like " + expected).hasSameSizeAs(theirs);
		for (int i = 0; i < ours.size(); i++) {
			if (theirs.get(i) instanceof Double number) {
				assertThat((Double) ours.get(i)).as(actual + " like " + expected).isCloseTo(number, within(0.001));
			}
			else {
				assertThat(ours.get(i)).isEqualTo(theirs.get(i));
			}
		}
	}

	@Test
	void outlinesAreTheSameAsOnTheCanvas() {
		for (var expected : cases.get("outlines")) {
			var w = expected.get("w").doubleValue();
			var h = expected.get("h").doubleValue();
			var outline = Shapes.outline(expected.get("shape").stringValue(), w, h);
			assertSamePath(outline.svg(), expected.get("path").stringValue());
			// What is drawn to PNG and PDF fills the shape too, so its arcs go the right way round.
			var bounds = outline.path().getBounds2D();
			assertThat(List.of(bounds.getX(), bounds.getY(), bounds.getWidth() - w, bounds.getHeight() - h))
				.as(expected.toString())
				.allSatisfy(difference -> assertThat(difference).isCloseTo(0, within(0.001)));
		}
	}

	private static Box box(JsonNode json) {
		return new Box(json.get("shape").stringValue(), json.get("x").doubleValue(), json.get("y").doubleValue(),
				json.get("w").doubleValue(), json.get("h").doubleValue());
	}

	@Test
	void connectorsMeetShapesWhereTheyDoOnTheCanvas() {
		for (var expected : cases.get("connectors")) {
			var ends = Shapes.connectorEnds(box(expected.get("from")), box(expected.get("to")));
			for (var end : Map.of("start", ends.start(), "end", ends.end()).entrySet()) {
				var point = new Point2D.Double(expected.at("/" + end.getKey() + "/x").doubleValue(),
						expected.at("/" + end.getKey() + "/y").doubleValue());
				assertThat(end.getValue().distance(point)).as(expected.toString()).isCloseTo(0, within(0.001));
			}
			var arrow = Shapes.arrow(ends.start(), ends.end());
			assertSamePath(arrow.line().svg(), expected.get("line").stringValue());
			assertSamePath(arrow.head().svg(), expected.get("head").stringValue());
		}
	}

	@Test
	void shapesStackAsTheyDoOnTheCanvas() {
		var elements = cases.at("/stacking/elements")
			.valueStream()
			.map(element -> node(element.get("id").stringValue(), Map.of("z", element.get("z").stringValue())))
			.toArray(ObjectNode[]::new);
		// Elements.node uses the id as the label.
		assertThat(texts(draw(elements)).stream().map(DrawingTest::words))
			.containsExactlyElementsOf(cases.at("/stacking/order").valueStream().map(JsonNode::stringValue).toList());
	}

	private static Color light(String css, String pattern) {
		var matcher = Pattern.compile(pattern, Pattern.DOTALL).matcher(css);
		assertThat(matcher.find()).as(pattern).isTrue();
		return Color.decode(matcher.group(1));
	}

	@Test
	void coloursAreTheLightOnesInTheStylesheets() throws Exception {
		var css = Files.readString(Path.of("../frontend/src/components/canvas/canvas.css"));
		var colors = Pattern.compile("data-color='([a-z]+)'").matcher(css).results().map(found -> found.group(1)).toList();
		assertThat(colors).hasSize(8);
		for (var color : colors) {
			var rule = "data-color='" + color + "'\\][^}]*--shape-%s: light-dark\\((#\\w+)";
			assertThat(Palette.of(color)).isEqualTo(new Palette(light(css, rule.formatted("fill")),
					light(css, rule.formatted("line")), light(css, rule.formatted("text")),
					light(css, rule.formatted("highlight"))));
		}
		var index = Files.readString(Path.of("../frontend/src/index.css"));
		var plain = new Palette(light(index, "--card: (#\\w+)"), light(index, "--muted-foreground: (#\\w+)"),
				light(index, "--heading: (#\\w+)"), null);
		assertThat(Palette.of("slate")).isEqualTo(plain);
		assertThat(Palette.of("unheard")).isEqualTo(plain);
		assertThat(Palette.MISSING).isEqualTo(light(index, "--secondary: (#\\w+)"));
		assertThat(List.of(Palette.MUTED, Palette.HEADING)).containsExactly(plain.line(), plain.text());
	}

	@Test
	void connectorsAreBehindShapesWithTheirLabelsBetween() {
		var a = node("a", Map.of("z", "a0"));
		var b = node("b", Map.of("x", 400, "z", "a1"));
		var drawing = draw(connector("c", Map.of("z", "zz", "label", "calls", "style", "dashed")),
				connector("d", Map.of()), a, b);
		var marks = drawing.marks();
		// A line and a head for each connector, then the label on its box, then two shapes with text.
		assertThat(marks).hasSize(10);
		assertThat(paths(drawing).stream().map(Drawing.Path::dashed)).containsExactly(false, false, true, false, false,
				false, false);
		assertThat(texts(drawing).stream().map(DrawingTest::words)).containsExactly("calls", "a", "b");
		var label = texts(drawing).getFirst();
		assertThat(label.x()).isEqualTo(280);
		assertThat(label.baseline()).isBetween(40.0, 48.0);
		assertThat(drawing.bounds()).isEqualTo(new Rectangle2D.Double(-32, -32, 624, 144));
	}

	@Test
	void connectorLabelsKeepTheirBlankLines() {
		var label = texts(draw(node("a", Map.of("label", "")), node("b", Map.of("x", 400, "label", "")),
				connector("c", Map.of("label", "one\n\ntwo"))));
		assertThat(label.stream().map(DrawingTest::words)).containsExactly("one", "two");
		assertThat(label.getLast().baseline() - label.getFirst().baseline()).isCloseTo(32, within(0.001));
	}

	@Test
	void textIsPlacedByTheKindOfShape() {
		var words = "one\n\ntwo\n";
		var centered = texts(draw(node("a", Map.of("label", words, "shape", "rectangle", "h", 200))));
		// Three lines, the middle one empty, because a break at the end doesn't start another.
		assertThat(centered.stream().map(DrawingTest::words)).containsExactly("one", "two");
		assertThat(centered.getLast().baseline() - centered.getFirst().baseline()).isCloseTo(40, within(0.001));
		assertThat(centered.getFirst().x()).isEqualTo(80);
		assertThat(centered.getFirst().centered()).isTrue();
		assertThat(centered.getFirst().color()).isEqualTo(Palette.HEADING);

		var triangle = texts(draw(node("a", Map.of("label", words, "shape", "triangle", "h", 200))));
		assertThat(triangle.getFirst().baseline() - centered.getFirst().baseline()).isCloseTo(62, within(0.001));

		var box = draw(node("a", Map.of("label", words, "shape", "text", "color", "red")));
		assertThat(paths(box)).isEmpty();
		assertThat(texts(box).getFirst().x()).isEqualTo(12);
		assertThat(texts(box).getFirst().centered()).isFalse();
		assertThat(texts(box).getFirst().color()).isEqualTo(Palette.of("red").text());

		assertThat(texts(draw(node("a", Map.of("label", ""))))).isEmpty();
	}

	@Test
	void groupsAreOutlinesWithTheirTitleAtTheTop() {
		var drawing = draw(node("a", Map.of("shape", "group", "h", 400, "label", "Backend")));
		assertThat(paths(drawing).getFirst().fill()).isNull();
		assertThat(paths(drawing).getFirst().stroke()).isNotNull();
		assertThat(texts(drawing).getFirst().baseline()).isLessThan(40);
	}

	@Test
	void stickyNotesHaveAShadowInsteadOfAnOutline() {
		var paths = paths(draw(node("a", Map.of("shape", "sticky", "color", "yellow"))));
		assertThat(paths).allSatisfy(path -> assertThat(path.stroke()).isNull());
		assertThat(paths.getFirst().fill().getAlpha()).isLessThan(30);
		assertThat(paths.getLast().fill()).isEqualTo(Palette.of("yellow").fill());
	}

	@Test
	void longTextWrapsAndIsNeverCutOff() {
		var label = "several words that need more than one line, and then " + "m".repeat(60);
		var drawing = draw(node("a", Map.of("label", label, "h", 30)));
		var lines = texts(drawing);
		assertThat(lines).hasSizeGreaterThan(5);
		assertThat(lines).allSatisfy(line -> assertThat(typeface.width(line.runs())).isLessThanOrEqualTo(136.5));
		assertThat(String.join("", lines.stream().map(DrawingTest::words).toList()).replace(" ", ""))
			.isEqualTo(label.replace(" ", ""));
		assertThat(drawing.bounds().getMinY()).isLessThan(lines.getFirst().baseline() - 32);
		assertThat(drawing.bounds().getMaxY()).isGreaterThan(lines.getLast().baseline() + 32);

		// Too narrow for any text, which then goes over the sides.
		assertThat(draw(node("a", Map.of("label", "mmm", "w", 1))).bounds().getWidth()).isGreaterThan(70);
	}

	@Test
	void unusualCharactersAreKeptWhenTheyCanBe() {
		var lines = texts(draw(node("a", Map.of("label", "\u0001a\tb 😀 漢字 <&>\u0007", "w", 400))));
		assertThat(lines.stream().map(DrawingTest::words)).containsExactly("a        b 😀 漢字 <&>");
		// Fonts other than Geist fill in for what it doesn't have.
		var runs = typeface.pieces(new Run("a😀b", Style.plain(14)));
		assertThat(runs.stream().map(Typeface.Piece::text)).containsExactly("a", "😀", "b");
		assertThat(runs.get(1).font().getFamily()).isNotEqualTo(runs.getFirst().font().getFamily());
		assertThat(runs.get(2).font()).isEqualTo(runs.getFirst().font());
	}

	/** A style as the shared cases write it, with the size of its line left out. */
	private static String code(Style style, int lineSize) {
		var parts = new ArrayList<String>();
		if (style.bold()) {
			parts.add("b");
		}
		if (style.italic()) {
			parts.add("i");
		}
		if (style.underline()) {
			parts.add("u");
		}
		if (!style.font().equals("geist")) {
			parts.add("f-" + style.font());
		}
		if (style.size() != lineSize) {
			parts.add("s-" + style.size());
		}
		if (style.color() != null) {
			parts.add("c-" + style.color());
		}
		if (style.highlight() != null) {
			parts.add("h-" + style.highlight());
		}
		return String.join(",", parts);
	}

	@Test
	void formatsMeanTheSameAsOnTheCanvas() throws Exception {
		var formats = JSON.readTree(Path.of("../protocol/format.json").toFile());
		for (var group : List.of("valid", "outOfRange")) {
			for (var expected : formats.get(group)) {
				var text = RichText.parse(expected.get("label").stringValue(), expected.get("format").stringValue());
				var lines = text.lines().stream().map(line -> Map.of("size", line.size(), "runs",
						line.runs().stream().map(run -> List.of(run.text(), code(run.style(), line.size()))).toList()));
				assertThat(JSON.<JsonNode>valueToTree(lines.toList())).isEqualTo(expected.get("lines"));
			}
		}
	}

	@Test
	void linesAreAsTallAsTheirLargestTextWithTheLettersLinedUp() {
		var drawing = draw(node("t", Map.of("shape", "text", "w", 500, "label", "Big\nsmall LARGE\nend", "format",
				"0:1 10-15:s-48,f-times")));
		var lines = texts(drawing);
		assertThat(lines.stream().map(DrawingTest::words)).containsExactly("Big", "small LARGE", "end");
		// 32 and 48 pixels, at 20 / 14 each, and then the rest of a plain line.
		assertThat(lines.get(2).baseline() - 8).isBetween((32 + 48) * 20 / 14.0 + 10, (32 + 48) * 20 / 14.0 + 20);
		assertThat(drawing.bounds().getHeight()).isBetween((32 + 48 + 14) * 20 / 14.0 + 16 + 64,
				(32 + 48 + 14) * 20 / 14.0 + 16 + 64 + 5);
	}

	@Test
	void stylesSurviveWrapping() {
		var lines = texts(draw(node("a", Map.of("label", "one two three four five six", "w", 100, "format", "4-18:b"))));
		assertThat(lines).hasSizeGreaterThan(1);
		var bold = lines.stream().flatMap(line -> line.runs().stream()).filter(run -> run.style().bold());
		assertThat(String.join(" ", bold.map(run -> run.text().strip()).toList())).isEqualTo("two three four");
	}

	@Test
	void highlightsAreBehindTheirTextAndColoursReplaceTheShapes() {
		var drawing = draw(node("a", Map.of("shape", "text", "color", "red", "label", "plain marked odd", "format",
				"6-12:c-blue,h-yellow 13-16:h-unheard")));
		var mark = paths(drawing);
		assertThat(mark).hasSize(1);
		assertThat(mark.getFirst().fill()).isEqualTo(Palette.of("yellow").highlight());
		var line = texts(drawing).getFirst();
		assertThat(mark.getFirst().x()).isCloseTo(12 + typeface.width(line.runs().getFirst()), within(0.001));
		assertThat(line.runs().stream().map(line::color)).containsExactly(Palette.of("red").text(),
				Palette.of("blue").text(), Palette.of("red").text(), Palette.of("red").text());

		var centered = draw(node("a", Map.of("label", "all", "format", "0-3:h-green")));
		var bounds = paths(centered).getLast();
		assertThat(bounds.x()).isCloseTo(80 - typeface.width(texts(centered).getFirst().runs()) / 2, within(0.001));
	}

	@Test
	void everyFontHasEveryFace() {
		for (var font : List.of("geist", "arial", "times", "courier", "unheard")) {
			for (var bold : List.of(true, false)) {
				for (var italic : List.of(true, false)) {
					var style = new Style(font, 20, bold, italic, false, null, null);
					assertThat(typeface.width(new Run("Text 漢", style))).isPositive();
					assertThat(typeface.name(style).contains("Bold")).as(typeface.name(style)).isEqualTo(bold);
					assertThat(typeface.name(style).contains("Italic")).as(typeface.name(style)).isEqualTo(italic);
				}
			}
		}
	}

	@Test
	void anEmptyBoardHasNothingToDraw() {
		assertThatThrownBy(() -> draw()).isInstanceOf(ExportFailed.class).hasMessage("This board is empty");
	}
}
