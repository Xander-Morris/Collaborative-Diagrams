package com.collabdiagrams.auth;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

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
		var id = UUID.randomUUID();
		// Before hashing, which is slow enough that refused requests could keep the server busy with it.
		if (!pending.reserve(id, address, displayName.strip(), networkAddress)) {
			throw tooManyCodes();
		}
		var code = "%06d".formatted(RANDOM.nextInt(1_000_000));
		pending.ready(id, passwords.encode(password), passwords.encode(code));
		mailer.send(address, "Your Collaborative Diagrams code", """
				Your code is %s

				Enter it on the sign up page within 15 minutes.
				If you didn't try to sign up, ignore this email and don't share the code.
				""".formatted(code));
		return id;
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
		var id = UUID.randomUUID();
		if (!resets.reserve(id, address, networkAddress)) {
			throw tooManyCodes();
		}
		// Longer than for signing up, because there is an existing account to win by guessing for months.
		var code = "%08d".formatted(RANDOM.nextInt(100_000_000));
		resets.ready(id, passwords.encode(code));
		if (users.findByEmail(address).isPresent()) {
			mailer.send(address, "Reset your Collaborative Diagrams password", """
					Your code is %s

					Enter it on the password page within 15 minutes.
					If you didn't ask to reset your password, ignore this email and don't share the code.
					""".formatted(code));
		}
		return id;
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
		endSessions(login.user().id());
		return login;
	}

	/**
	 * Deletes someone's account and the boards they own. Their edits to other people's boards stay, because those
	 * boards are made of them, but no longer say whose they were.
	 */
	void deleteAccount(UUID id, String password, String networkAddress) {
		var email = users.find(id).orElseThrow(() -> ApiException.unauthorized("Log in first")).email();
		// Someone at a computer that was left logged in shouldn't be able to do this, or to guess without limit.
		checkPassword(email, password, networkAddress).orElseThrow(() -> ApiException.forbidden("Wrong password"));
		transaction.executeWithoutResult(_ -> {
			// Boards before the account, the order in which saving an edit locks them. Otherwise the two could deadlock.
			events.publishEvent(new AccountDeleted(id));
			users.erase(id);
			events.publishEvent(new LoggedOut(id));
		});
		resets.deleteAll(email);
		attempts.forget(email);
		endSessions(id);
	}

	private void endSessions(UUID userId) {
		sessions.findByPrincipalName(userId.toString()).keySet().forEach(sessions::deleteById);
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

	Login logIn(String email, String password, String networkAddress) {
		return checkPassword(normalize(email), password, networkAddress)
			.orElseThrow(() -> ApiException.unauthorized("Wrong email or password"));
	}

	/**
	 * Empty when the password is wrong. Once that has happened too many times, even the right one is refused for a
	 * while.
	 */
	private Optional<Login> checkPassword(String address, String password, String networkAddress) {
		if (!attempts.start(address, networkAddress)) {
			throw ApiException.tooManyRequests("Too many wrong passwords. Try again in 15 minutes, or reset your password");
		}
		var login = users.findLogin(address)
			.filter(found -> passwords.matches(password, found.passwordHash()));
		login.ifPresent(_ -> attempts.succeeded(address, networkAddress));
		return login;
	}
}
