package com.collabdiagrams.auth;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

import com.collabdiagrams.auth.PendingSignUps.PendingSignUp;
import com.collabdiagrams.web.ApiException;
import com.collabdiagrams.web.Mailer;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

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

	private final PasswordEncoder passwords;

	private final Mailer mailer;

	AuthService(UserRepository users, PendingSignUps pending, PasswordEncoder passwords, Mailer mailer) {
		this.users = users;
		this.pending = pending;
		this.passwords = passwords;
		this.mailer = mailer;
	}

	/** Email addresses are compared without regard to case. */
	public static String normalize(String email) {
		return email.strip().toLowerCase(Locale.ROOT);
	}

	/** Emails a code to the address. There is no account until {@link #finishSignUp} is given that code. */
	UUID startSignUp(String displayName, String email, String password) {
		if (password.getBytes(StandardCharsets.UTF_8).length > MAX_PASSWORD_BYTES) {
			throw ApiException.badRequest("That password is too long");
		}
		var address = normalize(email);
		if (users.findByEmail(address).isPresent()) {
			throw emailTaken();
		}
		var code = "%06d".formatted(RANDOM.nextInt(1_000_000));
		var signUp = new PendingSignUp(UUID.randomUUID(), address, displayName.strip(), passwords.encode(password),
				passwords.encode(code));
		if (!pending.add(signUp)) {
			throw ApiException.tooManyRequests("That email has been sent too many codes. Try again in an hour");
		}
		mailer.send(address, "Your Collaborative Diagrams code", """
				Your code is %s

				Enter it on the sign up page within 15 minutes.
				If you didn't try to sign up, ignore this email and don't share the code.
				""".formatted(code));
		return signUp.id();
	}

	/** Not a transaction, because a wrong guess has to stay counted after this throws. */
	User finishSignUp(UUID id, String code) {
		var signUp = pending.attempt(id)
			.orElseThrow(() -> ApiException.badRequest("That code no longer works. Send a new one"));
		if (!passwords.matches(code, signUp.codeHash())) {
			throw ApiException.badRequest("That code is wrong. Check the latest email");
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
		return user;
	}

	private static ApiException emailTaken() {
		return ApiException.conflict("That email already has an account. Log in instead");
	}

	User logIn(String email, String password) {
		return users.findLogin(normalize(email))
			.filter(login -> passwords.matches(password, login.passwordHash()))
			.map(UserRepository.Login::user)
			.orElseThrow(() -> ApiException.unauthorized("Wrong email or password"));
	}
}
