package com.collabdiagrams.sync;

import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

import com.collabdiagrams.sync.OpRejected.Reason;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import static com.collabdiagrams.sync.Elements.connector;
import static com.collabdiagrams.sync.Elements.create;
import static com.collabdiagrams.sync.Elements.delete;
import static com.collabdiagrams.sync.Elements.node;
import static com.collabdiagrams.sync.Elements.update;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

class BoardStateTest {

	private static final JsonMapper JSON = JsonMapper.shared();

	/** The same cases run against the TypeScript client. */
	@TestFactory
	Stream<DynamicTest> sharedProtocolCases() {
		var cases = JSON.readTree(Path.of("../protocol/resolve.json").toFile());
		assertThat(cases.size()).isPositive();
		return cases.valueStream().map(test -> DynamicTest.dynamicTest(test.get("name").stringValue(), () -> {
			var state = new BoardState();
			state.apply(test.get("state")
				.valueStream()
				.<Change>map(e -> new Change.Create(e.get("id").stringValue(), (ObjectNode) e))
				.toList());
			var before = JSON.valueToTree(state.elements());
			var requested = Change.parse(test.get("changes"));
			if (test.has("rejected")) {
				var rejection = catchThrowableOfType(OpRejected.class, () -> state.resolve(requested));
				assertThat(rejection.reason.code).isEqualTo(test.get("rejected").stringValue());
				return;
			}
			var resolved = state.resolve(requested);
			assertThat(JSON.<JsonNode>valueToTree(state.elements())).isEqualTo(before);
			assertThat((JsonNode) Change.toJson(resolved)).isEqualTo(test.get("resolved"));
			state.apply(resolved);
			assertThat(JSON.<JsonNode>valueToTree(state.elements())).isEqualTo(test.get("after"));
		}));
	}

	@Test
	void malformedElementsAreInvalid() {
		var bad = Map.<String, Object>of("kind", "blob", "shape", "star", "x", "1", "y", 1e9, "w", 0, "h", -5, "label",
				"nul\0", "color", "#ff0000", "z", "");
		assertInvalid(List.of(create(with("a", "id", "not an id"))));
		assertInvalid(List.of(create(with("a", "label", 5))));
		assertInvalid(List.of(create(with("a", "label", "x".repeat(501)))));
		assertInvalid(List.of(create(with("a", "shape", 5))));
		assertInvalid(List.of(create(with("a", "color", 5))));
		bad.forEach((prop, value) -> {
			var element = new HashMap<>(node("a"));
			element.put(prop, value);
			assertInvalid(List.of(create(element)));
		});
		var missing = new HashMap<>(node("a"));
		missing.remove("label");
		assertInvalid(List.of(create(missing)));
		var extra = new HashMap<>(node("a"));
		extra.put("evil", true);
		assertInvalid(List.of(create(extra)));
	}

	@Test
	void formatsAreOptionalAndOnlyForShapes() {
		var formats = JSON.readTree(Path.of("../protocol/format.json").toFile());
		for (var format : formats.findValuesAsString("format")) {
			var state = new BoardState();
			state.apply(state.resolve(Change.parse(JSON.valueToTree(List.of(create(with("a", "format", format)),
					create(node("b")), update("b", "format", format))))));
			assertThat(state.elements()).allSatisfy(
					element -> assertThat(element.get("format").stringValue()).isEqualTo(format));
		}
		for (var format : formats.get("invalid")) {
			assertInvalid(List.of(create(with("a", "format", format.stringValue()))));
		}
		assertInvalid(List.of(create(with("a", "format", 5))));
		assertInvalid(List.of(create(with("a", "format", "0-5:b ".repeat(5000) + "0-5:b"))));
		var labelled = new HashMap<>(connector("ab", "a", "b"));
		labelled.put("format", "");
		assertInvalid(List.of(create(node("a")), create(node("b")), create(labelled)));
	}

	@Test
	void updatesCannotChangeIdentityOrBreakConnectors() {
		var base = List.of(create(node("a")), create(node("b")), create(connector("ab", "a", "b")));
		for (var change : List.of(update("a", "id", "z"), update("a", "kind", "connector"), update("a", "from", "b"),
				update("ab", "to", "a"), update("ab", "to", "ab"), update("ab", "from", "ab"),
				Map.<String, Object>of("type", "update", "id", "a", "props", Map.of()))) {
			assertInvalid(Stream.concat(base.stream(), Stream.of(change)).toList());
		}
	}

	@Test
	void malformedChangesAreInvalid() {
		for (var changes : List.of("{}", "[]", "[1]", "[{\"type\":\"explode\"}]", "[{\"type\":\"update\",\"id\":\"a\"}]",
				"[{\"type\":\"delete\"}]", "[{\"type\":\"delete\",\"id\":5}]",
				"[" + "{\"type\":\"delete\",\"id\":\"a\"},".repeat(1000) + "{\"type\":\"delete\",\"id\":\"a\"}]")) {
			var rejection = catchThrowableOfType(OpRejected.class, () -> Change.parse(JSON.readTree(changes)));
			assertThat(rejection.reason).isEqualTo(Reason.INVALID);
		}
	}

	@Test
	void aFullBoardTakesNoMoreElementsButCanStillBeEdited() {
		var state = new BoardState();
		for (int i = 0; i < BoardState.MAX_ELEMENTS; i++) {
			state.apply(Change.parse(JSON.valueToTree(List.of(create(node("n" + i))))));
		}
		var full = catchThrowableOfType(OpRejected.class,
				() -> state.resolve(Change.parse(JSON.valueToTree(List.of(create(node("more")))))));
		assertThat(full.reason).isEqualTo(Reason.CONFLICT);
		// Making room in the same operation is fine.
		assertThat(state.resolve(Change.parse(JSON.valueToTree(List.of(delete("n0"), create(node("more")))))))
			.hasSize(2);

		// Boards filled under a higher limit keep working.
		state.apply(Change.parse(JSON.valueToTree(List.of(create(node("over"))))));
		assertThat(state.resolve(Change.parse(JSON.valueToTree(List.of(update("n0", "x", 5)))))).hasSize(1);
	}

	private static Map<String, Object> with(String id, String prop, Object value) {
		var element = new HashMap<>(node(id));
		element.put(prop, value);
		return element;
	}

	private static void assertInvalid(List<Map<String, Object>> changes) {
		var rejection = catchThrowableOfType(OpRejected.class,
				() -> new BoardState().resolve(Change.parse(JSON.valueToTree(changes))));
		assertThat(rejection).as("%s", changes).isNotNull();
		assertThat(rejection.reason).as("%s", changes).isEqualTo(Reason.INVALID);
	}
}
