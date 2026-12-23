package com.collabdiagrams.sync;

/** The server refused an operation. Nothing was stored, and the client should undo its local copy. */
class OpRejected extends RuntimeException {

	enum Reason {

		/** Breaks the protocol or the element schema. A correct client never sends this. */
		INVALID("invalid"),
		/** Clashes with someone else's committed change. */
		CONFLICT("conflict"),
		/** Only touched elements that are already gone. */
		STALE("stale"),
		/** The user can no longer edit the board. */
		FORBIDDEN("forbidden");

		final String code;

		Reason(String code) {
			this.code = code;
		}
	}

	final Reason reason;

	OpRejected(Reason reason, String message) {
		super(message, null, false, false);
		this.reason = reason;
	}

	static OpRejected invalid(String message) {
		return new OpRejected(Reason.INVALID, message);
	}
}
