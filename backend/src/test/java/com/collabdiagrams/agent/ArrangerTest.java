package com.collabdiagrams.agent;

import java.awt.geom.Rectangle2D;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.stream.IntStream;

import com.collabdiagrams.export.LabelSizes;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class ArrangerTest {

	private final Arranger arranger = new Arranger(LabelSizes.create());

	private static Diagram.Shape shape(String id, String group) {
		return new Diagram.Shape(id, "Shape " + id, null, null, group);
	}

	private static Diagram.Connection connection(String from, String to) {
		return new Diagram.Connection(from, to, null, null);
	}

	private Map<String, Rectangle2D> arrange(Diagram diagram) {
		return arranger.arrange(diagram, false, null);
	}

	@Test
	void arrowsPointDownOrRight() {
		var diagram = new Diagram(List.of(shape("a", null), shape("b", null)), null, List.of(connection("a", "b")));
		var down = arrange(diagram);
		assertThat(down.get("b").getY()).isGreaterThan(down.get("a").getMaxY());
		var right = arranger.arrange(diagram, true, null);
		assertThat(right.get("b").getX()).isGreaterThan(right.get("a").getMaxX());
	}

	@Test
	void aLoopStartsWhereTheListDoes() {
		for (var group : new String[] { null, "g" }) {
			var places = arrange(new Diagram(
					List.of(shape("before", null), shape("roast", group), shape("check", group), shape("after", null)),
					List.of(new Diagram.Group("g", "Group", null)), List.of(connection("before", "roast"),
							connection("roast", "check"), connection("check", "roast"), connection("check", "after"))));
			assertThat(List.of("before", "roast", "check", "after")).as("in " + group)
				.isSortedAccordingTo(Comparator.comparingDouble(id -> places.get(id).getY()));
		}
	}

	@Test
	void aNewDiagramKeepsTheBoardCompact() {
		var diagram = new Diagram(List.of(shape("a", null)), null, null);
		var wide = new Rectangle2D.Double(-50, 10, 900, 300);
		assertThat(arranger.arrange(diagram, false, wide).get("a").getY()).isGreaterThan(wide.getMaxY());
		var tall = new Rectangle2D.Double(-50, 10, 300, 900);
		assertThat(arranger.arrange(diagram, false, tall).get("a").getX()).isGreaterThan(tall.getMaxX());
	}

	@Test
	void shapesFitTheirText() {
		var words = "several words of text that take a few lines";
		for (var kind : Diagram.KINDS) {
			assertThat(arranger.size(kind, words.repeat(6)).h()).as(kind).isGreaterThan(arranger.size(kind, words).h());
		}
	}

	/** Loops, lone shapes, several arrows between groups, and arrows to things that aren't part of the diagram. */
	@Test
	void nothingEverOverlaps() {
		for (int seed = 0; seed < 150; seed++) {
			var random = new Random(seed);
			var groups = IntStream.range(0, random.nextInt(4))
				.mapToObj(i -> new Diagram.Group("g" + i, "Group with a title " + i, null))
				.toList();
			var shapes = new ArrayList<Diagram.Shape>();
			// Every group has something in it.
			groups.forEach(group -> shapes.add(shape("in-" + group.id(), group.id())));
			for (int i = random.nextInt(20) + 1; i > 0; i--) {
				var group = random.nextInt(groups.size() + 1);
				shapes.add(new Diagram.Shape("s" + i, "word ".repeat(random.nextInt(30)),
						Diagram.KINDS.get(random.nextInt(Diagram.KINDS.size())), null,
						group == groups.size() ? null : groups.get(group).id()));
			}
			var ids = new ArrayList<>(List.of("elsewhere"));
			groups.forEach(group -> ids.add(group.id()));
			shapes.forEach(shape -> ids.add(shape.id()));
			var connections = new ArrayList<Diagram.Connection>();
			for (int i = random.nextInt(40); i > 0; i--) {
				var from = ids.get(random.nextInt(ids.size()));
				var to = ids.get(random.nextInt(ids.size()));
				if (!from.equals(to)) {
					connections.add(new Diagram.Connection(from, to, random.nextBoolean() ? "sends to" : null, null));
				}
			}
			var existing = new Rectangle2D.Double(0, 0, random.nextInt(2000) + 1, random.nextInt(2000) + 1);
			var places = arranger.arrange(new Diagram(shapes, groups, connections), random.nextBoolean(), existing);

			assertThat(places).as("seed " + seed).hasSize(groups.size() + shapes.size());
			for (var one : shapes) {
				var place = places.get(one.id());
				assertThat(place.intersects(existing)).as("seed %d: %s", seed, one).isFalse();
				for (var group : groups) {
					var around = places.get(group.id());
					if (group.id().equals(one.group())) {
						assertThat(around.contains(place)).as("seed %d: %s in %s", seed, one, group).isTrue();
					}
					else {
						assertThat(around.intersects(place)).as("seed %d: %s in %s", seed, one, group).isFalse();
					}
				}
				for (var other : shapes) {
					assertThat(one != other && place.intersects(places.get(other.id()))).as("seed %d: %s, %s", seed, one, other)
						.isFalse();
				}
			}
		}
	}
}
