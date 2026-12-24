package com.collabdiagrams.auth;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

import com.collabdiagrams.auth.PasswordResets.PasswordReset;
import com.collabdiagrams.auth.PendingSignUps.PendingSignUp;
import com.collabdiagrams.auth.UserRepository.Login;
import com.collabdiagrams.web.ApiException;
import com.collabdiagrams.web.Mailer;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/** Signs people up and checks their passwords. */
@Service
public class AuthService {

	/** Readable on both themes. Cursors and presence avatars use these. */
	private static final List<String> COLORS = List.of("#e5484d", "#d6409f", "#8e4ec6", "#3e63dd", "#0091a8",
			"#30a46c", "#b8860b", "#f76b15");

	/** BCrypt ignores everything after this. */
	private static final int MAX_PASSWORD_BYTES = 72;

	private static final SecureRandom RANDOM = new SecureRandom();

	private final UserRepository users;

	private final PendingSignUps pending;

	private final LoginAttempts attempts;

	private final PasswordResets resets;

	private final FindByIndexNameSessionRepository<?> sessions;

	private final PasswordEncoder passwords;

	private final Mailer mailer;

	private final TransactionTemplate transaction;

	private final ApplicationEventPublisher events;

	AuthService(UserRepository users, PendingSignUps pending, LoginAttempts attempts, PasswordResets resets,
			FindByIndexNameSessionRepository<?> sessions, PasswordEncoder passwords, Mailer mailer,
			TransactionTemplate transaction, ApplicationEventPublisher events) {
		this.users = users;
		this.pending = pending;
		this.attempts = attempts;
		this.resets = resets;
		this.sessions = sessions;
		this.passwords = passwords;
		this.mailer = mailer;
		this.transaction = transaction;
		this.events = events;
	}

	/** Email addresses are compared without regard to case. */
	public static String normalize(String email) {
		return email.strip().toLowerCase(Locale.ROOT);
	}

	/** Emails a code to the address. There is no account until {@link #finishSignUp} is given that code. */
	UUID startSignUp(String displayName, String email, String password, String networkAddress) {
		requireUsable(password);
		var address = normalize(email);
		if (users.findByEmail(address).isPresent()) {
			throw emailTaken();
		}
		var code = "%06d".formatted(RANDOM.nextInt(1_000_000));
		var signUp = new PendingSignUp(UUID.randomUUID(), address, displayName.strip(), passwords.encode(password),
				passwords.encode(code));
		if (!pending.add(signUp, networkAddress)) {
			throw tooManyCodes();
		}
		mailer.send(address, "Your Collaborative Diagrams code", """
				Your code is %s

				Enter it on the sign up page within 15 minutes.
				If you didn't try to sign up, ignore this email and don't share the code.
				""".formatted(code));
		return signUp.id();
	}

	/** Not a transaction, because a wrong guess has to stay counted after this throws. */
	Login finishSignUp(UUID id, String code) {
		var signUp = pending.attempt(id)
			.orElseThrow(AuthService::codeExpired);
		if (!passwords.matches(code, signUp.codeHash())) {
			throw wrongCode();
		}
		var color = COLORS.get(ThreadLocalRandom.current().nextInt(COLORS.size()));
		var user = new User(UUID.randomUUID(), signUp.displayName(), color, signUp.email());
		try {
			users.insert(user, signUp.passwordHash());
		}
		catch (DuplicateKeyException ex) {
			throw emailTaken();
		}
		pending.delete(id);
		return new Login(user, signUp.passwordHash(), 0);
	}

	/** Emails a code to the address if it has an account, without saying whether it does. */
	UUID startReset(String email, String networkAddress) {
		var address = normalize(email);
		// Longer than for signing up, because there is an existing account to win by guessing for months.
		var code = "%08d".formatted(RANDOM.nextInt(100_000_000));
		var reset = new PasswordReset(UUID.randomUUID(), address, passwords.encode(code));
		if (!resets.add(reset, networkAddress)) {
			throw tooManyCodes();
		}
		if (users.findByEmail(address).isPresent()) {
			mailer.send(address, "Reset your Collaborative Diagrams password", """
					Your code is %s

					Enter it on the password page within 15 minutes.
					If you didn't ask to reset your password, ignore this email and don't share the code.
					""".formatted(code));
		}
		return reset.id();
	}

	/** Only partly a transaction, because a wrong guess has to stay counted after this throws. */
	Login finishReset(UUID id, String code, String password) {
		requireUsable(password);
		var reset = resets.attempt(id).orElseThrow(AuthService::codeExpired);
		if (!passwords.matches(code, reset.codeHash())) {
			throw wrongCode();
		}
		var hash = passwords.encode(password);
		var login = transaction.execute(_ -> {
			var changed = users.changePassword(reset.email(), hash).orElseThrow(AuthService::codeExpired);
			// Whoever made this necessary may still be logged in somewhere, perhaps with a board open.
			events.publishEvent(new LoggedOut(changed.user().id()));
			return changed;
		});
		resets.deleteAll(reset.email());
		attempts.forget(reset.email());
		sessions.findByPrincipalName(login.user().id().toString()).keySet().forEach(sessions::deleteById);
		return login;
	}

	private static void requireUsable(String password) {
		if (password.getBytes(StandardCharsets.UTF_8).length > MAX_PASSWORD_BYTES) {
			throw ApiException.badRequest("That password is too long");
		}
	}

	private static ApiException tooManyCodes() {
		return ApiException.tooManyRequests("Too many codes have been sent. Try again in an hour");
	}

	private static ApiException codeExpired() {
		return ApiException.badRequest("That code no longer works. Send a new one");
	}

	private static ApiException wrongCode() {
		return ApiException.badRequest("That code is wrong. Check the latest email");
	}

	private static ApiException emailTaken() {
		return ApiException.conflict("That email already has an account. Log in instead");
	}

	/** Once there have been too many wrong passwords, even the right one is refused for a while. */
	Login logIn(String email, String password, String networkAddress) {
		var address = normalize(email);
		if (!attempts.start(address, networkAddress)) {
			throw ApiException.tooManyRequests("Too many wrong passwords. Try again in 15 minutes, or reset your password");
		}
		var login = users.findLogin(address)
			.filter(found -> passwords.matches(password, found.passwordHash()))
			.orElseThrow(() -> ApiException.unauthorized("Wrong email or password"));
		attempts.succeeded(address, networkAddress);
		return login;
	}
}
