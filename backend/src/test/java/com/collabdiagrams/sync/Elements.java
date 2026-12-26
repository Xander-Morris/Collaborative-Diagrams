package com.collabdiagrams.sync;

import java.util.List;
import java.util.Map;

/** Valid protocol JSON for tests. */
public final class Elements {

	private Elements() {
	}

	public static Map<String, Object> node(String id) {
		return Map.of("id", id, "kind", "node", "shape", "service", "x", 0, "y", 0, "w", 160, "h", 80, "label", id,
				"color", "slate", "z", "a0");
	}

	public static Map<String, Object> connector(String id, String from, String to) {
		return Map.of("id", id, "kind", "connector", "from", from, "to", to, "label", "", "style", "solid", "z", "a1");
	}

	public static Map<String, Object> create(Map<String, Object> element) {
		return Map.of("type", "create", "element", element);
	}

	public static Map<String, Object> update(String id, String prop, Object value) {
		return Map.of("type", "update", "id", id, "props", Map.of(prop, value));
	}

	public static Map<String, Object> delete(String id) {
		return Map.of("type", "delete", "id", id);
	}

	public static List<Map<String, Object>> op(Map<String, Object> change) {
		return List.of(change);
	}
}
