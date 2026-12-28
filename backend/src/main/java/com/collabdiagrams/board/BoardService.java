package com.collabdiagrams.board;

import java.util.List;
import java.util.UUID;

import com.collabdiagrams.auth.AccountDeleted;
import com.collabdiagrams.auth.AuthService;
import com.collabdiagrams.auth.UserRepository;
import com.collabdiagrams.web.ApiException;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional
public class BoardService {

	/**
	 * Something besides spaces and control characters, and nothing that Postgres can't store. Never tries a character
	 * twice, so that long input is no slower.
	 */
	public static final String TITLE = "(?U)[\\s\\p{Cntrl}&&[^\\x00]]*+[^\\s\\p{Cntrl}\\p{Cs}][^\\x00\\p{Cs}]*+";

	public static final int MAX_TITLE = 120;

	/** Anything that Postgres can store, or nothing at all. */
	static final String DESCRIPTION = "[^\\x00\\p{Cs}]*+";

	static final int MAX_DESCRIPTION = 1000;

	private final BoardRepository boards;

	private final UserRepository users;

	private final ApplicationEventPublisher events;

	BoardService(BoardRepository boards, UserRepository users, ApplicationEventPublisher events) {
		this.boards = boards;
		this.users = users;
		this.events = events;
	}

	/** Someone may have gained or lost access, so live connections need checking. */
	public record AccessChanged(UUID boardId) {
	}

	/** People with the board open are looking at its old title, description, or sharing. */
	public record DetailsChanged(UUID boardId) {
	}

	public record Page(List<Board> items, String nextCursor) {
	}

	/** Throws 404 when the user can't see the board and 403 when they can but lack the role. */
	@Transactional(readOnly = true)
	public Board require(UUID boardId, UUID userId, Role role) {
		var board = boards.find(boardId, userId).orElseThrow(() -> ApiException.notFound("Board not found"));
		if (!board.role().atLeast(role)) {
			throw ApiException.forbidden("This needs the " + role.value() + " role");
		}
		return board;
	}

	@Transactional(readOnly = true)
	public Page list(UUID userId, String cursor, int limit) {
		var after = cursor == null ? null : BoardCursor.decode(cursor);
		// One extra row says whether there is a next page.
		var rows = boards.listForMember(userId, after, limit + 1);
		if (rows.size() <= limit) {
			return new Page(rows, null);
		}
		var items = rows.subList(0, limit);
		var last = items.getLast();
		return new Page(items, new BoardCursor(last.updatedAt(), last.id()).encode());
	}

	public Board create(UUID userId, String title) {
		var id = UUID.randomUUID();
		boards.insert(id, userId, title.strip());
		return require(id, userId, Role.OWNER);
	}

	/** Null fields are left alone. Editors may rename and describe it; only the owner controls sharing. */
	public Board update(UUID boardId, UUID userId, String title, String description, LinkAccess linkAccess) {
		var board = require(boardId, userId, linkAccess == null ? Role.EDITOR : Role.OWNER);
		boards.update(boardId, title == null ? board.title() : title.strip(),
				description == null ? board.description() : description.strip(),
				linkAccess == null ? board.linkAccess() : linkAccess);
		events.publishEvent(new DetailsChanged(boardId));
		if (linkAccess != null) {
			events.publishEvent(new AccessChanged(boardId));
		}
		return require(boardId, userId, Role.VIEWER);
	}

	public void delete(UUID boardId, UUID userId) {
		require(boardId, userId, Role.OWNER);
		boards.delete(boardId);
		events.publishEvent(new AccessChanged(boardId));
	}

	/** Deletes the boards this person owns, for everyone, and takes them off the rest. */
	@EventListener
	public void onAccountDeleted(AccountDeleted event) {
		boards.deleteOwnedBy(event.userId()).forEach(id -> events.publishEvent(new AccessChanged(id)));
		boards.leaveAll(event.userId());
	}

	/** Saves a shared board to the user's list with the access its link grants. */
	public Board join(UUID boardId, UUID userId) {
		var board = require(boardId, userId, Role.VIEWER);
		if (board.role() != Role.OWNER) {
			boards.join(boardId, userId, board.role());
		}
		return board;
	}

	@Transactional(readOnly = true)
	public List<Member> members(UUID boardId, UUID userId) {
		require(boardId, userId, Role.VIEWER);
		return boards.members(boardId);
	}

	/** Adds someone by the email they signed up with, or changes the role of someone already on the board. */
	public Member invite(UUID boardId, UUID userId, String email, Role role) {
		require(boardId, userId, Role.OWNER);
		if (role == Role.OWNER) {
			throw ApiException.badRequest("A board has exactly one owner");
		}
		var invited = users.findByEmail(AuthService.normalize(email))
			.orElseThrow(() -> ApiException.notFound("Nobody has signed up with that email. Send them the link instead"));
		if (!boards.invite(boardId, invited.id(), role)) {
			throw ApiException.badRequest("You already own this board");
		}
		events.publishEvent(new AccessChanged(boardId));
		return new Member(invited.id(), invited.displayName(), invited.color(), role);
	}

	public void changeRole(UUID boardId, UUID userId, UUID memberId, Role role) {
		require(boardId, userId, Role.OWNER);
		if (role == Role.OWNER) {
			throw ApiException.badRequest("A board has exactly one owner");
		}
		if (!boards.updateMember(boardId, memberId, role)) {
			throw ApiException.notFound("Member not found");
		}
		events.publishEvent(new AccessChanged(boardId));
	}

	/** The owner may remove anyone else, and members may remove themselves. */
	public void removeMember(UUID boardId, UUID userId, UUID memberId) {
		require(boardId, userId, memberId.equals(userId) ? Role.VIEWER : Role.OWNER);
		if (!boards.removeMember(boardId, memberId)) {
			throw ApiException.notFound("Member not found");
		}
		events.publishEvent(new AccessChanged(boardId));
	}
}
