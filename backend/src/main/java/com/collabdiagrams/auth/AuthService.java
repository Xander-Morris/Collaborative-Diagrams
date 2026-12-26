package com.collabdiagrams.auth;

import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import java.util.stream.Collectors;

import com.collabdiagrams.auth.UserRepository.Login;
import com.collabdiagrams.web.ApiException;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.context.request.RequestContextHolder;

/** Finds or makes the account of whoever Google or GitHub says has logged in, and deletes accounts. */
@Service
public class AuthService {

	/** Readable on both themes. Cursors and presence avatars use these. */
	private static final List<String> COLORS = List.of("#e5484d", "#d6409f", "#8e4ec6", "#3e63dd", "#0091a8",
			"#30a46c", "#b8860b", "#f76b15");

	/** The longest the database takes. */
	private static final int MAX_NAME = 60;

	private final UserRepository users;

	private final FindByIndexNameSessionRepository<?> sessions;

	private final TransactionTemplate transaction;

	private final ApplicationEventPublisher events;

	AuthService(UserRepository users, FindByIndexNameSessionRepository<?> sessions, TransactionTemplate transaction,
			ApplicationEventPublisher events) {
		this.users = users;
		this.sessions = sessions;
		this.transaction = transaction;
		this.events = events;
	}

	/** Email addresses are compared without regard to case. */
	public static String normalize(String email) {
		return email.strip().toLowerCase(Locale.ROOT);
	}

	/**
	 * The account this provider's id belongs to, or else the one with this email, or else a new one.
	 *
	 * @param email must be proven to be theirs
	 */
	UserPrincipal signIn(Provider provider, String providerId, String email, String name) {
		var address = normalize(email);
		var login = users.findLogin(provider, providerId)
			.or(() -> users.insert(newUser(address, name), provider, providerId))
			.or(() -> link(address, provider, providerId))
			// Whoever has the email now may not be who had it when the account was made.
			.orElseThrow(() -> new OAuth2AuthenticationException("email_taken"));
		return new UserPrincipal(login.id(), login.version());
	}

	private static User newUser(String email, String name) {
		var color = COLORS.get(ThreadLocalRandom.current().nextInt(COLORS.size()));
		// Counted as the database does, which also avoids cutting an emoji in half.
		var shortened = name.strip()
			.codePoints()
			.limit(MAX_NAME)
			.mapToObj(Character::toString)
			.collect(Collectors.joining());
		return new User(UUID.randomUUID(), shortened, color, email);
	}

	/** Lets the owner of an existing account log in this way too. Empty when someone else here already does. */
	private Optional<Login> link(String email, Provider provider, String providerId) {
		var linked = transaction.execute(_ -> {
			var login = users.link(email, provider, providerId);
			login.ifPresent(found -> events.publishEvent(new LoggedOut(found.id())));
			return login;
		});
		// Emails weren't always checked, so a stranger may have made this account and still be logged in to it.
		linked.ifPresent(login -> endOtherSessions(login.id()));
		return linked;
	}

	/**
	 * Deletes someone's account and the boards they own. Their edits to other people's boards stay, because those
	 * boards are made of them, but no longer say whose they were.
	 */
	void deleteAccount(UUID id) {
		users.find(id).orElseThrow(() -> ApiException.unauthorized("Log in first"));
		transaction.executeWithoutResult(_ -> {
			// Boards before the account, the order in which saving an edit locks them. Otherwise the two could deadlock.
			events.publishEvent(new AccountDeleted(id));
			users.erase(id);
			events.publishEvent(new LoggedOut(id));
		});
		endOtherSessions(id);
	}

	/** Every session but this browser's, which the request that called this goes on to replace or end. */
	private void endOtherSessions(UUID userId) {
		var current = RequestContextHolder.currentRequestAttributes().getSessionId();
		sessions.findByPrincipalName(userId.toString())
			.keySet()
			.stream()
			.filter(session -> !session.equals(current))
			.forEach(sessions::deleteById);
	}
}
