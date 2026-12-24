package com.collabdiagrams.auth;

import java.io.Serializable;
import java.security.Principal;
import java.util.UUID;

/**
 * Stored in the session, so it holds little. Profile details are read fresh from the database.
 *
 * @param loginVersion the account's when they logged in. Anything older than the account's current one is logged out.
 */
public record UserPrincipal(UUID id, int loginVersion) implements Principal, Serializable {

	@Override
	public String getName() {
		return id.toString();
	}
}
