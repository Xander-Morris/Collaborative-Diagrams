package com.collabdiagrams.agent;

import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.regex.Pattern;

import com.collabdiagrams.web.ApiException;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.annotation.JsonPropertyDescription;

/** What an AI wants drawn: what there is and how it connects, but not where. */
record Diagram(List<Shape> shapes, List<Group> groups, List<Connection> connections) {

	static final int MAX_SHAPES = 60;

	static final int MAX_CONNECTIONS = 120;

	static final int MAX_LABEL = 300;

	/** Those that hold text well. Boards know a few more. */
	static final List<String> KINDS = List.of("rectangle", "rounded", "ellipse", "diamond", "hexagon", "parallelogram",
			"database", "sticky", "text");

	static final List<String> COLORS = List.of("slate", "red", "orange", "yellow", "green", "teal", "blue", "purple",
			"pink");

	private static final Pattern ID = Pattern.compile("[A-Za-z0-9_-]{1,40}");

	record Shape(
			@JsonPropertyDescription("A short name to refer to it by, such as api-gateway. Letters, digits, - and _ only, and not yet used on this board") String id,
			@JsonPropertyDescription("The text on it. A few words, or a sentence at most") String label,
			@JsonProperty(required = false) @JsonPropertyDescription("rectangle, rounded (the default), ellipse, diamond (a decision), hexagon, parallelogram (input or output), database (a cylinder), sticky (a note), or text (no outline)") String shape,
			@JsonProperty(required = false) @JsonPropertyDescription("slate (plain, the default), red, orange, yellow, green, teal, blue, purple, or pink. Use one color for one kind of thing") String color,
			@JsonProperty(required = false) @JsonPropertyDescription("The id of the group it belongs in, from this diagram or already on the board") String group) {

		String kind() {
			return Objects.requireNonNullElse(shape, "rounded");
		}
	}

	record Group(
			@JsonPropertyDescription("A short name to refer to it by, as for shapes") String id,
			@JsonPropertyDescription("Its title") String label,
			@JsonProperty(required = false) @JsonPropertyDescription("As for shapes") String color) {
	}

	record Connection(
			@JsonPropertyDescription("The id of a shape or group, from this diagram or already on the board") String from,
			@JsonPropertyDescription("The id that the arrow points to") String to,
			@JsonProperty(required = false) @JsonPropertyDescription("One to three words, such as reads from") String label,
			@JsonProperty(required = false) @JsonPropertyDescription("Dashed instead of solid, for something weaker or optional") Boolean dashed) {

		String text() {
			return Objects.requireNonNullElse(label, "");
		}

		String style() {
			return Boolean.TRUE.equals(dashed) ? "dashed" : "solid";
		}
	}

	Diagram {
		groups = Objects.requireNonNullElse(groups, List.of());
		connections = Objects.requireNonNullElse(connections, List.of());
	}

	/**
	 * Checks all of it before anything is drawn, so that a mistake never leaves half a diagram. The reasons are written for
	 * the AI, which can fix them and try again. The tool's schema has already refused anything that is missing.
	 *
	 * @param shapes the ids of shapes already on the board
	 * @param boxes which of those are groups
	 * @param others every other id there
	 */
	void check(Set<String> shapes, Set<String> boxes, Set<String> others) {
		require(!this.shapes.isEmpty(), "Give at least one shape");
		require(this.shapes.size() <= MAX_SHAPES,
				"Draw at most " + MAX_SHAPES + " shapes at once. Leave out details, or draw the rest afterwards");
		require(connections.size() <= MAX_CONNECTIONS, "Draw at most " + MAX_CONNECTIONS + " connections at once");
		var known = new HashSet<>(shapes);
		for (var group : groups) {
			checkNew(group.id(), group.label(), group.color(), known, others);
		}
		var named = groups.stream().map(Group::id).toList();
		for (var shape : this.shapes) {
			checkNew(shape.id(), shape.label(), shape.color(), known, others);
			checkKind(shape.kind());
			require(shape.group() == null || named.contains(shape.group()) || boxes.contains(shape.group()),
					"Shape '" + shape.id() + "' is in group '" + shape.group()
							+ "', which isn't one of the groups given or on the board");
		}
		for (var group : named) {
			require(this.shapes.stream().anyMatch(shape -> group.equals(shape.group())),
					"Group '" + group + "' has no shapes in it");
		}
		var pairs = new HashSet<List<String>>();
		for (int i = 0; i < connections.size(); i++) {
			var connection = connections.get(i);
			var which = "Connection " + (i + 1);
			for (var end : new String[] { connection.from(), connection.to() }) {
				require(known.contains(end),
						which + " refers to '" + end + "', which isn't in this diagram or on the board");
			}
			require(!connection.from().equals(connection.to()), which + " goes from a shape to itself");
			require(pairs.add(List.of(connection.from(), connection.to())),
					which + " repeats an earlier one. Put both labels on one connection");
			checkLabel(connection.text());
		}
	}

	/** Only the shapes that go in this group, without the group. */
	Diagram within(String group) {
		return new Diagram(shapes.stream()
			.filter(shape -> group.equals(shape.group()))
			.map(shape -> new Shape(shape.id(), shape.label(), shape.shape(), shape.color(), null))
			.toList(), null, connections);
	}

	/** The rest, without the shapes that go in these groups. */
	Diagram without(Set<String> boxes) {
		return new Diagram(shapes.stream().filter(shape -> shape.group() == null || !boxes.contains(shape.group())).toList(),
				groups, connections);
	}

	private static void checkNew(String id, String label, String color, Set<String> known, Set<String> others) {
		require(ID.matcher(id).matches(),
				"'" + id + "' can't be an id. Use 1 to 40 letters, digits, - and _");
		require(!others.contains(id) && known.add(id), "The id '" + id + "' is used already. Choose another");
		checkLabel(label);
		checkColor(color);
	}

	static void checkLabel(String label) {
		require(label.length() <= MAX_LABEL && label.indexOf('\0') < 0,
				"Labels can have up to " + MAX_LABEL + " characters. Shorten '"
						+ label.substring(0, Math.min(40, label.length())) + "'");
	}

	static void checkKind(String kind) {
		require(KINDS.contains(kind), "There is no shape '" + kind + "'. Use one of " + KINDS);
	}

	/** @param color null to leave it as it is */
	static void checkColor(String color) {
		require(color == null || COLORS.contains(color), "There is no color '" + color + "'. Use one of " + COLORS);
	}

	static void require(boolean fine, String otherwise) {
		if (!fine) {
			throw ApiException.badRequest(otherwise);
		}
	}
}
