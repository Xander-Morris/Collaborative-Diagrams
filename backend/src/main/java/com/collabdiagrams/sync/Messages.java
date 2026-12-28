package com.collabdiagrams.sync;

import java.util.List;
import java.util.UUID;

import com.collabdiagrams.board.Role;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** Builds the messages the server sends. */
@Component
class Messages {

	/** The board's title, description, or sharing changed. Clients ask the API for what they are now. */
	static final String DETAILS = "{\"type\":\"details\"}";

	static final String PONG = "{\"type\":\"pong\"}";

	private final JsonMapper json;

	Messages(JsonMapper json) {
		this.json = json;
	}

	String committed(Operation op) {
		return json.writeValueAsString(operation(op).put("type", "committed"));
	}

	String rejected(UUID opId, OpRejected rejection) {
		return json.writeValueAsString(json.createObjectNode()
			.put("type", "rejected")
			.put("opId", opId.toString())
			.put("reason", rejection.reason.code)
			.put("message", rejection.getMessage()));
	}

	/** For a client that was here before: only what it missed. */
	String welcomeBack(Role role, List<Operation> missed) {
		var message = welcome(role);
		var ops = message.putArray("ops");
		missed.forEach(op -> ops.add(operation(op)));
		return json.writeValueAsString(message);
	}

	String welcomeNew(Role role, long seq, BoardState state) {
		var message = welcome(role);
		var elements = message.putObject("snapshot").put("seq", seq).putArray("elements");
		state.elements().forEach(elements::add);
		return json.writeValueAsString(message);
	}

	/** Everyone else with the board open. Sent again whenever that changes. */
	String people(List<Person> others) {
		var message = json.createObjectNode().put("type", "people");
		var people = message.putArray("people");
		for (var person : others) {
			people.addObject()
				.put("connectionId", person.connectionId().toString())
				.put("userId", person.userId().toString())
				.put("displayName", person.displayName())
				.put("color", person.color())
				.put("ai", person.ai());
		}
		return json.writeValueAsString(message);
	}

	String presence(Person from, Presence presence) {
		var message = json.createObjectNode().put("type", "presence").put("from", from.connectionId().toString());
		message.set("cursor", presence.cursor());
		message.set("drag", presence.drag());
		return json.writeValueAsString(message);
	}

	private ObjectNode welcome(Role role) {
		return json.createObjectNode().put("type", "welcome").put("role", role.value());
	}

	private ObjectNode operation(Operation op) {
		var node = json.createObjectNode()
			.put("seq", op.seq())
			.put("opId", op.opId().toString())
			.put("actor", op.actor().toString());
		node.set("changes", Change.toJson(op.changes()));
		return node;
	}
}
