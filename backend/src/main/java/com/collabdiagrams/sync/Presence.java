package com.collabdiagrams.sync;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

/**
 * Where someone is pointing and what they are dragging at this moment. Passed on to others but never stored. Each one
 * replaces the last, so losing one does no harm.
 *
 * @param cursor null when the pointer is off the canvas
 * @param drag the position and size of each shape being moved
 */
record Presence(ObjectNode cursor, ArrayNode drag) {

	private static final int MAX_DRAGGED = 200;

	/** Leaves out anything malformed. Copies only known fields, since the result goes to other people. */
	static Presence parse(JsonNode message) {
		var cursor = message.path("cursor");
		var drag = JsonNodeFactory.instance.arrayNode();
		for (var frame : message.path("drag")) {
			if (drag.size() < MAX_DRAGGED && ElementSchema.isId(frame.path("id")) && isPoint(frame)
					&& ElementSchema.isSize(frame.path("w")) && ElementSchema.isSize(frame.path("h"))) {
				drag.add(copy(frame, "id", "x", "y", "w", "h"));
			}
		}
		return new Presence(isPoint(cursor) ? copy(cursor, "x", "y") : null, drag);
	}

	Presence withoutDrag() {
		return new Presence(cursor, JsonNodeFactory.instance.arrayNode());
	}

	private static boolean isPoint(JsonNode json) {
		return ElementSchema.isPosition(json.path("x")) && ElementSchema.isPosition(json.path("y"));
	}

	private static ObjectNode copy(JsonNode from, String... fields) {
		var result = JsonNodeFactory.instance.objectNode();
		for (var field : fields) {
			result.set(field, from.get(field));
		}
		return result;
	}
}
