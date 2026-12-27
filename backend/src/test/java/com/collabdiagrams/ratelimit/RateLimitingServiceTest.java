package com.collabdiagrams.ratelimit;

import java.time.Duration;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class RateLimitingServiceTest {

	private final UUID person = UUID.randomUUID();

	private static Duration time(Runnable action) {
		var start = System.nanoTime();
		action.run();
		return Duration.ofNanos(System.nanoTime() - start);
	}

	@Test
	void editsWaitOnlyAfterABurst() {
		var limits = new RateLimitingService(2, 3, 1, 1);
		assertThat(time(() -> {
			for (var i = 0; i < 3; i++) {
				limits.awaitEdit(person);
			}
		})).isLessThan(Duration.ofMillis(400));
		assertThat(time(() -> limits.awaitEdit(person))).isGreaterThan(Duration.ofMillis(50));
	}

	@Test
	void onePersonDoesNotSlowDownAnother() {
		var limits = new RateLimitingService(1, 1, 1, 1);
		limits.awaitEdit(person);
		assertThat(time(() -> limits.awaitEdit(UUID.randomUUID()))).isLessThan(Duration.ofMillis(500));
	}

	@Test
	void requestsAreRefusedAfterABurst() {
		var limits = new RateLimitingService(1, 1, 1, 2);
		assertThat(limits.request(person)).isZero();
		assertThat(limits.request(person)).isZero();
		assertThat(limits.request(person)).isBetween(Duration.ofNanos(1), Duration.ofSeconds(1));
		assertThat(limits.request(UUID.randomUUID())).isZero();
	}

	@Test
	void editsAndRequestsAreCountedApart() {
		var limits = new RateLimitingService(1, 1, 1, 1);
		limits.awaitEdit(person);
		assertThat(limits.request(person)).isZero();
	}
}
