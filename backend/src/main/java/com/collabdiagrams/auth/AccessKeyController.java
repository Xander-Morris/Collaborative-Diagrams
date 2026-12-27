package com.collabdiagrams.auth;

import java.time.OffsetDateTime;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** The key someone gives to their AI. */
@RestController
@RequestMapping("/api/me/key")
class AccessKeyController {

	private final AccessKeys keys;

	AccessKeyController(AccessKeys keys) {
		this.keys = keys;
	}

	/** @param createdAt null when they have no key */
	record KeyStatus(OffsetDateTime createdAt) {
	}

	record NewKey(String key) {
	}

	@GetMapping
	KeyStatus status(@AuthenticationPrincipal UserPrincipal user) {
		return new KeyStatus(keys.createdAt(user.id()).orElse(null));
	}

	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	NewKey create(@AuthenticationPrincipal UserPrincipal user) {
		return new NewKey(keys.create(user));
	}

	@DeleteMapping
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void remove(@AuthenticationPrincipal UserPrincipal user) {
		keys.remove(user.id());
	}
}
