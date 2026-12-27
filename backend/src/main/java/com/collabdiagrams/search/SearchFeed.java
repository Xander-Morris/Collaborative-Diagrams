package com.collabdiagrams.search;

import java.time.Duration;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

import com.collabdiagrams.sync.EditsSaved;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;

/**
 * Sends edits on their way to the search index, in the background so that editing never waits for it. Works only when
 * there is something to do, so that a scale-to-zero database can go idle.
 */
@Component
class SearchFeed implements DisposableBean {

	static final Duration LONGEST_WAIT = Duration.ofMinutes(1);

	private static final Duration FIRST_WAIT = Duration.ofSeconds(1);

	private static final Logger logger = LoggerFactory.getLogger(SearchFeed.class);

	private final Semaphore wakeUps = new Semaphore(0);

	/** Boards that may have something new. */
	private final Set<UUID> waiting = ConcurrentHashMap.newKeySet();

	private final Delivery delivery;

	private volatile boolean checkAll;

	private volatile boolean stopped;

	private final Thread thread;

	SearchFeed(Delivery delivery) {
		this.delivery = delivery;
		this.thread = Thread.ofVirtual().name("search-feed").start(this::run);
	}

	/** Only after the transaction, or the edits couldn't be read yet. */
	@TransactionalEventListener
	void onEditsSaved(EditsSaved event) {
		waiting.add(event.boardId());
		wakeUps.release();
	}

	/**
	 * Finds what a server left behind when it stopped. Hourly at the same time as the other cleanups, so that a
	 * scale-to-zero database wakes once for all of them.
	 */
	@EventListener(ApplicationReadyEvent.class)
	@Scheduled(cron = "0 0 * * * *")
	void checkAll() {
		checkAll = true;
		wakeUps.release();
	}

	private void run() {
		var wait = FIRST_WAIT;
		try {
			while (!stopped) {
				if (waiting.isEmpty() && !checkAll) {
					wakeUps.acquire();
				}
				else {
					// Something failed. A new edit is a reason to try again sooner.
					wakeUps.tryAcquire(wait.toMillis(), TimeUnit.MILLISECONDS);
				}
				wakeUps.drainPermits();
				wait = deliverAll() ? FIRST_WAIT : longer(wait);
			}
		}
		catch (InterruptedException ex) {
			// Shutting down.
		}
	}

	static Duration longer(Duration wait) {
		var doubled = wait.multipliedBy(2);
		return doubled.compareTo(LONGEST_WAIT) < 0 ? doubled : LONGEST_WAIT;
	}

	/** Returns whether it all worked. What didn't is still waiting. */
	private boolean deliverAll() {
		if (checkAll) {
			checkAll = false;
			try {
				waiting.addAll(delivery.behind());
			}
			catch (RuntimeException ex) {
				logger.warn("Could not look for edits that search is missing", ex);
				checkAll = true;
				return false;
			}
		}
		boolean worked = true;
		for (var boardId : List.copyOf(waiting)) {
			// Before reading its edits, so that one saved meanwhile puts it back.
			waiting.remove(boardId);
			try {
				delivery.deliver(boardId);
			}
			catch (RuntimeException ex) {
				logger.warn("Could not send the edits of board {} to search", boardId, ex);
				waiting.add(boardId);
				worked = false;
			}
		}
		return worked;
	}

	/** Whatever is unfinished is found when a server starts. */
	@Override
	public void destroy() {
		stopped = true;
		thread.interrupt();
	}
}
