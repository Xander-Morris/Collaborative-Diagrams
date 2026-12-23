package com.collabdiagrams.sync;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;

class PresenceTest {

	private static final Map<String, Object> FRAME = Map.of("id", "a", "x", 1, "y", 2, "w", 30, "h", 40);

	private static Presence parse(Object cursor, List<?> drag) {
		return Presence.parse(JsonMapper.shared().valueToTree(Map.of("cursor", cursor, "drag", drag)));
	}

	@Test
	void framesWithAnyBadFieldAreLeftOut() {
		for (var field : FRAME.keySet()) {
			var bad = new HashMap<>(FRAME);
			bad.put(field, "not valid!");
			assertThat(parse(Map.of(), List.of(bad, FRAME)).drag()).as(field).hasSize(1);
		}
	}

	@Test
	void cursorsNeedBothCoordinates() {
		assertThat(parse(Map.of("x", 1, "y", 2), List.of()).cursor()).isNotNull();
		assertThat(parse(Map.of("x", 1), List.of()).cursor()).isNull();
		assertThat(parse(Map.of("y", 2), List.of()).cursor()).isNull();
	}

	@Test
	void hugeSelectionsAreCutShort() {
		assertThat(parse(Map.of(), IntStream.range(0, 300).mapToObj(_ -> FRAME).toList()).drag()).hasSize(200);
	}
}
