package com.collabdiagrams.auth;

import com.collabdiagrams.web.ApiException;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.password.PasswordEncoder;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;

class AuthServiceTest {

	/** Hashing is slow on purpose, so doing it for refused requests would let a stranger keep the server busy. */
	@Test
	void requestsOverTheLimitAreRefusedBeforeHashing() {
		var passwords = mock(PasswordEncoder.class);
		// Mocks answer false, which here means there have been too many codes.
		var auth = new AuthService(mock(UserRepository.class), mock(PendingSignUps.class), null,
				mock(PasswordResets.class), null, passwords, null, null, null);
		assertThatThrownBy(() -> auth.startSignUp("Ada", "ada@example.com", "correct horse", "::1"))
			.isInstanceOf(ApiException.class)
			.hasMessageContaining("429");
		assertThatThrownBy(() -> auth.startReset("ada@example.com", "::1")).isInstanceOf(ApiException.class)
			.hasMessageContaining("429");
		verifyNoInteractions(passwords);
	}
}
