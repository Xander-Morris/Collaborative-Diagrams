package com.collabdiagrams.agent;

import java.awt.geom.Rectangle2D;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.stream.Stream;

/** Where everything on a board is, while more goes into the groups that are already there. */
final class Placement {

	/** Between what is in a group and what is added to it. */
	private static final double GAP = 48;

	/** Kept clear beside a group that grows. */
	private static final double MARGIN = 24;

	private final Map<String, Rectangle2D> before;

	private final Map<String, Rectangle2D> places;

	private final Set<String> groups;

	/** @param groups which of the shapes are groups */
	Placement(Map<String, Rectangle2D> shapes, Set<String> groups) {
		this.before = Map.copyOf(shapes);
		this.places = new LinkedHashMap<>(shapes);
		this.groups = groups;
	}

	private record Option(Rectangle2D added, Rectangle2D grown) {

		double length() {
			return Math.max(grown.getWidth(), grown.getHeight());
		}
	}

	/**
	 * Puts shapes in a group, below or beside what it has. It grows into free space if it can. Otherwise everything past
	 * it moves over by as much as it grows, so nothing that was apart overlaps, unless another group already
	 * partly overlapped this one.
	 *
	 * @param shapes arranged among themselves, anywhere
	 */
	void add(String group, Map<String, Rectangle2D> shapes) {
		var box = places.get(group);
		var size = union(shapes.values().stream());
		var left = box.getX() + Arranger.GROUP_PADDING;
		var top = box.getY() + Arranger.GROUP_TOP;
		var contents = union(places.keySet().stream().filter(id -> isIn(id, group)).map(places::get));
		var below = contents == null ? top : Math.max(top, contents.getMaxY() + GAP);
		var beside = contents == null ? left : Math.max(left, contents.getMaxX() + GAP);

		var options = Stream.of(option(box, left, below, size), option(box, beside, top, size))
			.sorted(Comparator.comparingDouble(Option::length))
			.toList();
		var free = options.stream().filter(option -> isFree(group, option.grown())).findFirst();
		var chosen = free.orElse(options.getFirst());
		if (free.isEmpty()) {
			makeRoom(box, chosen.grown());
		}
		places.put(group, chosen.grown());
		shapes.forEach((id, place) -> places.put(id,
				new Rectangle2D.Double(place.getX() - size.getX() + chosen.added().getX(),
						place.getY() - size.getY() + chosen.added().getY(), place.getWidth(), place.getHeight())));
	}

	private static Option option(Rectangle2D box, double x, double y, Rectangle2D size) {
		var added = new Rectangle2D.Double(x, y, size.getWidth(), size.getHeight());
		return new Option(added, new Rectangle2D.Double(box.getX(), box.getY(),
				Math.max(box.getWidth(), added.getMaxX() + Arranger.GROUP_PADDING - box.getX()),
				Math.max(box.getHeight(), added.getMaxY() + Arranger.GROUP_PADDING - box.getY())));
	}

	/** People put things in groups by placing them there, so where a shape is decides. */
	private boolean isIn(String id, String group) {
		return !id.equals(group) && places.get(id).intersects(places.get(group)) && !surrounds(id, group);
	}

	private boolean surrounds(String id, String group) {
		return groups.contains(id) && places.get(id).contains(places.get(group));
	}

	private boolean isFree(String group, Rectangle2D grown) {
		var needed = new Rectangle2D.Double(grown.getX(), grown.getY(), grown.getWidth() + MARGIN,
				grown.getHeight() + MARGIN);
		return places.keySet()
			.stream()
			.filter(id -> !id.equals(group) && !isIn(id, group))
			.allMatch(id -> surrounds(id, group) ? places.get(id).contains(needed) : !places.get(id).intersects(needed));
	}

	/** Like inserting blank rows and columns at the box's far edges. Groups that reach past an edge stretch. */
	private void makeRoom(Rectangle2D box, Rectangle2D grown) {
		var right = grown.getWidth() - box.getWidth();
		var down = grown.getHeight() - box.getHeight();
		places.replaceAll((id, place) -> {
			var stretches = groups.contains(id);
			var x = place.getX() >= box.getMaxX() ? right : 0;
			var y = place.getY() >= box.getMaxY() ? down : 0;
			var w = stretches && x == 0 && reaches(place, box, place.getMaxX(), box.getMaxX()) ? right : 0;
			var h = stretches && y == 0 && reaches(place, box, place.getMaxY(), box.getMaxY()) ? down : 0;
			return new Rectangle2D.Double(place.getX() + x, place.getY() + y, place.getWidth() + w,
					place.getHeight() + h);
		});
	}

	private static boolean reaches(Rectangle2D place, Rectangle2D box, double end, double edge) {
		return end > edge || place.contains(box);
	}

	/** What was on the board already and has a new place or size. */
	Map<String, Rectangle2D> changed() {
		var changed = new HashMap<>(places);
		changed.keySet().retainAll(before.keySet());
		changed.entrySet().removeIf(entry -> entry.getValue().equals(before.get(entry.getKey())));
		return changed;
	}

	Map<String, Rectangle2D> places() {
		return places;
	}

	/** Everything these cover, or null when there are none. */
	static Rectangle2D union(Stream<Rectangle2D> places) {
		return places.reduce(Rectangle2D::createUnion).orElse(null);
	}
}
