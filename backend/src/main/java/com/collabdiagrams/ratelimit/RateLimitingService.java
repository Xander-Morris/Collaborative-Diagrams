package com.collabdiagrams.ratelimit;

import java.time.Duration;
import java.util.UUID;

import com.github.benmanes.caffeine.cache.Caffeine;
import com.github.benmanes.caffeine.cache.LoadingCache;
import io.github.bucket4j.Bucket;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * Stops one person from flooding the server. Each has a bucket of edits and one of requests, shared by all their tabs,
 * which refill steadily. Kept in memory, so every server counts for itself.
 */
@Service
public class RateLimitingService {

	private final LoadingCache<UUID, Bucket> edits;

	private final LoadingCache<UUID, Bucket> requests;

	RateLimitingService(@Value("${app.limits.edits-per-second}") long editsPerSecond,
			@Value("${app.limits.edit-burst}") long editBurst,
			@Value("${app.limits.requests-per-second}") long requestsPerSecond,
			@Value("${app.limits.request-burst}") long requestBurst) {
		this.edits = buckets(editsPerSecond, editBurst);
		this.requests = buckets(requestsPerSecond, requestBurst);
	}

	private static LoadingCache<UUID, Bucket> buckets(long perSecond, long burst) {
		// By then a bucket is full again, so forgetting it doesn't give anyone more than they would have had.
		var refilled = Duration.ofSeconds(burst / perSecond).plusMinutes(1);
		return Caffeine.newBuilder()
			.expireAfterAccess(refilled)
			.build(_ -> Bucket.builder()
				.addLimit(limit -> limit.capacity(burst).refillGreedy(perSecond, Duration.ofSeconds(1)))
				.build());
	}

	/** Returns once this person may make another edit, which is at once unless they have made very many. */
	public void awaitEdit(UUID userId) {
		edits.get(userId).asBlocking().consumeUninterruptibly(1);
	}

	/** Counts a request. Returns zero if it may go ahead, and otherwise how long to wait before trying again. */
	Duration request(UUID userId) {
		return Duration.ofNanos(requests.get(userId).tryConsumeAndReturnRemaining(1).getNanosToWaitForRefill());
	}
}
