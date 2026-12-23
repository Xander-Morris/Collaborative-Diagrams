package com.collabdiagrams.sync;

import java.util.UUID;

/** Someone with the board open. A person with two tabs open appears twice, with different connection ids. */
record Person(UUID connectionId, UUID userId, String displayName, String color) {
}
