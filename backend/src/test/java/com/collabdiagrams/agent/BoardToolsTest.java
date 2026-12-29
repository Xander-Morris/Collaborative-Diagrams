package com.collabdiagrams.agent;

import java.awt.geom.Rectangle2D;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import com.collabdiagrams.IntegrationTest;
import com.collabdiagrams.TestClient;
import com.collabdiagrams.sync.Elements;
import com.collabdiagrams.sync.SyncClient;
import io.modelcontextprotocol.spec.McpSchema;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

import static com.collabdiagrams.agent.AgentClient.connection;
import static com.collabdiagrams.agent.AgentClient.shape;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** What an AI can do, through a real client. */
class BoardToolsTest extends IntegrationTest {

	private TestClient ada;

	private String board;

	private AgentClient ai;

	@BeforeEach
	void connect() {
		ada = account("Ada");
		board = ada.createBoard("Plan");
		ai = new AgentClient(port, ada);
	}

	@AfterEach
	void disconnect() {
		ai.close();
	}

	private SyncClient watch() {
		var watching = SyncClient.join(port, ada, board, null);
		watching.next("welcome");
		assertThat(watching.nextPresence().get("people").size()).isZero();
		return watching;
	}

	private JsonNode read() {
		return ai.use("read_board", Map.of("board", board));
	}

	private JsonNode find(String id) {
		return read().get("shapes").valueStream().filter(shape -> shape.get("id").stringValue().equals(id)).findFirst()
			.orElseThrow();
	}

	private static Map<String, Object> with(Map<String, Object> shape, String name, Object value) {
		var copy = new HashMap<>(shape);
		copy.put(name, value);
		return copy;
	}

	@Test
	void peopleWatchADiagramGrow() {
		var watching = watch();
		var done = ai.use("draw_diagram", Map.of("board", board,
				"groups", List.of(Map.of("id", "backend", "label", "Backend", "color", "blue")),
				"shapes", List.of(shape("db"), with(shape("api"), "group", "backend"),
						with(shape("note"), "shape", "sticky")),
				"connections", List.of(with(connection("api", "db"), "dashed", true),
						Map.of("from", "note", "to", "backend")),
				"direction", "right"));
		assertThat(done.get("result").stringValue()).contains("3 shapes and 2 connections");
		assertThat(done.get("link").stringValue()).isEqualTo("http://localhost:" + port + "/boards/" + board);

		var arrived = watching.nextPresence().at("/people/0");
		assertThat(arrived.get("displayName").stringValue()).isEqualTo("Ada's AI");
		assertThat(arrived.get("ai").booleanValue()).isTrue();
		var there = new ArrayList<String>();
		for (int i = 0; i < 6; i++) {
			var pointed = watching.nextPresence();
			assertThat(pointed.get("from")).isEqualTo(arrived.get("connectionId"));
			assertThat(pointed.at("/cursor/x").isNumber()).isTrue();
			// One thing at a time.
			var changes = watching.next("committed").get("changes");
			assertThat(changes.size()).isEqualTo(1);
			var element = changes.at("/0/element");
			if (element.get("kind").stringValue().equals("connector")) {
				assertThat(there).contains(element.get("from").stringValue(), element.get("to").stringValue());
			}
			there.add(element.get("id").stringValue());
		}
		assertThat(there).startsWith("backend").contains("api", "db", "note").hasSize(6);
		assertThat(find("note").get("color").stringValue()).isEqualTo("yellow");
		assertThat(find("api").get("color").stringValue()).isEqualTo("slate");
		assertThat(read().get("connections").valueStream().map(each -> each.get("style").stringValue()))
			.containsExactlyInAnyOrder("dashed", "solid");
		watching.drop();
	}

	@Test
	void anAiLeavesAWhileAfterItsLastEdit() {
		var watching = watch();
		ai.draw(board, List.of(shape("a")), List.of());
		assertThat(watching.nextPresence().get("people").size()).isEqualTo(1);
		assertThat(watching.nextPresence().get("type").stringValue()).isEqualTo("presence");
		assertThat(watching.nextPresence().get("people").size()).isZero();
		// And comes back for more.
		ai.draw(board, List.of(shape("b")), List.of());
		assertThat(watching.nextPresence().get("people").size()).isEqualTo(1);
		watching.drop();
	}

	@Test
	void peopleCanEditWhileAnAiDraws() {
		var watching = watch();
		var shapes = IntStream.range(0, 20).mapToObj(i -> shape("ai" + i)).toList();
		var drawing = Thread.startVirtualThread(() -> ai.draw(board, shapes, List.of()));
		for (int i = 0; i < 20; i++) {
			watching.submit(Elements.op(Elements.create(Elements.node("ada" + i))));
		}
		var seen = IntStream.range(0, 40)
			.mapToObj(_ -> watching.next("committed").at("/changes/0/element/id").stringValue())
			.collect(Collectors.toSet());
		assertThat(seen).hasSize(40);
		assertThat(drawing).satisfies(Thread::join);
		assertThat(read().get("shapes").valueStream().map(shape -> shape.get("id").stringValue()))
			.containsExactlyInAnyOrderElementsOf(seen);
		watching.drop();
	}

	@Test
	void anAiFindsAndMakesBoards() {
		var made = ai.use("create_board", Map.of("title", "  From an article "));
		assertThat(made.get("title").stringValue()).isEqualTo("From an article");
		assertThat(made.get("role").stringValue()).isEqualTo("owner");
		assertThat(ada.get("/api/boards/" + made.get("id").stringValue()).status()).isEqualTo(200);
		assertThat(ai.use("list_boards", Map.of()).get("boards").valueStream().map(each -> each.get("title").stringValue()))
			.containsExactly("From an article", "Plan");
		assertThat(ai.refused("create_board", Map.of("title", " "))).contains("1 to 120 characters");
		assertThat(ai.refused("create_board", Map.of("title", "x".repeat(121)))).contains("1 to 120 characters");
	}

	@Test
	void anAiCanOnlyDoWhatItsPersonCan() {
		var lin = account("Lin");
		try (var lins = new AgentClient(port, lin)) {
			var drawing = Map.of("board", board, "shapes", List.of(shape("a")));
			assertThat(lins.refused("read_board", Map.of("board", board))).isEqualTo("That didn't work.\nBoard not found");
			assertThat(lins.refused("draw_diagram", drawing)).isEqualTo("That didn't work.\nBoard not found");

			ada.patch("/api/boards/" + board, Map.of("linkAccess", "viewer"));
			assertThat(lins.use("read_board", Map.of("board", "http://localhost/boards/" + board)).get("title").stringValue())
				.isEqualTo("Plan");
			assertThat(lins.refused("draw_diagram", drawing)).contains("editor role");
			assertThat(lins.refused("change_shapes", Map.of("board", board, "changes", List.of()))).contains("editor role");
			assertThat(lins.refused("delete_shapes", Map.of("board", board, "ids", List.of()))).contains("editor role");
		}
		assertThat(ai.refused("read_board", Map.of("board", "Plan"))).contains("isn't a board's id");
	}

	@Test
	void losingAccessStopsAnAiHalfway() {
		ada.patch("/api/boards/" + board, Map.of("linkAccess", "editor"));
		var watching = watch();
		var lin = account("Lin");
		try (var lins = new AgentClient(port, lin)) {
			var shapes = IntStream.range(0, 60).mapToObj(i -> shape("s" + i)).toList();
			var refused = new CompletableFuture<String>();
			Thread.startVirtualThread(
					() -> refused.complete(lins.refused("draw_diagram", Map.of("board", board, "shapes", shapes))));
			watching.next("committed");
			ada.patch("/api/boards/" + board, Map.of("linkAccess", "none"));
			assertThat(refused.orTimeout(20, TimeUnit.SECONDS).join())
				.containsAnyOf("Lost contact with the board", "can't edit this board");
		}
		assertThat(read().get("shapes").size()).isBetween(1, 59);
		watching.drop();
	}

	@Test
	void aMistakeDrawsNothing() {
		ai.draw(board, List.of(shape("old"), shape("older")), List.of(connection("old", "older")));
		var wire = read().at("/connections/0/id").stringValue();
		var a = shape("a");
		var many = IntStream.range(0, 61).mapToObj(i -> shape("s" + i)).toList();
		var tooMany = IntStream.range(0, 121).mapToObj(_ -> connection("a", "old")).toList();
		record Mistake(List<?> shapes, List<?> groups, List<?> connections, String reason) {
		}
		for (var mistake : List.of(new Mistake(List.of(), List.of(), List.of(), "at least one shape"),
				new Mistake(many, List.of(), List.of(), "at most 60"),
				new Mistake(List.of(a), List.of(), tooMany, "at most 120"),
				new Mistake(List.of(shape("a b")), List.of(), List.of(), "can't be an id"),
				new Mistake(List.of(a, a), List.of(), List.of(), "used already"),
				new Mistake(List.of(shape("old")), List.of(), List.of(), "used already"),
				new Mistake(List.of(shape(wire)), List.of(), List.of(), "used already"),
				new Mistake(List.of(with(a, "label", "x".repeat(301))), List.of(), List.of(), "up to 300"),
				new Mistake(List.of(with(a, "label", "\0")), List.of(), List.of(), "up to 300"),
				new Mistake(List.of(with(a, "color", "beige")), List.of(), List.of(), "no color 'beige'"),
				new Mistake(List.of(with(a, "shape", "blob")), List.of(), List.of(), "no shape 'blob'"),
				new Mistake(List.of(with(a, "group", "g")), List.of(), List.of(), "isn't one of the groups"),
				new Mistake(List.of(a), List.of(shape("g")), List.of(), "no shapes in it"),
				new Mistake(List.of(a), List.of(), List.of(connection("a", "b")), "refers to 'b'"),
				new Mistake(List.of(a), List.of(), List.of(connection("a", wire)), "refers to '" + wire),
				new Mistake(List.of(a), List.of(), List.of(connection("a", "a")), "to itself"),
				new Mistake(List.of(a), List.of(), List.of(connection("a", "old"), connection("a", "old")), "repeats"))) {
			assertThat(ai.refused("draw_diagram", Map.of("board", board, "shapes", mistake.shapes(), "groups",
					mistake.groups(), "connections", mistake.connections())))
				.contains(mistake.reason());
		}
		assertThat(read().get("shapes").size()).isEqualTo(2);
	}

	@Test
	void aGroupOnTheBoardTakesMoreShapes() {
		ai.use("draw_diagram",
				Map.of("board", board, "groups", List.of(shape("g"), shape("h")), "shapes",
						List.of(with(shape("a"), "group", "g"), with(shape("b"), "group", "h")), "connections",
						List.of(connection("a", "b"))));
		var before = find("g");
		var done = ai.use("draw_diagram",
				Map.of("board", board, "groups", List.of(shape("i")), "shapes",
						List.of(with(shape("c"), "group", "g"), with(shape("d"), "group", "g"), with(shape("e"), "group", "h"),
								with(shape("f"), "group", "i"), shape("alone")),
						"connections", List.of(connection("c", "d"), connection("a", "c"), connection("e", "alone"))));
		assertThat(done.get("result").stringValue()).startsWith("Drew 5 shapes and 3 connections");
		assertThat(area("g").getHeight() * area("g").getWidth())
			.isGreaterThan(before.get("h").doubleValue() * before.get("w").doubleValue());
		assertThat(List.of("a", "c", "d")).allMatch(id -> area("g").contains(area(id)));
		assertThat(List.of("b", "e")).allMatch(id -> area("h").contains(area(id)));
		assertThat(area("i").contains(area("f"))).isTrue();
		assertThat(List.of(area("h"), area("i"), area("alone"))).noneMatch(area("g")::intersects);
		assertThat(area("h").intersects(area("i"))).isFalse();

		// Only into groups, and it says when something else had to move.
		ai.draw(board, List.of(shape("wall")), List.of());
		var g = area("g");
		change(Map.of("id", "wall", "x", g.getX(), "y", g.getMaxY() + 30, "w", 3000));
		change(Map.of("id", "alone", "x", g.getMaxX() + 30, "y", g.getY(), "h", 3000));
		var crowded = ai.use("draw_diagram", Map.of("board", board, "shapes", List.of(with(shape("z"), "group", "g"))));
		assertThat(crowded.get("result").stringValue()).contains("others to make room");
		assertThat(ai.refused("draw_diagram",
				Map.of("board", board, "shapes", List.of(with(shape("y"), "group", "wall")))))
			.contains("isn't one of the groups");
	}

	private Rectangle2D area(String id) {
		var shape = find(id);
		return new Rectangle2D.Double(shape.get("x").doubleValue(), shape.get("y").doubleValue(),
				shape.get("w").doubleValue(), shape.get("h").doubleValue());
	}

	@Test
	void shapesChangeOnlyWhereAsked() {
		ai.draw(board, List.of(shape("a"), shape("b")), List.of(connection("a", "b")));
		var before = find("a");
		change(Map.of("id", "a", "x", 500, "y", -20.5, "color", "red"));
		var moved = find("a");
		assertThat(moved.get("x").doubleValue()).isEqualTo(500);
		assertThat(moved.get("y").doubleValue()).isEqualTo(-20.5);
		assertThat(moved.get("color").stringValue()).isEqualTo("red");
		assertThat(moved.get("label")).isEqualTo(before.get("label"));

		// Grows for its new text, unless told otherwise.
		change(Map.of("id", "a", "label", "many words ".repeat(20)));
		assertThat(find("a").get("h").doubleValue()).isGreaterThan(before.get("h").doubleValue());
		change(Map.of("id", "a", "shape", "diamond", "w", 90, "h", 40));
		assertThat(find("a").get("shape").stringValue()).isEqualTo("diamond");
		assertThat(find("a").get("w").doubleValue()).isEqualTo(90);

		var wire = read().at("/connections/0/id").stringValue();
		change(Map.of("id", wire, "label", "calls"));
		assertThat(read().at("/connections/0/label").stringValue()).isEqualTo("calls");

		for (var mistake : Map.of("Say what to change", Map.of("id", "a"), "id 'z'", Map.of("id", "z", "x", 1), "Only the label",
				Map.of("id", wire, "color", "red"), "x has to be", Map.of("id", "a", "x", 2e6), "y has to be",
				Map.of("id", "a", "y", -2e6))
			.entrySet()) {
			assertThat(ai.refused("change_shapes", Map.of("board", board, "changes",
					List.of(Map.of("id", "b", "x", 9999), mistake.getValue()))))
				.contains(mistake.getKey());
		}
		assertThat(find("b").get("x").doubleValue()).isNotEqualTo(9999);
		assertThat(ai.refused("change_shapes", Map.of("board", board, "changes", List.of()))).contains("1 to 60");
		assertThat(ai.refused("change_shapes",
				Map.of("board", board, "changes", Collections.nCopies(61, Map.of("id", "a", "x", 1)))))
			.contains("1 to 60");
	}

	private void change(Map<String, Object> change) {
		ai.use("change_shapes", Map.of("board", board, "changes", List.of(change)));
	}

	@Test
	void newTextLosesTheOldFormatting() {
		var watching = watch();
		var bold = new HashMap<>(Elements.node("a"));
		bold.put("format", "0-1:b");
		watching.submit(Elements.op(Elements.create(bold)));
		watching.next("committed");
		change(Map.of("id", "a", "label", "New"));
		assertThat(watching.next("committed").at("/changes/0/props/format").stringValue()).isEmpty();
		watching.drop();
	}

	@Test
	void deletingAShapeTakesItsConnections() {
		ai.draw(board, List.of(shape("a"), shape("b"), shape("c")), List.of(connection("a", "b"), connection("b", "c")));
		var wire = read().at("/connections/0/id").stringValue();
		ai.use("delete_shapes", Map.of("board", board, "ids", List.of(wire)));
		assertThat(read().get("connections").size()).isEqualTo(1);
		ai.use("delete_shapes", Map.of("board", board, "ids", List.of("b", "c")));
		assertThat(read().get("connections").size()).isZero();
		assertThat(read().get("shapes").size()).isEqualTo(1);
		assertThat(ai.refused("delete_shapes", Map.of("board", board, "ids", List.of("a", "b")))).contains("id 'b'");
		assertThat(ai.refused("delete_shapes", Map.of("board", board, "ids", List.of()))).contains("1 to 60");
		assertThat(ai.refused("delete_shapes",
				Map.of("board", board, "ids", Collections.nCopies(61, "a")))).contains("1 to 60");
	}

	@Test
	void aLargeBoardIsReadInPart() {
		var watching = watch();
		var creates = IntStream.range(0, 401).mapToObj(i -> Elements.create(Elements.node("n" + i))).toList();
		watching.submit(creates);
		watching.next("committed");
		assertThat(read().get("shapes").size()).isEqualTo(400);
		assertThat(read().get("note").stringValue()).startsWith("1 more");
		watching.drop();
	}

	@Test
	void theLinkPromptSaysWhereToDraw() {
		assertThat(prompt(Map.of("url", "https://example.com/post"))).contains("https://example.com/post", "create_board");
		assertThat(prompt(Map.of("url", "https://example.com/post", "board", " "))).contains("create_board");
		assertThat(prompt(Map.of("url", "https://example.com/post", "board", board))).contains("read_board: " + board);
	}

	private String prompt(Map<String, Object> arguments) {
		var messages = ai.mcp().getPrompt(McpSchema.GetPromptRequest.builder("map_link").arguments(arguments).build()).messages();
		return ((McpSchema.TextContent) messages.getFirst().content()).text();
	}

	@Test
	void whatGoesWrongInsideStaysThere() {
		var tools = new BoardTools(null, null, null, null);
		assertThatThrownBy(tools::listBoards).rootCause().hasMessage("Something went wrong on the server. Try again later");
	}

	@Test
	void nothingLetsAnAiShareOrDeleteBoards() {
		assertThat(ai.mcp().listTools().tools().stream().map(McpSchema.Tool::name)).containsExactlyInAnyOrder("list_boards",
				"create_board", "read_board", "draw_diagram", "change_shapes", "delete_shapes");
	}
}
