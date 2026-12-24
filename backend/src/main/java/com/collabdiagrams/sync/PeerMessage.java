package com.collabdiagrams.sync;

import java.util.List;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonTypeInfo;

/** What servers tell each other about a board. Any of these may be lost, except {@link Access}. */
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, property = "type")
@JsonSubTypes({ @JsonSubTypes.Type(value = PeerMessage.Committed.class, name = "committed"),
		@JsonSubTypes.Type(value = PeerMessage.People.class, name = "people"),
		@JsonSubTypes.Type(value = PeerMessage.Pointer.class, name = "pointer"),
		@JsonSubTypes.Type(value = PeerMessage.Access.class, name = "access") })
sealed interface PeerMessage {

	UUID board();

	/** The log now reaches {@code seq}. The operation itself is read from the log. */
	record Committed(UUID board, long seq) implements PeerMessage {
	}

	/**
	 * Everyone who has the board open on one server, replacing what it said before.
	 *
	 * @param seq the newest operation that server has
	 * @param ask whether the others should say who they have in return
	 */
	record People(UUID board, UUID server, List<Person> people, long seq, boolean ask) implements PeerMessage {
	}

	/** @param message ready to pass on to clients */
	record Pointer(UUID board, UUID server, String message) implements PeerMessage {
	}

	/** Someone may have gained or lost access. */
	record Access(UUID board) implements PeerMessage {
	}
}
