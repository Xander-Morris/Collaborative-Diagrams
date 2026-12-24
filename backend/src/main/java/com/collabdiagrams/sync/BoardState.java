package com.collabdiagrams.sync;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.collabdiagrams.sync.OpRejected.Reason;
import tools.jackson.databind.node.ObjectNode;

/** The elements on a board after some prefix of its operation log. Not thread safe. */
final class BoardState {

	static final int MAX_ELEMENTS = 5000;

	private final Map<String, ObjectNode> elements;

	BoardState() {
		this(new LinkedHashMap<>());
	}

	/** The board that {@link #elements()} gave these elements for. */
	static BoardState of(Collection<ObjectNode> elements) {
		var state = new BoardState();
		elements.forEach(element -> state.elements.put(element.get("id").stringValue(), element));
		return state;
	}

	private BoardState(Map<String, ObjectNode> elements) {
		this.elements = elements;
	}

	/** Elements are replaced rather than modified, so changing the copy never affects the original. */
	BoardState copy() {
		return new BoardState(new LinkedHashMap<>(elements));
	}

	Collection<ObjectNode> elements() {
		return Collections.unmodifiableCollection(elements.values());
	}

	/**
	 * Works out what a requested operation really does to this board, without changing it. All conflict rules live
	 * here: updates to deleted elements are dropped, and deleting a node also deletes its connectors. The result is
	 * what gets stored and broadcast, so nobody else has to know the rules.
	 */
	List<Change> resolve(List<Change> requested) {
		var draft = copy();
		var resolved = new ArrayList<Change>(requested.size());
		for (var change : requested) {
			for (var effect : draft.effects(change)) {
				draft.apply(effect);
				resolved.add(effect);
			}
		}
		if (resolved.isEmpty()) {
			throw new OpRejected(Reason.STALE, "Everything in this operation was already deleted");
		}
		if (draft.elements.size() > MAX_ELEMENTS && draft.elements.size() > elements.size()) {
			throw new OpRejected(Reason.CONFLICT, "A board can hold up to " + MAX_ELEMENTS + " elements");
		}
		return resolved;
	}

	private List<Change> effects(Change change) {
		return switch (change) {
			case Change.Create(var id, var element) -> {
				var valid = ElementSchema.validateNew(element);
				if (elements.containsKey(id)) {
					throw new OpRejected(Reason.CONFLICT, "Element already exists");
				}
				requireEndpoints(valid);
				yield List.of(new Change.Create(id, valid));
			}
			case Change.Update(var id, var props) -> {
				var current = elements.get(id);
				if (current == null) {
					yield List.of();
				}
				var valid = ElementSchema.validateUpdate(current, props);
				requireEndpoints(merge(current, valid));
				yield List.of(new Change.Update(id, valid));
			}
			case Change.Delete(var id) -> {
				if (!elements.containsKey(id)) {
					yield List.of();
				}
				var deletes = new ArrayList<Change>();
				for (var element : elements.values()) {
					if (isConnector(element) && (id.equals(endpoint(element, "from")) || id.equals(endpoint(element, "to")))) {
						deletes.add(new Change.Delete(element.get("id").stringValue()));
					}
				}
				deletes.add(change);
				yield deletes;
			}
		};
	}

	/** Applies resolved changes. */
	void apply(List<Change> resolved) {
		resolved.forEach(this::apply);
	}

	private void apply(Change change) {
		switch (change) {
			case Change.Create(var id, var element) -> elements.put(id, element);
			case Change.Update(var id, var props) -> elements.computeIfPresent(id, (_, current) -> merge(current, props));
			case Change.Delete(var id) -> elements.remove(id);
		}
	}

	private void requireEndpoints(ObjectNode element) {
		if (!isConnector(element)) {
			return;
		}
		var from = elements.get(endpoint(element, "from"));
		var to = elements.get(endpoint(element, "to"));
		if (from == null || to == null) {
			throw new OpRejected(Reason.CONFLICT, "The connected element was deleted");
		}
		if (isConnector(from) || isConnector(to) || from == to) {
			throw OpRejected.invalid("A connector joins two different nodes");
		}
	}

	private static boolean isConnector(ObjectNode element) {
		return element.get("kind").stringValue().equals("connector");
	}

	private static String endpoint(ObjectNode connector, String side) {
		return connector.get(side).stringValue();
	}

	private static ObjectNode merge(ObjectNode current, ObjectNode props) {
		var merged = current.deepCopy();
		merged.setAll(props);
		return merged;
	}
}
