package com.collabdiagrams.auth;

import java.util.UUID;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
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

	private final AuthService auth;

	private final UserRepository users;

	private final SecurityContextRepository contexts;

	AuthController(AuthService auth, UserRepository users, SecurityContextRepository contexts) {
		this.auth = auth;
		this.users = users;
		this.contexts = contexts;
	}

	record GuestRequest(@Size(max = 60) String displayName) {
	}

	record SignUpRequest(@NotBlank @Size(max = 60) String displayName, @NotBlank @Email @Size(max = 254) String email,
			@NotNull @Size(min = 8, max = 72) String password) {
	}

	record LogInRequest(@NotNull @Size(max = 254) String email, @NotNull @Size(max = 72) String password) {
	}

	@GetMapping("/me")
	User me(@AuthenticationPrincipal UserPrincipal principal) {
		return users.find(principal.id()).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
	}

	@PostMapping("/auth/guest")
	@ResponseStatus(HttpStatus.CREATED)
	User guest(@Valid @RequestBody GuestRequest body, @AuthenticationPrincipal UserPrincipal current,
			HttpServletRequest request, HttpServletResponse response) {
		return signIn(auth.guest(id(current), body.displayName()), request, response);
	}

	@PostMapping("/auth/signup")
	@ResponseStatus(HttpStatus.CREATED)
	User signUp(@Valid @RequestBody SignUpRequest body, @AuthenticationPrincipal UserPrincipal current,
			HttpServletRequest request, HttpServletResponse response) {
		return signIn(auth.signUp(id(current), body.displayName(), body.email(), body.password()), request, response);
	}

	@PostMapping("/auth/login")
	User logIn(@Valid @RequestBody LogInRequest body, @AuthenticationPrincipal UserPrincipal current,
			HttpServletRequest request, HttpServletResponse response) {
		return signIn(auth.logIn(id(current), body.email(), body.password()), request, response);
	}

	private static UUID id(UserPrincipal principal) {
		return principal == null ? null : principal.id();
	}

	private User signIn(User user, HttpServletRequest request, HttpServletResponse response) {
		// A fresh id prevents session fixation.
		request.getSession(true);
		request.changeSessionId();
		var context = SecurityContextHolder.createEmptyContext();
		context.setAuthentication(UsernamePasswordAuthenticationToken.authenticated(new UserPrincipal(user.id()), null,
				AuthorityUtils.createAuthorityList("ROLE_USER")));
		SecurityContextHolder.setContext(context);
		contexts.saveContext(context, request, response);
		return user;
	}
}
