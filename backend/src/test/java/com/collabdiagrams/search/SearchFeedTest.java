package com.collabdiagrams.search;

import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;

import com.collabdiagrams.sync.EditsSaved;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.after;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class SearchFeedTest {

	private final Delivery delivery = mock(Delivery.class);

	private final SearchFeed feed = new SearchFeed(delivery);

	private final UUID board = UUID.randomUUID();

	@AfterEach
	void stop() {
		feed.destroy();
	}

	@Test
	void aFailedBoardIsTriedAgainAndDoesNotStopOthers() {
		var other = UUID.randomUUID();
		doThrow(new IllegalStateException("Kafka is down")).doNothing().when(delivery).deliver(board);
		feed.onEditsSaved(new EditsSaved(board));
		feed.onEditsSaved(new EditsSaved(other));
		verify(delivery, timeout(900)).deliver(other);
		// Nothing else wakes it.
		verify(delivery, timeout(5000).times(2)).deliver(board);
		verify(delivery, after(300).times(2)).deliver(board);
	}

	@Test
	void aFailedCheckIsRepeated() {
		when(delivery.behind()).thenThrow(new IllegalStateException("The database is down")).thenReturn(List.of(board));
		feed.checkAll();
		verify(delivery, timeout(5000)).deliver(board);
	}

	@Test
	void waitsGrowUpToAMinute() {
		assertThat(SearchFeed.longer(Duration.ofSeconds(1))).isEqualTo(Duration.ofSeconds(2));
		assertThat(SearchFeed.longer(Duration.ofSeconds(32))).isEqualTo(SearchFeed.LONGEST_WAIT);
	}

	/** Not every kind of work notices being interrupted. */
	@Test
	void stopsAfterTheWorkInProgress() throws Exception {
		var started = new CountDownLatch(1);
		var finish = new CountDownLatch(1);
		doAnswer(_ -> {
			started.countDown();
			while (finish.getCount() > 0) {
				Thread.onSpinWait();
			}
			Thread.interrupted();
			return null;
		}).when(delivery).deliver(board);
		feed.onEditsSaved(new EditsSaved(board));
		started.await();
		feed.destroy();
		var late = UUID.randomUUID();
		feed.onEditsSaved(new EditsSaved(late));
		finish.countDown();
		verify(delivery, after(500).never()).deliver(late);
	}
}
