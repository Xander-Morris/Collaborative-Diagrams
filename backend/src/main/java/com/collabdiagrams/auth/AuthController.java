package com.collabdiagrams.auth;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api")
class AuthController {

	/** Readable on both themes. Cursors and presence avatars use these. */
	private static final List<String> COLORS = List.of("#e5484d", "#d6409f", "#8e4ec6", "#3e63dd", "#0091a8",
			"#30a46c", "#b8860b", "#f76b15");

	private final UserRepository users;

	private final SecurityContextRepository contexts;

	AuthController(UserRepository users, SecurityContextRepository contexts) {
		this.users = users;
		this.contexts = contexts;
	}

	record GuestRequest(@Size(max = 60) String displayName) {
	}

	@GetMapping("/me")
	User me(@AuthenticationPrincipal UserPrincipal principal) {
		return users.find(principal.id()).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
	}

	/** Signs in as a new guest. Someone who is already signed in keeps their account, so a double click is harmless. */
	@PostMapping("/auth/guest")
	@ResponseStatus(HttpStatus.CREATED)
	User guest(@Valid @RequestBody GuestRequest body, @AuthenticationPrincipal UserPrincipal current,
			HttpServletRequest request, HttpServletResponse response) {
		if (current != null) {
			var existing = users.find(current.id());
			if (existing.isPresent()) {
				return existing.get();
			}
		}
		var random = ThreadLocalRandom.current();
		var name = body.displayName() == null || body.displayName().isBlank()
				? "Guest " + random.nextInt(1000, 10_000) : body.displayName().strip();
		var user = new User(UUID.randomUUID(), name, COLORS.get(random.nextInt(COLORS.size())), true);
		users.insertGuest(user.id(), user.displayName(), user.color());
		signIn(user, request, response);
		return user;
	}

	private void signIn(User user, HttpServletRequest request, HttpServletResponse response) {
		// A fresh id prevents session fixation.
		request.getSession(true);
		request.changeSessionId();
		var context = SecurityContextHolder.createEmptyContext();
		context.setAuthentication(UsernamePasswordAuthenticationToken.authenticated(new UserPrincipal(user.id()), null,
				AuthorityUtils.createAuthorityList("ROLE_USER")));
		SecurityContextHolder.setContext(context);
		contexts.saveContext(context, request, response);
	}
}
