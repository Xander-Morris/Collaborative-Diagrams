package com.collabdiagrams.auth;

import java.io.Serializable;
import java.security.Principal;
import java.util.UUID;

/** Stored in the session, so it holds only the id. Profile details are read fresh from the database. */
public record UserPrincipal(UUID id) implements Principal, Serializable {

	@Override
	public String getName() {
		return id.toString();
	}
}
