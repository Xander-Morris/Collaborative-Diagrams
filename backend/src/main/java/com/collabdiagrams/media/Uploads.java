package com.collabdiagrams.media;

import java.io.IOException;
import java.io.InputStream;
import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;

import com.collabdiagrams.web.ApiException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/** Takes in files, which are held in memory while they are saved, without letting many at once use it all up. */
@Component
class Uploads {

	/** The same as {@code MAX_BYTES} in the frontend. */
	static final int MAX_BYTES = 20 * 1024 * 1024;

	/** One more than allowed is read, to notice files that are too large. */
	private static final int MOST_READ = MAX_BYTES + 1;

	private static final Duration PATIENCE = Duration.ofSeconds(20);

	private final MediaStore media;

	/** The bytes that may still be read. Two of the largest files fit at once, or many small ones. */
	private final Semaphore space = new Semaphore(2 * MOST_READ, true);

	/** The database saves one file at a time anyway. Waiting here instead doesn't use up its connections. */
	private final ReentrantLock saving = new ReentrantLock();

	private final Duration patience;

	@Autowired
	Uploads(MediaStore media) {
		this(media, PATIENCE);
	}

	Uploads(MediaStore media, Duration patience) {
		this.media = media;
		this.patience = patience;
	}

	/** @param length how long the body says it is, or negative when it doesn't */
	UUID add(UUID boardId, UUID userId, long length, InputStream body) throws IOException, InterruptedException {
		var needed = length < 0 ? MOST_READ : (int) Math.min(length, MOST_READ);
		if (!space.tryAcquire(needed, patience.toMillis(), TimeUnit.MILLISECONDS)) {
			throw ApiException.tooManyRequests("Many files are being uploaded right now. Try again in a moment");
		}
		try {
			return save(boardId, userId, body.readNBytes(MOST_READ));
		}
		finally {
			space.release(needed);
		}
	}

	private UUID save(UUID boardId, UUID userId, byte[] file) {
		if (file.length > MAX_BYTES) {
			throw ApiException.badRequest("Files can be up to 20 MB");
		}
		var type = MediaType.of(file)
			.orElseThrow(() -> ApiException.badRequest("Only PNG, JPEG, GIF, WebP, MP4, and WebM files work here"));
		saving.lock();
		try {
			return media.add(boardId, userId, type, file);
		}
		finally {
			saving.unlock();
		}
	}
}
