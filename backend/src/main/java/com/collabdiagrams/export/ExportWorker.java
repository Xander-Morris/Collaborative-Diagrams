package com.collabdiagrams.export;

import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.Semaphore;

import com.collabdiagrams.export.Exports.Job;
import com.collabdiagrams.media.MediaStore;
import com.collabdiagrams.sync.BoardReader;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.stereotype.Component;

/**
 * Makes the files, one at a time so that several large boards can't use up the memory. Looks for work only when woken,
 * never on a timer, so that a scale-to-zero database can go idle.
 */
@Component
class ExportWorker implements DisposableBean {

	private static final Logger logger = LoggerFactory.getLogger(ExportWorker.class);

	/** Starts with one, to pick up whatever was waiting when the server started. */
	private final Semaphore wakeUps = new Semaphore(1);

	private final Exports exports;

	private final BoardReader boards;

	private final Typeface typeface;

	private final Renderer renderer;

	private final MediaStore media;

	private volatile Job current;

	private volatile boolean stopped;

	private final Thread thread;

	ExportWorker(Exports exports, BoardReader boards, Typeface typeface, Renderer renderer, MediaStore media) {
		this.exports = exports;
		this.boards = boards;
		this.typeface = typeface;
		this.renderer = renderer;
		this.media = media;
		// Drawing is pure computation. On a virtual thread it would hold up the threads that serve requests.
		this.thread = Thread.ofPlatform()
			.name("export-worker")
			.daemon()
			.priority(Thread.MIN_PRIORITY)
			.start(this::run);
	}

	/** There may be work. */
	void wake() {
		wakeUps.release();
	}

	private void run() {
		try {
			while (true) {
				wakeUps.acquire();
				wakeUps.drainPermits();
				try {
					workUntilDone();
				}
				catch (RuntimeException ex) {
					logger.warn("Could not reach the export queue", ex);
				}
			}
		}
		catch (InterruptedException ex) {
			// Shutting down.
		}
	}

	private void workUntilDone() {
		Optional<Job> job;
		while (!stopped && (job = exports.claim()).isPresent()) {
			current = job.get();
			export(current);
			current = null;
		}
	}

	private void export(Job job) {
		try {
			var drawing = Drawing.of(boards.elementsAt(job.boardId(), job.seq()), typeface);
			exports.finish(job, renderer.render(drawing, job.format(),
					id -> media.file(UUID.fromString(id), job.boardId())));
		}
		catch (ExportFailed ex) {
			exports.fail(job, ex.getMessage());
		}
		// Running out of memory ends this drawing, but shouldn't end the worker.
		catch (Exception | OutOfMemoryError ex) {
			logger.error("Export {} failed on try {}", job.id(), job.attempt(), ex);
			exports.retry(job);
		}
	}

	/** Leaves an unfinished job for another server, or for this one when it is back. */
	@Override
	public void destroy() {
		stopped = true;
		var job = current;
		if (job != null) {
			exports.retry(job);
		}
		thread.interrupt();
	}
}
