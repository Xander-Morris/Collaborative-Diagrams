package com.collabdiagrams.search;

import java.util.List;
import java.util.UUID;

/** Gets saved edits to {@link SearchIndex}. */
interface Delivery {

	/** How many edits to handle at once. Each can be large, so this keeps memory use down. */
	int BATCH = 100;

	/** Boards with edits that are still to be delivered. */
	List<UUID> behind();

	/** Delivers all that a board has. Can be repeated, also by several servers at once. */
	void deliver(UUID boardId);
}
