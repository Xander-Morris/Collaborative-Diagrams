package com.collabdiagrams.agent;

import java.util.List;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.node.JsonNodeFactory;

import static org.assertj.core.api.Assertions.assertThat;

class StackingTest {

	@Test
	void eachIsInFrontOfTheLast() {
		assertThat(Stream.of("a0", "a9", "aZ", "az", "a1zz", "zz").map(Stacking::next)).containsExactly("a1", "aA", "aa",
				"b0", "a200", "zz0000");
		var z = "a0";
		for (int i = 0; i < 5000; i++) {
			var next = Stacking.next(z);
			assertThat(next).isGreaterThan(z);
			z = next;
		}
	}

	@Test
	void newThingsGoInFrontOfEverything() {
		var elements = Stream.of("b5", "c1", "a7").map(z -> JsonNodeFactory.instance.objectNode().put("z", z)).toList();
		assertThat(Stacking.above(elements)).isEqualTo("c2");
		assertThat(Stacking.above(List.of())).isEqualTo("a1");
	}
}
