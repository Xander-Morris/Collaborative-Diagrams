package com.collabdiagrams.sync;

import java.util.Arrays;
import java.util.Map;
import java.util.Set;
import java.util.function.Predicate;
import java.util.regex.Pattern;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.DoubleNode;
import tools.jackson.databind.node.IntNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

import static java.util.Map.entry;

/** The properties each kind of element has. Nearly all are required, so stored elements are complete. */
final class ElementSchema {

	private static final Predicate<JsonNode> ID = matching("[A-Za-z0-9_-]{1,40}");

	/** Fractional index that orders elements back to front. */
	private static final Predicate<JsonNode> Z = matching("[0-9A-Za-z]{1,64}");

	private static final Predicate<JsonNode> POSITION = number(-1_000_000, 1_000_000);

	private static final Predicate<JsonNode> SIZE = number(1, 20_000);

	/** Postgres can't store NUL inside jsonb. */
	private static final Predicate<JsonNode> LABEL = value -> value.isString() && value.stringValue().length() <= 500
			&& value.stringValue().indexOf('\0') < 0;

	private static final String STYLE_ATTRIBUTE = "(?:[biu]|s-(?:[89]|[1-8]\\d|9[0-6])|[fch]-[a-z]{1,20})";

	private static final Pattern FORMAT_TOKEN = Pattern.compile("\\d{1,3}:[1-6]|\\d{1,3}-\\d{1,3}:%s(?:,%s){0,6}"
		.formatted(STYLE_ATTRIBUTE, STYLE_ATTRIBUTE));

	/** Enough for 500 letters that all look different. */
	private static final int MAX_FORMAT = 25_000;

	/** How a label looks. {@code richText.ts} in the frontend describes it. */
	private static final Predicate<JsonNode> FORMAT = value -> value.isString()
			&& value.stringValue().length() <= MAX_FORMAT && (value.stringValue().isEmpty() || Arrays
				.stream(value.stringValue().split(" ", -1))
				.allMatch(token -> FORMAT_TOKEN.matcher(token).matches()));

	/** Elements made before "format" existed don't have it, and only pictures and videos have "media" or "youtube". */
	private static final Set<String> OPTIONAL = Set.of("format", "media", "youtube");

	private static final Map<String, Map<String, Predicate<JsonNode>>> KINDS = Map.of(
			"node", Map.ofEntries(
					entry("shape", oneOf("service", "database", "queue", "cache", "client", "external", "group", "text",
							"rectangle", "ellipse", "diamond", "rounded", "triangle", "parallelogram", "hexagon",
							"sticky", "image", "video")),
					entry("x", POSITION), entry("y", POSITION), entry("w", SIZE), entry("h", SIZE),
					entry("label", LABEL), entry("format", FORMAT),
					entry("color", matching("[a-z]{1,20}")),
					// A file from MediaStore. One the board doesn't have just can't be seen.
					entry("media", matching("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")),
					// The id of a video there, for a video that isn't a file.
					entry("youtube", matching("[A-Za-z0-9_-]{11}")),
					entry("z", Z)),
			"connector", Map.of(
					"from", ID, "to", ID,
					"label", LABEL,
					"style", oneOf("solid", "dashed"),
					"z", Z));

	private ElementSchema() {
	}

	static boolean isId(JsonNode value) {
		return ID.test(value);
	}

	static boolean isPosition(JsonNode value) {
		return POSITION.test(value);
	}

	static boolean isSize(JsonNode value) {
		return SIZE.test(value);
	}

	/** Returns the element in canonical form. */
	static ObjectNode validateNew(ObjectNode element) {
		var kind = element.path("kind").stringValue("");
		var props = KINDS.get(kind);
		if (props == null) {
			throw OpRejected.invalid("Unknown element kind");
		}
		if (!ID.test(element.path("id"))) {
			throw OpRejected.invalid("Invalid element id");
		}
		var names = props.keySet().stream().filter(name -> !OPTIONAL.contains(name) || element.has(name)).toList();
		if (element.size() != names.size() + 2) {
			throw OpRejected.invalid("A " + kind + " needs exactly these properties: " + names);
		}
		var result = JsonNodeFactory.instance.objectNode();
		result.set("id", element.get("id"));
		result.set("kind", element.get("kind"));
		names.forEach(name -> result.set(name, check(props, name, element.path(name))));
		return result;
	}

	/** Returns the properties in canonical form. Id and kind can't change, so they count as unknown here. */
	static ObjectNode validateUpdate(ObjectNode current, ObjectNode update) {
		if (update.isEmpty()) {
			throw OpRejected.invalid("An update needs at least one property");
		}
		var props = KINDS.get(current.get("kind").stringValue());
		var result = JsonNodeFactory.instance.objectNode();
		update.properties().forEach(entry -> result.set(entry.getKey(), check(props, entry.getKey(), entry.getValue())));
		return result;
	}

	private static JsonNode check(Map<String, Predicate<JsonNode>> props, String name, JsonNode value) {
		var rule = props.get(name);
		if (rule == null || !rule.test(value)) {
			throw OpRejected.invalid("Invalid property: " + name.substring(0, Math.min(name.length(), 40)));
		}
		if (!value.isNumber()) {
			return value;
		}
		// 1, 1.0 and 1e0 become the same node, so state read back from jsonb equals the state in memory. Every allowed
		// range fits an int.
		var number = value.doubleValue();
		return number == Math.rint(number) ? IntNode.valueOf((int) number) : DoubleNode.valueOf(number);
	}

	private static Predicate<JsonNode> matching(String regex) {
		var pattern = Pattern.compile(regex);
		return value -> value.isString() && pattern.matcher(value.stringValue()).matches();
	}

	private static Predicate<JsonNode> oneOf(String... options) {
		var allowed = Set.of(options);
		return value -> value.isString() && allowed.contains(value.stringValue());
	}

	private static Predicate<JsonNode> number(double min, double max) {
		return value -> value.isNumber() && value.doubleValue() >= min && value.doubleValue() <= max;
	}
}
