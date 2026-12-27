package com.collabdiagrams.auth;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.StringJoiner;

import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.CredentialsExpiredException;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.authorization.AuthorizationManager;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.client.OAuth2AuthorizedClientService;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.web.DefaultRedirectStrategy;
import org.springframework.security.web.RedirectStrategy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.intercept.RequestAuthorizationContext;
import org.springframework.security.web.authentication.AnonymousAuthenticationFilter;
import org.springframework.security.web.authentication.AuthenticationFailureHandler;
import org.springframework.security.web.authentication.AuthenticationSuccessHandler;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.web.authentication.logout.HttpStatusReturningLogoutSuccessHandler;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextRepository;

import static org.springframework.security.authorization.AuthenticatedAuthorizationManager.authenticated;
import static org.springframework.security.authorization.AuthorizationManagers.allOf;

/**
 * Logging in leaves the app: /api/auth/start/google sends the browser to Google, which sends it back to
 * /api/auth/finish/google. GitHub works the same way.
 */
@Configuration(proxyBeanMethods = false)
class SecurityConfig {

	private static final Logger log = LoggerFactory.getLogger(SecurityConfig.class);

	/** Where someone was going when they were asked to log in. Kept in the session while they are away. */
	private static final String REDIRECT = "redirect";

	/** How long someone may take at Google or GitHub. */
	private static final Duration AWAY = Duration.ofMinutes(15);

	private static final RedirectStrategy REDIRECTS = new DefaultRedirectStrategy();

	@Bean
	SecurityContextRepository securityContextRepository() {
		return new HttpSessionSecurityContextRepository();
	}

	/** For people's AIs, which send a key instead of cookies. Without cookies, there is nothing for CSRF to abuse. */
	@Bean
	@Order(1)
	SecurityFilterChain agentSecurity(HttpSecurity http, AccessKeys keys) throws Exception {
		return http.securityMatcher("/mcp/**")
			.authorizeHttpRequests(requests -> requests.anyRequest().authenticated())
			.addFilterBefore(new AccessKeyFilter(keys), AnonymousAuthenticationFilter.class)
			.sessionManagement(sessions -> sessions.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
			.csrf(csrf -> csrf.disable())
			.requestCache(cache -> cache.disable())
			.logout(logout -> logout.disable())
			.exceptionHandling(errors -> errors
				.authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)))
			.build();
	}

	@Bean
	SecurityFilterChain apiSecurity(HttpSecurity http, SecurityContextRepository contexts, ProviderProfiles profiles,
			OAuth2AuthorizedClientService tokens, UserRepository users,
			@Value("${spring.session.timeout}") Duration remembered) throws Exception {
		return http
			.authorizeHttpRequests(requests -> requests
				.requestMatchers("/api/**").access(allOf(authenticated(), stillLoggedIn(users)))
				// The frontend's own files, health checks, and /ws, where connections authenticate with a ticket in
				// their first message.
				.anyRequest().permitAll())
			.securityContext(context -> context.securityContextRepository(contexts))
			// Readable XSRF-TOKEN cookie, echoed by the client in the X-XSRF-TOKEN header.
			.csrf(csrf -> csrf.spa())
			.requestCache(cache -> cache.disable())
			.formLogin(form -> form.disable())
			.httpBasic(basic -> basic.disable())
			.oauth2Login(login -> login
				// The frontend's page. Without this, Spring puts its own there.
				.loginPage("/login")
				.authorizationEndpoint(start -> start.baseUri("/api/auth/start")
					.authorizationRedirectStrategy(leave(contexts)))
				.redirectionEndpoint(finish -> finish.baseUri("/api/auth/finish/*"))
				.userInfoEndpoint(profile -> profile.userService(profiles))
				.successHandler(arrive(tokens, remembered))
				.failureHandler(giveUp()))
			.logout(logout -> logout.logoutUrl("/api/auth/logout")
				.deleteCookies("SESSION")
				.logoutSuccessHandler(new HttpStatusReturningLogoutSuccessHandler(HttpStatus.NO_CONTENT)))
			.exceptionHandling(errors -> errors
				.authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)))
			.build();
	}

	/**
	 * Refuses a login from before the account's logins were ended. Those sessions are deleted too, but only afterwards,
	 * so this is what counts.
	 */
	private static AuthorizationManager<RequestAuthorizationContext> stillLoggedIn(UserRepository users) {
		return (authentication, _) -> {
			var principal = (UserPrincipal) authentication.get().getPrincipal();
			if (users.loginVersion(principal.id()) != principal.loginVersion()) {
				// Answered like any other request from someone who isn't logged in.
				throw new CredentialsExpiredException("This login has ended");
			}
			return new AuthorizationDecision(true);
		};
	}

	private static RedirectStrategy leave(SecurityContextRepository contexts) {
		return (request, response, url) -> {
			var session = request.getSession();
			session.setAttribute(REDIRECT, request.getParameter(REDIRECT));
			// Anyone can start logging in, so the sessions of those who never finish shouldn't pile up for months.
			if (!contexts.containsContext(request)) {
				session.setMaxInactiveInterval((int) AWAY.toSeconds());
			}
			REDIRECTS.sendRedirect(request, response, url);
		};
	}

	private static AuthenticationSuccessHandler arrive(OAuth2AuthorizedClientService tokens, Duration remembered) {
		return (request, response, authentication) -> {
			// Spring keeps the key to their Google or GitHub account, for apps that go on using it. This one is done.
			var login = (OAuth2AuthenticationToken) authentication;
			tokens.removeAuthorizedClient(login.getAuthorizedClientRegistrationId(), login.getName());
			request.getSession().setMaxInactiveInterval((int) remembered.toSeconds());
			REDIRECTS.sendRedirect(request, response, loginPage(request, null));
		};
	}

	private static AuthenticationFailureHandler giveUp() {
		return (request, response, failure) -> {
			var error = ((OAuth2AuthenticationException) failure).getError();
			// Some of this can come from the address, where line breaks could fake other log entries.
			log.warn("Someone could not log in: {}", error.toString().replaceAll("\\R", " "));
			REDIRECTS.sendRedirect(request, response, loginPage(request, error.getErrorCode()));
		};
	}

	/** The frontend's page takes people on from here, after checking that the redirect stays on this site. */
	private static String loginPage(HttpServletRequest request, String error) {
		var query = new StringJoiner("&", "/login?", "").setEmptyValue("/login");
		var session = request.getSession(false);
		if (session != null && session.getAttribute(REDIRECT) instanceof String redirect) {
			query.add("redirect=" + URLEncoder.encode(redirect, StandardCharsets.UTF_8));
		}
		if (error != null) {
			query.add("error=" + URLEncoder.encode(error, StandardCharsets.UTF_8));
		}
		return query.toString();
	}
}
