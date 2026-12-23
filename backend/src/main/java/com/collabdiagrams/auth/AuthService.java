package com.collabdiagrams.auth;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

import com.collabdiagrams.web.ApiException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Signs people up and checks their passwords. */
@Service
@Transactional
public class AuthService {

	/** Readable on both themes. Cursors and presence avatars use these. */
	private static final List<String> COLORS = List.of("#e5484d", "#d6409f", "#8e4ec6", "#3e63dd", "#0091a8",
			"#30a46c", "#b8860b", "#f76b15");

	/** BCrypt ignores everything after this. */
	private static final int MAX_PASSWORD_BYTES = 72;

	private final UserRepository users;

	private final PasswordEncoder passwords;

	AuthService(UserRepository users, PasswordEncoder passwords) {
		this.users = users;
		this.passwords = passwords;
	}

	/** Email addresses are compared without regard to case. */
	public static String normalize(String email) {
		return email.strip().toLowerCase(Locale.ROOT);
	}

	User signUp(String displayName, String email, String password) {
		if (password.getBytes(StandardCharsets.UTF_8).length > MAX_PASSWORD_BYTES) {
			throw ApiException.badRequest("That password is too long");
		}
		var color = COLORS.get(ThreadLocalRandom.current().nextInt(COLORS.size()));
		var user = new User(UUID.randomUUID(), displayName.strip(), color, normalize(email));
		try {
			users.insert(user, passwords.encode(password));
		}
		catch (DuplicateKeyException ex) {
			throw ApiException.conflict("That email already has an account. Log in instead");
		}
		return user;
	}

	@Transactional(readOnly = true)
	User logIn(String email, String password) {
		return users.findLogin(normalize(email))
			.filter(login -> passwords.matches(password, login.passwordHash()))
			.map(UserRepository.Login::user)
			.orElseThrow(() -> ApiException.unauthorized("Wrong email or password"));
	}
}
