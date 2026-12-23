package com.collabdiagrams.auth;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

import com.collabdiagrams.web.ApiException;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Creates and finds users. {@code currentId} is whoever the browser is signed in as, or null. */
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

	private final ApplicationEventPublisher events;

	AuthService(UserRepository users, PasswordEncoder passwords, ApplicationEventPublisher events) {
		this.users = users;
		this.passwords = passwords;
		this.events = events;
	}

	/** Email addresses are compared without regard to case. */
	public static String normalize(String email) {
		return email.strip().toLowerCase(Locale.ROOT);
	}

	/** Someone who is already signed in keeps their account, so a double click is harmless. */
	User guest(UUID currentId, String displayName) {
		return current(currentId).orElseGet(() -> createGuest(displayName == null || displayName.isBlank()
				? "Guest " + ThreadLocalRandom.current().nextInt(1000, 10_000) : displayName.strip()));
	}

	/** A guest keeps their id, and with it their boards. */
	User signUp(UUID currentId, String displayName, String email, String password) {
		if (password.getBytes(StandardCharsets.UTF_8).length > MAX_PASSWORD_BYTES) {
			throw ApiException.badRequest("That password is too long");
		}
		var user = current(currentId).filter(User::guest).orElseGet(() -> createGuest(displayName.strip()));
		try {
			users.addLogin(user.id(), displayName.strip(), normalize(email), passwords.encode(password));
		}
		catch (DuplicateKeyException ex) {
			throw ApiException.conflict("That email already has an account. Log in instead");
		}
		events.publishEvent(new GuestSignedIn(user.id(), user.id()));
		return users.find(user.id()).orElseThrow();
	}

	User logIn(UUID currentId, String email, String password) {
		var user = users.findLogin(normalize(email))
			.filter(login -> login.passwordHash() != null && passwords.matches(password, login.passwordHash()))
			.map(UserRepository.Login::user)
			.orElseThrow(() -> ApiException.unauthorized("Wrong email or password"));
		current(currentId).filter(User::guest)
			.ifPresent(guest -> events.publishEvent(new GuestSignedIn(guest.id(), user.id())));
		return user;
	}

	private Optional<User> current(UUID id) {
		return Optional.ofNullable(id).flatMap(users::find);
	}

	private User createGuest(String displayName) {
		var color = COLORS.get(ThreadLocalRandom.current().nextInt(COLORS.size()));
		var user = new User(UUID.randomUUID(), displayName, color, null, true);
		users.insertGuest(user.id(), user.displayName(), user.color());
		return user;
	}
}
