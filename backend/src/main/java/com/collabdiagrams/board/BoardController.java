package com.collabdiagrams.board;

import java.util.List;
import java.util.UUID;

import com.collabdiagrams.auth.UserPrincipal;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/boards")
class BoardController {

	private final BoardService boards;

	BoardController(BoardService boards) {
		this.boards = boards;
	}

	/**
	 * Something besides spaces and control characters, and nothing that Postgres can't store. Never tries a character
	 * twice, so that long input is no slower.
	 */
	private static final String TITLE = "(?U)[\\s\\p{Cntrl}&&[^\\x00]]*+[^\\s\\p{Cntrl}\\p{Cs}][^\\x00\\p{Cs}]*+";

	record CreateRequest(@NotNull @Pattern(regexp = TITLE) @Size(max = 120) String title) {
	}

	/** Omitted fields are unchanged. */
	record UpdateRequest(@Pattern(regexp = TITLE) @Size(max = 120) String title, LinkAccess linkAccess) {
	}

	record InviteRequest(@NotBlank @Email @Size(max = 254) String email, @NotNull Role role) {
	}

	record RoleRequest(@NotNull Role role) {
	}

	@GetMapping
	BoardService.Page list(@AuthenticationPrincipal UserPrincipal user, @RequestParam(required = false) String cursor,
			@RequestParam(defaultValue = "20") @Min(1) @Max(100) int limit) {
		return boards.list(user.id(), cursor, limit);
	}

	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	Board create(@AuthenticationPrincipal UserPrincipal user, @Valid @RequestBody CreateRequest body) {
		return boards.create(user.id(), body.title());
	}

	@GetMapping("/{id}")
	Board get(@AuthenticationPrincipal UserPrincipal user, @PathVariable UUID id) {
		return boards.require(id, user.id(), Role.VIEWER);
	}

	@PatchMapping("/{id}")
	Board update(@AuthenticationPrincipal UserPrincipal user, @PathVariable UUID id,
			@Valid @RequestBody UpdateRequest body) {
		return boards.update(id, user.id(), body.title(), body.linkAccess());
	}

	@DeleteMapping("/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void delete(@AuthenticationPrincipal UserPrincipal user, @PathVariable UUID id) {
		boards.delete(id, user.id());
	}

	@PostMapping("/{id}/join")
	Board join(@AuthenticationPrincipal UserPrincipal user, @PathVariable UUID id) {
		return boards.join(id, user.id());
	}

	@GetMapping("/{id}/members")
	List<Member> members(@AuthenticationPrincipal UserPrincipal user, @PathVariable UUID id) {
		return boards.members(id, user.id());
	}

	@PostMapping("/{id}/members")
	@ResponseStatus(HttpStatus.CREATED)
	Member invite(@AuthenticationPrincipal UserPrincipal user, @PathVariable UUID id,
			@Valid @RequestBody InviteRequest body) {
		return boards.invite(id, user.id(), body.email(), body.role());
	}

	@PutMapping("/{id}/members/{memberId}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void changeRole(@AuthenticationPrincipal UserPrincipal user, @PathVariable UUID id, @PathVariable UUID memberId,
			@Valid @RequestBody RoleRequest body) {
		boards.changeRole(id, user.id(), memberId, body.role());
	}

	@DeleteMapping("/{id}/members/{memberId}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void removeMember(@AuthenticationPrincipal UserPrincipal user, @PathVariable UUID id,
			@PathVariable UUID memberId) {
		boards.removeMember(id, user.id(), memberId);
	}
}
