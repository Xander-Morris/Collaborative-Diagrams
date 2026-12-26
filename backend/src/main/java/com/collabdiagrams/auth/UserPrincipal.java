package com.collabdiagrams.auth;

import java.io.Serializable;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.oauth2.core.user.OAuth2User;

/**
 * Stored in the session, so it holds little. Profile details are read fresh from the database.
 *
 * @param loginVersion the account's when they logged in. Anything older than the account's current one is logged out.
 */
public record UserPrincipal(UUID id, int loginVersion) implements OAuth2User, Serializable {

	@Override
	public String getName() {
		return id.toString();
	}

	@Override
	public List<GrantedAuthority> getAuthorities() {
		return AuthorityUtils.createAuthorityList("ROLE_USER");
	}

	/** Nothing, so that nobody's Google or GitHub profile ends up in the session. */
	@Override
	public Map<String, Object> getAttributes() {
		return Map.of();
	}
}
