package com.collabdiagrams.sync;

import java.util.ArrayList;
import java.util.List;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

/** One step of an operation. The JSON held here is never modified after parsing. */
sealed interface Change {

	int MAX_PER_OP = 1000;

	record Create(String id, ObjectNode element) implements Change {
	}

	record Update(String id, ObjectNode props) implements Change {
	}

	record Delete(String id) implements Change {
	}

	/** Checks shape only. {@link BoardState#resolve} checks values against the schema and the board. */
	static List<Change> parse(JsonNode json) {
		if (!(json instanceof ArrayNode array) || array.isEmpty() || array.size() > MAX_PER_OP) {
			throw OpRejected.invalid("changes must be a list of 1 to " + MAX_PER_OP);
		}
		var changes = new ArrayList<Change>(array.size());
		for (var item : array) {
			changes.add(switch (text(item, "type")) {
				case "create" -> {
					var element = object(item, "element");
					yield new Create(text(element, "id"), element);
				}
				case "update" -> new Update(text(item, "id"), object(item, "props"));
				case "delete" -> new Delete(text(item, "id"));
				default -> throw OpRejected.invalid("Unknown change type");
			});
		}
		return changes;
	}

	static ArrayNode toJson(List<Change> changes) {
		var array = JsonNodeFactory.instance.arrayNode(changes.size());
		for (var change : changes) {
			var item = array.addObject();
			switch (change) {
				case Create(_, var element) -> item.put("type", "create").set("element", element);
				case Update(var id, var props) -> item.put("type", "update").put("id", id).set("props", props);
				case Delete(var id) -> item.put("type", "delete").put("id", id);
			}
		}
		return array;
	}

	private static String text(JsonNode json, String field) {
		var value = json.get(field);
		if (value == null || !value.isString()) {
			throw OpRejected.invalid(field + " must be a string");
		}
		return value.stringValue();
	}

	private static ObjectNode object(JsonNode json, String field) {
		if (json.get(field) instanceof ObjectNode value) {
			return value;
		}
		throw OpRejected.invalid(field + " must be an object");
	}
}
