package com.collabdiagrams.media;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import javax.sql.DataSource;

import com.collabdiagrams.IntegrationTest;
import com.collabdiagrams.TestClient;
import com.collabdiagrams.web.ApiException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class UploadsTest extends IntegrationTest {

	private static final byte[] GIF = "GIF89a and the rest".getBytes(StandardCharsets.ISO_8859_1);

	@Autowired
	private MediaStore media;

	@Autowired
	private DataSource database;

	private TestClient ada;

	private UUID board;

	@BeforeEach
	void createBoard() {
		ada = account("Ada");
		board = UUID.fromString(ada.createBoard("Plan"));
	}

	/** A file that stops arriving until the latch opens. */
	private static InputStream stalled(CountDownLatch started, CountDownLatch resume) {
		return new ByteArrayInputStream(GIF) {

			@Override
			public byte[] readNBytes(int length) throws IOException {
				started.countDown();
				try {
					resume.await();
				}
				catch (InterruptedException ex) {
					throw new IOException(ex);
				}
				return super.readNBytes(length);
			}
		};
	}

	@Test
	void onlySoMuchIsHeldInMemoryAtOnce() throws Exception {
		var uploads = new Uploads(media, Duration.ZERO);
		var user = UUID.fromString(ada.userId());
		var started = new CountDownLatch(2);
		var resume = new CountDownLatch(1);
		try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
			// One doesn't say how large it is, and one claims more than is ever read. Both count as the largest.
			var first = threads.submit(() -> uploads.add(board, user, -1, stalled(started, resume)));
			var second = threads.submit(() -> uploads.add(board, user, Long.MAX_VALUE, stalled(started, resume)));
			try {
				assertThat(started.await(10, TimeUnit.SECONDS)).isTrue();
				assertThatThrownBy(() -> uploads.add(board, user, GIF.length, new ByteArrayInputStream(GIF)))
					.isInstanceOf(ApiException.class)
					.hasMessageContaining("Try again in a moment");
			}
			finally {
				resume.countDown();
			}
			assertThat(first.get()).isNotEqualTo(second.get());
		}
		// Refused files give their space back too.
		for (int i = 0; i < 3; i++) {
			assertThatThrownBy(() -> uploads.add(board, user, -1, new ByteArrayInputStream(new byte[1])))
				.hasMessageContaining("Only PNG");
		}
		assertThat(uploads.add(board, user, -1, new ByteArrayInputStream(GIF))).isNotNull();
	}

	@Test
	void waitingUploadsLeaveTheDatabaseToOthers() throws Exception {
		var lin = account("Lin");
		var statuses = new ArrayList<Future<Integer>>();
		try (var threads = Executors.newVirtualThreadPerTaskExecutor(); var connection = database.getConnection()) {
			connection.setAutoCommit(false);
			try (var statement = connection.createStatement()) {
				// As if another server were in the middle of saving a file.
				statement.execute("SELECT pg_advisory_xact_lock(hashtextextended('media', 0))");
				// More than there are database connections.
				for (int i = 0; i < 15; i++) {
					statuses.add(threads.submit(() -> ada.upload("/api/boards/" + board + "/media", GIF).status()));
				}
				Thread.sleep(500);
				var other = threads.submit(() -> lin.get("/api/me").status());
				assertThat(other.get(5, TimeUnit.SECONDS)).isEqualTo(200);
				assertThat(statuses).noneMatch(Future::isDone);
			}
			finally {
				connection.rollback();
			}
			for (var status : statuses) {
				assertThat(status.get()).isEqualTo(201);
			}
		}
	}
}
