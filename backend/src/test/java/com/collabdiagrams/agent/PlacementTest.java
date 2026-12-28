package com.collabdiagrams.agent;

import java.awt.geom.Rectangle2D;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Random;
import java.util.Set;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class PlacementTest {

	private final Map<String, Rectangle2D> shapes = new LinkedHashMap<>();

	private final Set<String> groups = new HashSet<>();

	private static Rectangle2D at(double x, double y, double w, double h) {
		return new Rectangle2D.Double(x, y, w, h);
	}

	private void group(String id, Rectangle2D place) {
		shapes.put(id, place);
		groups.add(id);
	}

	private Placement adding(Rectangle2D shape) {
		var placement = new Placement(shapes, groups);
		placement.add("g", Map.of("new", shape));
		return placement;
	}

	@Test
	void aRoomyGroupStaysAsItIs() {
		group("g", at(0, 0, 500, 500));
		shapes.put("a", at(28, 52, 100, 80));
		var placement = adding(at(7, 9, 100, 80));
		assertThat(placement.changed()).isEmpty();
		assertThat(placement.places().get("new")).isEqualTo(at(28, 180, 100, 80));
	}

	@Test
	void anEmptyGroupIsFilledFromTheTop() {
		group("g", at(0, 0, 50, 60));
		var placement = adding(at(0, 0, 100, 80));
		assertThat(placement.places().get("new")).isEqualTo(at(28, 52, 100, 80));
		assertThat(placement.changed()).isEqualTo(Map.of("g", at(0, 0, 156, 160)));
	}

	@Test
	void aGroupGrowsIntoFreeSpace() {
		group("g", at(0, 0, 200, 160));
		shapes.put("a", at(28, 52, 144, 80));
		// Below would be more compact, but isn't free.
		shapes.put("under", at(0, 200, 200, 100));
		var placement = adding(at(0, 0, 144, 80));
		assertThat(placement.changed()).isEqualTo(Map.of("g", at(0, 0, 392, 160)));
		assertThat(placement.places().get("new")).isEqualTo(at(220, 52, 144, 80));
	}

	@Test
	void whatIsInTheWayMovesOver() {
		group("g", at(0, 0, 200, 160));
		group("around", at(-50, -50, 300, 260));
		shapes.put("a", at(28, 52, 144, 80));
		shapes.put("under", at(0, 230, 200, 100));
		shapes.put("beside", at(260, 0, 200, 100));
		var placement = adding(at(0, 0, 144, 80));
		assertThat(placement.changed()).isEqualTo(Map.of("g", at(0, 0, 200, 288), "around", at(-50, -50, 300, 388),
				"under", at(0, 358, 200, 100)));
	}

	/** Boards as people leave them, where things overlap already and groups hold groups. */
	@Test
	void nothingComesToOverlapOrLeavesItsGroup() {
		for (int seed = 0; seed < 2000; seed++) {
			var random = new Random(seed);
			var run = "seed " + seed;
			shapes.clear();
			groups.clear();
			group("g", at(random.nextInt(800), random.nextInt(800), 100 + random.nextInt(400), 100 + random.nextInt(400)));
			for (int i = random.nextInt(25); i > 0; i--) {
				var place = at(random.nextInt(1500), random.nextInt(1500), 20 + random.nextInt(700), 20 + random.nextInt(700));
				var g = shapes.get("g");
				// Two groups that only partly overlap have no good answer.
				if (random.nextInt(3) == 0 && (!place.intersects(g) || place.contains(g) || g.contains(place))) {
					group("group" + i, place);
				}
				else {
					shapes.put("s" + i, place);
				}
			}
			var placement = new Placement(shapes, groups);
			placement.add("g", Map.of("new", at(5, 5, 50 + random.nextInt(500), 50 + random.nextInt(500))));
			var after = placement.places();
			var added = after.get("new");
			assertThat(after.get("g").contains(added)).as(run).isTrue();
			shapes.forEach((one, place) -> {
				if (!one.equals("g") && !(groups.contains(one) && place.contains(shapes.get("g")))) {
					assertThat(after.get(one).intersects(added)).as("%s: %s", run, one).isFalse();
				}
				shapes.forEach((other, otherPlace) -> {
					var which = run + ": " + one + ", " + other;
					if (!place.intersects(otherPlace)) {
						assertThat(after.get(one).intersects(after.get(other))).as(which).isFalse();
					}
					if (groups.contains(one) && place.contains(otherPlace)) {
						assertThat(after.get(one).contains(after.get(other))).as(which).isTrue();
					}
				});
			});
		}
	}
}
