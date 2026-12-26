package com.collabdiagrams.auth;

import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.stream.Stream;

import org.springframework.core.ParameterizedTypeReference;
import org.springframework.security.oauth2.client.userinfo.DefaultOAuth2UserService;
import org.springframework.security.oauth2.client.userinfo.OAuth2UserRequest;
import org.springframework.security.oauth2.client.userinfo.OAuth2UserService;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/** Asks Google or GitHub who has just logged in, and finds or makes their account. */
@Component
class ProviderProfiles implements OAuth2UserService<OAuth2UserRequest, OAuth2User> {

	private final DefaultOAuth2UserService profiles = new DefaultOAuth2UserService();

	private final RestClient http = RestClient.create();

	private final AuthService auth;

	ProviderProfiles(AuthService auth) {
		this.auth = auth;
	}

	record GitHubEmail(String email, boolean primary, boolean verified) {
	}

	/** The result is kept in the session, so it is only the app's own principal and none of the profile. */
	@Override
	public UserPrincipal loadUser(OAuth2UserRequest request) {
		var provider = Provider.valueOf(request.getClientRegistration().getRegistrationId().toUpperCase(Locale.ROOT));
		var profile = profiles.loadUser(request);
		// Accounts are matched by email, so one that isn't proven would let people into each other's.
		var email = switch (provider) {
			case GOOGLE -> Boolean.TRUE.equals(profile.getAttribute("email_verified"))
					? profile.<String>getAttribute("email") : null;
			case GITHUB -> gitHubEmail(request);
		};
		if (email == null) {
			throw new OAuth2AuthenticationException("email_unverified");
		}
		// GitHub's "name" is optional, and "login" is the username.
		var name = Stream.of("name", "login")
			.map(profile::<String>getAttribute)
			.filter(Objects::nonNull)
			.filter(candidate -> !candidate.isBlank())
			.findFirst()
			.orElse(email.substring(0, email.indexOf('@')));
		return auth.signIn(provider, profile.getName(), email, name);
	}

	/** The profile only has an email if it is public, and doesn't say whether it is verified. */
	private String gitHubEmail(OAuth2UserRequest request) {
		var url = request.getClientRegistration().getProviderDetails().getUserInfoEndpoint().getUri() + "/emails";
		try {
			return http.get()
				.uri(url)
				.headers(headers -> headers.setBearerAuth(request.getAccessToken().getTokenValue()))
				.retrieve()
				.body(new ParameterizedTypeReference<List<GitHubEmail>>() {
				})
				.stream()
				.filter(GitHubEmail::primary)
				.filter(GitHubEmail::verified)
				.map(GitHubEmail::email)
				.findFirst()
				.orElse(null);
		}
		catch (RestClientException ex) {
			throw new OAuth2AuthenticationException("email_unavailable");
		}
	}
}
