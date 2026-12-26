package com.collabdiagrams.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.session.web.http.CookieSerializer;
import org.springframework.session.web.http.CookieSerializer.CookieValue;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** Whoever is logged in. Logging in and out is in {@link SecurityConfig}. */
@RestController
@RequestMapping("/api/me")
class AuthController {

	private final AuthService auth;

	private final UserRepository users;

	private final CookieSerializer cookies;

	AuthController(AuthService auth, UserRepository users, CookieSerializer cookies) {
		this.auth = auth;
		this.users = users;
		this.cookies = cookies;
	}

	/** The app asks this whenever it opens, which is what keeps people logged in. */
	@GetMapping
	User me(@AuthenticationPrincipal UserPrincipal principal, HttpServletRequest request,
			HttpServletResponse response) {
		var user = users.find(principal.id())
			.orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
		// Using a session extends it in the database, but the browser counts down from when it last got the cookie.
		cookies.writeCookieValue(new CookieValue(request, response, request.getSession().getId()));
		return user;
	}

	@PostMapping("/delete")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void deleteAccount(@AuthenticationPrincipal UserPrincipal principal, HttpServletRequest request) {
		auth.deleteAccount(principal.id());
		request.getSession().invalidate();
	}
}
