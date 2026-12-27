package com.collabdiagrams.sync;

import java.util.UUID;

import com.collabdiagrams.board.Role;
import org.springframework.web.socket.CloseStatus;

/** One connected client, as its room sees it. No method may block, or one slow client would stall the room. */
interface Subscriber {

	/** The board doesn't exist for this user. Clients stop retrying. */
	CloseStatus NOT_FOUND = new CloseStatus(4404, "Board not found");

	/** The user's role changed, or their login ended. Clients reconnect to learn which. */
	CloseStatus ACCESS_CHANGED = new CloseStatus(4001, "Access changed");

	UUID userId();

	/** Of the login this connection was opened with. */
	int loginVersion();

	/** Whether this is an AI acting for the user. */
	default boolean ai() {
		return false;
	}

	/** The role announced to the client, or null before it has joined. */
	Role role();

	void role(Role role);

	void send(String message);

	/** Sends something the client can do without, unless it is already behind. */
	void sendIfKeepingUp(String message);

	void close(CloseStatus status);
}
