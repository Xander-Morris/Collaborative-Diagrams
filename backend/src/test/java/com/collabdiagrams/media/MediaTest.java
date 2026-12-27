package com.collabdiagrams.media;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Map;
import java.util.UUID;

import com.collabdiagrams.IntegrationTest;
import com.collabdiagrams.TestClient;
import com.collabdiagrams.web.ApiException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.util.unit.DataSize;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class MediaTest extends IntegrationTest {

	private static final byte[] GIF = "GIF89a and the rest".getBytes(StandardCharsets.ISO_8859_1);

	@Autowired
	private JdbcClient jdbc;

	@Autowired
	private MediaStore store;

	private TestClient ada;

	private String board;

	private String path;

	@BeforeEach
	void createBoard() {
		// Other tests' files would count towards the total.
		jdbc.sql("DELETE FROM board_media").update();
		jdbc.sql("DELETE FROM media").update();
		ada = account("Ada");
		board = ada.createBoard("Plan");
		path = "/api/boards/" + board + "/media";
	}

	private String upload(byte[] file) {
		var response = ada.upload(path, file);
		assertThat(response.status()).isEqualTo(201);
		return response.text("id");
	}

	private static byte[] video(int size) {
		var file = new byte[size];
		for (int i = 0; i < size; i++) {
			file[i] = (byte) (i * 31 >> 3);
		}
		System.arraycopy("    ftypisom".getBytes(StandardCharsets.ISO_8859_1), 0, file, 0, 12);
		return file;
	}

	private long files() {
		return jdbc.sql("SELECT count(*) FROM media").query(Long.class).single();
	}

	@Test
	void anUploadedFileComesBackAsItWas() {
		var file = ada.download(path + "/" + upload(GIF));
		assertThat(file.statusCode()).isEqualTo(200);
		assertThat(file.body()).isEqualTo(GIF);
		assertThat(file.headers().firstValue("Content-Type")).contains("image/gif");
		assertThat(file.headers().firstValue("Cache-Control").orElseThrow()).contains("private", "immutable");
		assertThat(file.headers().firstValue("X-Content-Type-Options")).contains("nosniff");
	}

	private static String typeOf(String start) {
		return MediaType.of(start.getBytes(StandardCharsets.ISO_8859_1)).map(MediaType::value).orElse("none");
	}

	@Test
	void theTypeComesFromTheFileItself() {
		assertThat(typeOf("\u0089PNG\r\n\u001a\n")).isEqualTo("image/png");
		assertThat(typeOf("\u00ff\u00d8\u00ff\u00e0")).isEqualTo("image/jpeg");
		assertThat(typeOf("GIF87a")).isEqualTo("image/gif");
		assertThat(typeOf("RIFF\n\r12WEBPVP8 ")).isEqualTo("image/webp");
		assertThat(typeOf("1234ftypmp42")).isEqualTo("video/mp4");
		assertThat(typeOf("\u001aE\u00df\u00a3")).isEqualTo("video/webm");
		// A page, a drawing that can hold scripts, a photo that few browsers show, and an empty file.
		for (var other : new String[] { "<html>", "<svg>", "1234ftypheic", "" }) {
			assertThat(typeOf(other)).isEqualTo("none");
		}
	}

	@Test
	void otherFilesAreRefused() {
		var page = ada.upload(path, "<script>".getBytes(StandardCharsets.UTF_8));
		assertThat(page.status()).isEqualTo(400);
		assertThat(page.text("detail")).startsWith("Only PNG");
		var large = ada.upload(path, video(Uploads.MAX_BYTES + 1));
		assertThat(large.status()).isEqualTo(400);
		assertThat(large.text("detail")).isEqualTo("Files can be up to 20 MB");
		assertThat(files()).isZero();
	}

	@Test
	void videosAreSentInParts() {
		var video = video(3_000_000);
		var url = path + "/" + upload(video);

		var first = ada.download(url, "bytes=0-");
		assertThat(first.statusCode()).isEqualTo(206);
		assertThat(first.headers().firstValue("Content-Range")).contains("bytes 0-1048575/3000000");
		assertThat(first.headers().firstValue("Content-Type")).contains("video/mp4");
		assertThat(first.body()).isEqualTo(Arrays.copyOf(video, 1_048_576));

		var middle = ada.download(url, "bytes=2000000-2000009");
		assertThat(middle.headers().firstValue("Content-Range")).contains("bytes 2000000-2000009/3000000");
		assertThat(middle.body()).isEqualTo(Arrays.copyOfRange(video, 2_000_000, 2_000_010));

		assertThat(ada.download(url, "bytes=-5").body()).isEqualTo(Arrays.copyOfRange(video, 2_999_995, 3_000_000));

		var past = ada.download(url, "bytes=3000000-");
		assertThat(past.statusCode()).isEqualTo(416);
		assertThat(past.headers().firstValue("Content-Range")).contains("bytes */3000000");

		for (var odd : new String[] { "bytes=0-1,5-6", "nonsense" }) {
			var whole = ada.download(url, odd);
			assertThat(whole.statusCode()).isEqualTo(200);
			assertThat(whole.headers().firstValue("Content-Length")).contains("3000000");
			assertThat(whole.body()).isEqualTo(video);
		}
	}

	@Test
	void filesNeedAccessToTheirBoard() {
		var url = path + "/" + upload(GIF);
		var lin = account("Lin");
		assertThat(lin.download(url).statusCode()).isEqualTo(404);
		assertThat(anonymous().download(url).statusCode()).isEqualTo(401);
		ada.patch("/api/boards/" + board, Map.of("linkAccess", "viewer"));
		assertThat(lin.download(url).statusCode()).isEqualTo(200);
		assertThat(lin.upload(path, GIF).status()).isEqualTo(403);
	}

	@Test
	void aFileCanBeSharedWithAnotherBoardByWhoeverCanSeeIt() {
		var id = upload(GIF);
		var lin = account("Lin");
		var theirs = "/api/boards/" + lin.createBoard("Copy") + "/media/" + id;
		assertThat(lin.put(theirs, Map.of()).status()).isEqualTo(404);
		assertThat(lin.download(theirs).statusCode()).isEqualTo(404);

		ada.patch("/api/boards/" + board, Map.of("linkAccess", "viewer"));
		assertThat(lin.put(path + "/" + id, Map.of()).status()).isEqualTo(403);
		assertThat(lin.put(theirs, Map.of()).status()).isEqualTo(204);
		assertThat(lin.put(theirs, Map.of()).status()).isEqualTo(204);
		assertThat(files()).isEqualTo(1);

		// It outlives the board it came from, but not the last one that has it.
		ada.delete("/api/boards/" + board);
		store.deleteUnused();
		assertThat(lin.download(theirs).body()).isEqualTo(GIF);
		lin.delete(theirs.replaceAll("/media.*", ""));
		store.deleteUnused();
		assertThat(files()).isZero();
	}

	@Test
	void spaceIsLimited() {
		upload(GIF);
		var adaId = UUID.fromString(ada.userId());
		var twoFiles = DataSize.ofBytes(2 * GIF.length);
		var boardId = UUID.fromString(board);

		var small = new MediaStore(jdbc, twoFiles, DataSize.ofGigabytes(1));
		small.add(boardId, adaId, MediaType.GIF, GIF);
		assertThatThrownBy(() -> small.add(boardId, adaId, MediaType.GIF, GIF)).isInstanceOf(ApiException.class)
			.hasMessageContaining("used all your space");
		small.add(boardId, UUID.fromString(account("Lin").userId()), MediaType.GIF, GIF);

		var full = new MediaStore(jdbc, DataSize.ofGigabytes(1), twoFiles);
		assertThatThrownBy(() -> full.add(boardId, adaId, MediaType.GIF, GIF)).isInstanceOf(ApiException.class)
			.hasMessageContaining("no space left");
	}
}
