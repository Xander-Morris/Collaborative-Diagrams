package com.collabdiagrams.sync;

import java.util.UUID;

import com.collabdiagrams.auth.UserPrincipal;
import com.collabdiagrams.board.BoardService;
import com.collabdiagrams.board.Role;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class TicketController {

	private final BoardService boards;

	private final Tickets tickets;

	TicketController(BoardService boards, Tickets tickets) {
		this.boards = boards;
		this.tickets = tickets;
	}

	record TicketResponse(String ticket) {
	}

	@PostMapping("/api/boards/{id}/ticket")
	TicketResponse issue(@AuthenticationPrincipal UserPrincipal user, @PathVariable UUID id) {
		boards.require(id, user.id(), Role.VIEWER);
		return new TicketResponse(tickets.issue(id, user.id(), user.loginVersion()));
	}
}
