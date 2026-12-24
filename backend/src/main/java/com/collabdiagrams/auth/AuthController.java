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
import org.springframework.session.web.http.CookieSerializer;
import org.springframework.session.web.http.CookieSerializer.CookieValue;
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

	private final CookieSerializer cookies;

	AuthController(AuthService auth, UserRepository users, SecurityContextRepository contexts,
			CookieSerializer cookies) {
		this.auth = auth;
		this.users = users;
		this.contexts = contexts;
		this.cookies = cookies;
	}

	record SignUpRequest(@NotBlank @Size(max = 60) String displayName, @NotBlank @Email @Size(max = 254) String email,
			@NotNull @Size(min = 8, max = 72) String password) {
	}

	/** Names a sign up that is waiting for its code. */
	record SignUpStarted(UUID id) {
	}

	record VerifyRequest(@NotNull UUID id, @NotNull @Size(max = 20) String code) {
	}

	record ResetRequest(@NotBlank @Email @Size(max = 254) String email) {
	}

	/** Names a reset that is waiting for its code. */
	record ResetStarted(UUID id) {
	}

	record FinishResetRequest(@NotNull UUID id, @NotNull @Size(max = 20) String code,
			@NotNull @Size(min = 8, max = 72) String password) {
	}

	record LogInRequest(@NotNull @Size(max = 254) String email, @NotNull @Size(max = 72) String password) {
	}

	record DeleteRequest(@NotNull @Size(max = 72) String password) {
	}

	/** The app asks this whenever it opens, which is what keeps people logged in. */
	@GetMapping("/me")
	User me(@AuthenticationPrincipal UserPrincipal principal, HttpServletRequest request,
			HttpServletResponse response) {
		var user = users.find(principal.id())
			.orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
		// Using a session extends it in the database, but the browser counts down from when it last got the cookie.
		cookies.writeCookieValue(new CookieValue(request, response, request.getSession().getId()));
		return user;
	}

	@PostMapping("/auth/signup")
	@ResponseStatus(HttpStatus.ACCEPTED)
	SignUpStarted signUp(@Valid @RequestBody SignUpRequest body, HttpServletRequest request) {
		return new SignUpStarted(
				auth.startSignUp(body.displayName(), body.email(), body.password(), request.getRemoteAddr()));
	}

	@PostMapping("/auth/verify")
	@ResponseStatus(HttpStatus.CREATED)
	User verify(@Valid @RequestBody VerifyRequest body, HttpServletRequest request, HttpServletResponse response) {
		return signIn(auth.finishSignUp(body.id(), body.code()), request, response);
	}

	@PostMapping("/auth/login")
	User logIn(@Valid @RequestBody LogInRequest body, HttpServletRequest request, HttpServletResponse response) {
		return signIn(auth.logIn(body.email(), body.password(), request.getRemoteAddr()), request, response);
	}

	/** Answers the same whether or not the email has an account. */
	@PostMapping("/auth/reset")
	@ResponseStatus(HttpStatus.ACCEPTED)
	ResetStarted reset(@Valid @RequestBody ResetRequest body, HttpServletRequest request) {
		return new ResetStarted(auth.startReset(body.email(), request.getRemoteAddr()));
	}

	@PostMapping("/auth/reset/verify")
	User finishReset(@Valid @RequestBody FinishResetRequest body, HttpServletRequest request,
			HttpServletResponse response) {
		var login = auth.finishReset(body.id(), body.code(), body.password());
		// This browser may have been logged in too, with a session that has just been deleted.
		request.getSession().invalidate();
		return signIn(login, request, response);
	}

	/** Not a DELETE, because some proxies drop its body. */
	@PostMapping("/me/delete")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void deleteAccount(@AuthenticationPrincipal UserPrincipal principal, @Valid @RequestBody DeleteRequest body,
			HttpServletRequest request) {
		auth.deleteAccount(principal.id(), body.password(), request.getRemoteAddr());
		request.getSession().invalidate();
	}

	private User signIn(UserRepository.Login login, HttpServletRequest request, HttpServletResponse response) {
		// A fresh id prevents session fixation.
		request.getSession(true);
		request.changeSessionId();
		var context = SecurityContextHolder.createEmptyContext();
		context.setAuthentication(UsernamePasswordAuthenticationToken.authenticated(
				new UserPrincipal(login.user().id(), login.version()), null,
				AuthorityUtils.createAuthorityList("ROLE_USER")));
		SecurityContextHolder.setContext(context);
		contexts.saveContext(context, request, response);
		return login.user();
	}
}
