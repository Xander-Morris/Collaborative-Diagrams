package com.collabdiagrams.export;

import java.nio.charset.StandardCharsets;
import java.util.UUID;

import com.collabdiagrams.auth.UserPrincipal;
import com.collabdiagrams.board.BoardService;
import com.collabdiagrams.board.Role;
import com.collabdiagrams.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Exports are asked for, checked on until done, and then downloaded. Each step needs access to the board, so someone
 * who loses it also loses their exports.
 */
@RestController
@EnableScheduling
@RequestMapping("/api/boards/{boardId}/exports")
class ExportController {

	private final BoardService boards;

	private final Exports exports;

	private final ExportWorker worker;

	ExportController(BoardService boards, Exports exports, ExportWorker worker) {
		this.boards = boards;
		this.exports = exports;
		this.worker = worker;
	}

	record ExportRequest(@NotNull Format format) {
	}

	@PostMapping
	@ResponseStatus(HttpStatus.ACCEPTED)
	Exports.Export start(@AuthenticationPrincipal UserPrincipal user, @PathVariable UUID boardId,
			@Valid @RequestBody ExportRequest body) {
		boards.require(boardId, user.id(), Role.VIEWER);
		var export = exports.add(boardId, user.id(), body.format());
		worker.wake();
		return export;
	}

	@GetMapping("/{id}")
	Exports.Export status(@AuthenticationPrincipal UserPrincipal user, @PathVariable UUID boardId,
			@PathVariable UUID id) {
		boards.require(boardId, user.id(), Role.VIEWER);
		var export = exports.find(id, boardId, user.id()).orElseThrow(ExportController::notFound);
		if (export.unfinished()) {
			// If the server that had it died, someone waiting is what gets it going again.
			worker.wake();
		}
		return export;
	}

	@GetMapping("/{id}/file")
	ResponseEntity<byte[]> file(@AuthenticationPrincipal UserPrincipal user, @PathVariable UUID boardId,
			@PathVariable UUID id) {
		var board = boards.require(boardId, user.id(), Role.VIEWER);
		var file = exports.file(id, boardId, user.id()).orElseThrow(ExportController::notFound);
		// Characters that Windows doesn't allow in file names.
		var name = board.title().replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "-") + "." + file.format().value();
		return ResponseEntity.ok()
			.contentType(file.format().mediaType())
			.header(HttpHeaders.CONTENT_DISPOSITION,
					ContentDisposition.attachment().filename(name, StandardCharsets.UTF_8).build().toString())
			.body(file.bytes());
	}

	private static ApiException notFound() {
		return ApiException.notFound("This export has expired. Export the board again");
	}
}
