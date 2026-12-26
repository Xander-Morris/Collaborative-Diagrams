package com.collabdiagrams.export;

import java.io.ByteArrayInputStream;
import java.time.Duration;
import java.util.Base64;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.function.BooleanSupplier;
import java.util.stream.IntStream;

import javax.imageio.ImageIO;

import com.collabdiagrams.IntegrationTest;
import com.collabdiagrams.TestClient;
import com.collabdiagrams.media.MediaStore;
import com.collabdiagrams.sync.BoardReader;
import com.collabdiagrams.sync.Elements;
import com.collabdiagrams.sync.SyncClient;
import com.collabdiagrams.web.ApiException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ExportTest extends IntegrationTest {

	@Autowired
	private JdbcClient jdbc;

	/** Adding a job here, unlike through the API, doesn't wake the server's own worker. */
	@Autowired
	private Exports exports;

	@Autowired
	private Typeface typeface;

	@Autowired
	private Renderer renderer;

	@Autowired
	private MediaStore media;

	private TestClient ada;

	private UUID adaId;

	private UUID board;

	private String path;

	@BeforeEach
	void createBoard() {
		jdbc.sql("DELETE FROM board_export").update();
		ada = account("Ada");
		adaId = UUID.fromString(ada.userId());
		var id = ada.createBoard("Plan: a/b");
		board = UUID.fromString(id);
		path = "/api/boards/" + id + "/exports";
	}

	private void drawShape() {
		var client = SyncClient.join(port, ada, board.toString(), null);
		client.next("welcome");
		client.submit(List.of(Elements.create(Elements.node("Hello"))));
		client.next("committed");
		client.drop();
	}

	private static void until(BooleanSupplier condition) {
		for (int tries = 0; !condition.getAsBoolean(); tries++) {
			assertThat(tries).isLessThan(200);
			try {
				Thread.sleep(50);
			}
			catch (InterruptedException ex) {
				throw new IllegalStateException(ex);
			}
		}
	}

	private String status(UUID id) {
		return exports.find(id, board, adaId).orElseThrow().status();
	}

	/** Asks for an export and checks on it until it is over. */
	private String export(TestClient person, String format) {
		var started = person.post(path, Map.of("format", format));
		assertThat(started.status()).isEqualTo(202);
		var export = path + "/" + started.text("id");
		until(() -> List.of("done", "failed").contains(person.get(export).text("status")));
		return export;
	}

	private void age(UUID id, String column, String interval) {
		jdbc.sql("UPDATE board_export SET " + column + " = now() - CAST(:interval AS interval) WHERE id = :id")
			.param("interval", interval)
			.param("id", id)
			.update();
	}

	@Test
	void aBoardIsExportedInTheBackground() throws Exception {
		drawShape();
		var png = ada.download(export(ada, "png") + "/file");
		assertThat(png.statusCode()).isEqualTo(200);
		assertThat(png.headers().firstValue("Content-Type")).contains("image/png");
		assertThat(png.headers().firstValue("Content-Disposition").orElseThrow()).startsWith("attachment")
			.contains("Plan-%20a-b.png");
		assertThat(ImageIO.read(new ByteArrayInputStream(png.body())).getWidth()).isEqualTo(448);

		var svg = ada.download(export(ada, "svg") + "/file");
		assertThat(svg.headers().firstValue("Content-Type")).contains("image/svg+xml");
		assertThat(new String(svg.body())).contains(">Hello</tspan>");

		var pdf = ada.download(export(ada, "pdf") + "/file");
		assertThat(pdf.headers().firstValue("Content-Type")).contains("application/pdf");
		assertThat(new String(pdf.body(), 0, 5)).isEqualTo("%PDF-");
	}

	@Test
	void picturesOnTheBoardAreInTheFile() {
		var picture = Base64.getDecoder().decode("R0lGODlhAQABAIAAAP8AAP///yH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==");
		var id = ada.upload("/api/boards/" + board + "/media", picture).text("id");
		var element = new HashMap<>(Elements.node("a"));
		element.putAll(Map.of("shape", "image", "label", "", "media", id));
		var client = SyncClient.join(port, ada, board.toString(), null);
		client.next("welcome");
		client.submit(List.of(Elements.create(element)));
		client.next("committed");
		client.drop();
		var svg = ada.download(export(ada, "svg") + "/file");
		assertThat(new String(svg.body())).contains("data:image/gif;base64," + Base64.getEncoder().encodeToString(picture));
	}

	@Test
	void anEmptyBoardSaysWhyItCannotBeExported() {
		var export = export(ada, "png");
		assertThat(ada.get(export).text("status")).isEqualTo("failed");
		assertThat(ada.get(export).text("error")).isEqualTo("This board is empty");
		assertThat(ada.get(export + "/file").status()).isEqualTo(404);
	}

	@Test
	void viewersCanExportButOnlySeeTheirOwn() {
		drawShape();
		var lin = account("Lin");
		assertThat(lin.post(path, Map.of("format", "svg")).status()).isEqualTo(404);
		ada.patch("/api/boards/" + board, Map.of("linkAccess", "viewer"));
		var export = export(lin, "svg");
		assertThat(lin.download(export + "/file").statusCode()).isEqualTo(200);
		assertThat(ada.get(export).status()).isEqualTo(404);
		assertThat(ada.get(export + "/file").status()).isEqualTo(404);
		assertThat(anonymous().get(export + "/file").status()).isEqualTo(401);

		ada.patch("/api/boards/" + board, Map.of("linkAccess", "none"));
		assertThat(lin.get(export).status()).isEqualTo(404);
		assertThat(lin.get(export + "/file").status()).isEqualTo(404);
	}

	@Test
	void theFormatMustBeOneOfThree() {
		assertThat(ada.post(path, Map.of("format", "gif")).status()).isEqualTo(400);
		assertThat(ada.post(path, Map.of()).status()).isEqualTo(400);
	}

	@Test
	void anUnexpectedFailureIsTriedAgainButNotForever() {
		var id = exports.add(board, adaId, Format.PNG).id();
		// An operation that never happened.
		jdbc.sql("UPDATE board_export SET seq = 99 WHERE id = :id").param("id", id).update();
		until(() -> ada.get(path + "/" + id).text("status").equals("failed"));
		assertThat(ada.get(path + "/" + id).text("error")).isEqualTo("Something went wrong. Try again");
		assertThat(jdbc.sql("SELECT attempts FROM board_export WHERE id = :id").param("id", id).query(Integer.class)
			.single()).isEqualTo(Exports.MAX_ATTEMPTS);
	}

	@Test
	void eachPersonHasALimit() {
		for (int i = 0; i < Exports.MAX_UNFINISHED; i++) {
			exports.add(board, adaId, Format.PNG);
		}
		assertThatThrownBy(() -> exports.add(board, adaId, Format.PNG)).isInstanceOf(ApiException.class);
		assertThat(ada.post(path, Map.of("format", "png")).status()).isEqualTo(429);

		jdbc.sql("UPDATE board_export SET status = 'done'").update();
		for (int i = Exports.MAX_UNFINISHED; i < Exports.MAX_PER_HOUR; i++) {
			exports.add(board, adaId, Format.PNG);
			jdbc.sql("UPDATE board_export SET status = 'done'").update();
		}
		assertThat(ada.post(path, Map.of("format", "png")).status()).isEqualTo(429);
	}

	@Test
	void noTwoWorkersGetTheSameJob() {
		var people = IntStream.range(0, 4).mapToObj(i -> UUID.fromString(account("P" + i).userId())).toList();
		var added = new HashSet<UUID>();
		people.forEach(person -> IntStream.range(0, 3)
			.forEach(_ -> added.add(exports.add(board, person, Format.SVG).id())));
		var claims = IntStream.range(0, 12)
			.mapToObj(_ -> CompletableFuture.supplyAsync(() -> exports.claim().orElseThrow().id()))
			.toList();
		assertThat(claims.stream().map(CompletableFuture::join)).containsExactlyInAnyOrderElementsOf(added);
		assertThat(exports.claim()).isEmpty();
	}

	@Test
	void aJobWhoseServerDiedGoesToAnother() {
		var id = exports.add(board, adaId, Format.SVG).id();
		var first = exports.claim().orElseThrow();
		assertThat(exports.claim()).isEmpty();
		age(id, "started_at", "6 minutes");
		var second = exports.claim().orElseThrow();
		assertThat(second.id()).isEqualTo(id);
		assertThat(second.attempt()).isEqualTo(2);

		// The first was only slow, and has nothing more to say about it.
		exports.finish(first, new byte[] { 1 });
		exports.fail(first, "Late");
		exports.retry(first);
		assertThat(status(id)).isEqualTo("running");
		assertThat(exports.file(id, board, adaId)).isEmpty();

		age(id, "started_at", "6 minutes");
		var third = exports.claim().orElseThrow();
		age(id, "started_at", "6 minutes");
		assertThat(exports.claim()).isEmpty();
		assertThat(status(id)).isEqualTo("failed");
		exports.finish(third, new byte[] { 3 });
		assertThat(status(id)).isEqualTo("failed");
	}

	@Test
	void filesLastAnHour() {
		var id = exports.add(board, adaId, Format.SVG).id();
		exports.finish(exports.claim().orElseThrow(), new byte[] { 1 });
		exports.deleteOld();
		assertThat(ada.download(path + "/" + id + "/file").body()).containsExactly(1);
		age(id, "created_at", "61 minutes");
		assertThat(ada.get(path + "/" + id).status()).isEqualTo(404);
		assertThat(ada.get(path + "/" + id + "/file").status()).isEqualTo(404);
		assertThat(count()).isEqualTo(1);
		exports.deleteOld();
		assertThat(count()).isZero();
	}

	private int count() {
		return jdbc.sql("SELECT count(*) FROM board_export").query(Integer.class).single();
	}

	@Test
	void exportsGoWithTheirBoardOrAccount() {
		exports.add(board, adaId, Format.SVG);
		ada.delete("/api/boards/" + board);
		assertThat(count()).isZero();

		var lin = account("Lin");
		var shared = ada.createBoard("Shared");
		exports.add(UUID.fromString(shared), UUID.fromString(lin.userId()), Format.SVG);
		assertThat(lin.post("/api/me/delete", Map.of("password", "correct horse")).status()).isEqualTo(204);
		assertThat(count()).isZero();
	}

	@Test
	void stoppingTheServerLeavesItsJobForAnother() throws Exception {
		var id = exports.add(board, adaId, Format.SVG).id();
		var reading = new CountDownLatch(1);
		var stopped = new CountDownLatch(1);
		var slow = mock(BoardReader.class);
		when(slow.elementsAt(any(), anyLong())).then(_ -> {
			reading.countDown();
			awaitStubbornly(stopped);
			return List.of();
		});
		var worker = new ExportWorker(exports, slow, typeface, renderer, media);
		reading.await();
		assertThat(status(id)).isEqualTo("running");
		worker.destroy();
		assertThat(status(id)).isEqualTo("queued");
		stopped.countDown();
		// It neither fails the job nor takes it back.
		Thread.sleep(200);
		assertThat(status(id)).isEqualTo("queued");
	}

	/** Like a drawing, which takes no notice of being interrupted. */
	private static void awaitStubbornly(CountDownLatch latch) {
		while (latch.getCount() > 0) {
			Thread.onSpinWait();
		}
	}

	@Test
	void theWorkerSurvivesALostDatabaseAndRunningOutOfMemory() {
		var job = new Exports.Job(UUID.randomUUID(), board, 1, Format.PNG, 1);
		var queue = mock(Exports.class);
		var retried = new CountDownLatch(1);
		when(queue.claim()).thenThrow(new IllegalStateException("No database"))
			.thenReturn(Optional.of(job))
			.thenReturn(Optional.empty());
		doAnswer(_ -> {
			retried.countDown();
			return null;
		}).when(queue).retry(job);
		var large = mock(BoardReader.class);
		when(large.elementsAt(board, 1)).thenThrow(new OutOfMemoryError("Too many shapes"));
		var worker = new ExportWorker(queue, large, typeface, renderer, media);
		until(() -> {
			worker.wake();
			return retried.getCount() == 0;
		});
		worker.destroy();
	}

	@Test
	void theLeaseIsConfigurable() {
		exports.add(board, adaId, Format.SVG);
		var impatient = new Exports(jdbc, Duration.ZERO);
		assertThat(impatient.claim().orElseThrow().attempt()).isEqualTo(1);
		assertThat(impatient.claim().orElseThrow().attempt()).isEqualTo(2);
	}
}
