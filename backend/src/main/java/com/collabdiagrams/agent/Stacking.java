package com.collabdiagrams.agent;

import java.util.Collection;

import tools.jackson.databind.node.ObjectNode;

/** What is drawn in front of what. The same as {@code stacking.ts} in the frontend. */
final class Stacking {

	/** In character-code order, which is how {@code z} values are compared. */
	private static final String DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

	private Stacking() {
	}

	/** A {@code z} in front of everything. */
	static String above(Collection<ObjectNode> elements) {
		return next(elements.stream().map(element -> element.get("z").stringValue()).reduce("a0",
				(top, z) -> z.compareTo(top) > 0 ? z : top));
	}

	/** Counts up in base 62, and gets longer only when it runs out of digits. */
	static String next(String z) {
		int last = z.length() - 1;
		while (last >= 0 && z.charAt(last) == 'z') {
			last--;
		}
		if (last < 0) {
			return z + "0000";
		}
		return z.substring(0, last) + DIGITS.charAt(DIGITS.indexOf(z.charAt(last)) + 1)
				+ "0".repeat(z.length() - 1 - last);
	}
}
