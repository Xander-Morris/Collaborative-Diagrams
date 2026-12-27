package com.collabdiagrams.media;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.SequenceInputStream;
import java.time.Duration;
import java.util.Enumeration;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;

import com.collabdiagrams.auth.UserPrincipal;
import com.collabdiagrams.board.BoardService;
import com.collabdiagrams.board.Role;
import com.collabdiagrams.web.ApiException;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpRange;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** The pictures and videos on a board. Seeing one takes the same access as seeing the board. */
@RestController
@RequestMapping("/api/boards/{boardId}/media")
class MediaController {

	/**
	 * The most of a file in memory at once, and the most of a video sent at once. Browsers ask for more as they play, so
	 * what nobody watches is never read.
	 */
	static final int MAX_PART = 1024 * 1024;

	private final BoardService boards;

	private final MediaStore media;

	private final Uploads uploads;

	MediaController(BoardService boards, MediaStore media, Uploads uploads) {
		this.boards = boards;
		this.media = media;
		this.uploads = uploads;
	}

	record Uploaded(UUID id) {
	}

	/** The body is the file itself. */
	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	Uploaded upload(@AuthenticationPrincipal UserPrincipal user, @PathVariable UUID boardId,
			HttpServletRequest request) throws IOException, InterruptedException {
		boards.require(boardId, user.id(), Role.EDITOR);
		return new Uploaded(
				uploads.add(boardId, user.id(), request.getContentLengthLong(), request.getInputStream()));
	}

	/** Makes a file from another board available on this one, for pasting what was copied there. */
	@PutMapping("/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void share(@AuthenticationPrincipal UserPrincipal user, @PathVariable UUID boardId, @PathVariable UUID id) {
		boards.require(boardId, user.id(), Role.EDITOR);
		if (!media.share(id, boardId, user.id())) {
			throw notFound();
		}
	}

	@GetMapping("/{id}")
	ResponseEntity<?> get(@AuthenticationPrincipal UserPrincipal user, @PathVariable UUID boardId,
			@PathVariable UUID id, @RequestHeader HttpHeaders headers) {
		boards.require(boardId, user.id(), Role.VIEWER);
		var info = media.find(id, boardId).orElseThrow(MediaController::notFound);
		var response = ResponseEntity.ok()
			.header(HttpHeaders.CONTENT_TYPE, info.type())
			.header(HttpHeaders.ACCEPT_RANGES, "bytes")
			// A file never changes, so a browser needs it only once.
			.cacheControl(CacheControl.maxAge(Duration.ofDays(365)).cachePrivate().immutable());
		var ranges = ranges(headers);
		// Asking for several parts at once is rare, and answering with the whole file is allowed.
		if (ranges.size() != 1) {
			return response.contentLength(info.size()).body(new InputStreamResource(whole(id, info.size())));
		}
		var start = ranges.getFirst().getRangeStart(info.size());
		if (start >= info.size()) {
			return ResponseEntity.status(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
				.header(HttpHeaders.CONTENT_RANGE, "bytes */" + info.size())
				.build();
		}
		var end = Math.min(ranges.getFirst().getRangeEnd(info.size()), start + MAX_PART - 1);
		return ResponseEntity.status(HttpStatus.PARTIAL_CONTENT)
			.headers(response.build().getHeaders())
			.header(HttpHeaders.CONTENT_RANGE, "bytes %d-%d/%d".formatted(start, end, info.size()))
			.body(media.read(id, start, end - start + 1));
	}

	/** Reads the next part only once the one before has been sent. */
	private InputStream whole(UUID id, int size) {
		var starts = IntStream.iterate(0, start -> start < size, start -> start + MAX_PART).iterator();
		return new SequenceInputStream(new Enumeration<>() {

			@Override
			public boolean hasMoreElements() {
				return starts.hasNext();
			}

			@Override
			public InputStream nextElement() {
				var start = starts.nextInt();
				return new ByteArrayInputStream(media.read(id, start, Math.min(MAX_PART, size - start)));
			}
		});
	}

	/** A range that makes no sense counts as none. */
	private static List<HttpRange> ranges(HttpHeaders headers) {
		try {
			return headers.getRange();
		}
		catch (IllegalArgumentException ex) {
			return List.of();
		}
	}

	private static ApiException notFound() {
		return ApiException.notFound("File not found");
	}
}
