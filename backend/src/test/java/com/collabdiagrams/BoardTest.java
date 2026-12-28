package com.collabdiagrams;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class BoardTest extends IntegrationTest {

	private TestClient owner;

	private TestClient other;

	private String board;

	@BeforeEach
	void createBoard() {
		owner = account("Owner");
		other = account("Other");
		board = "/api/boards/" + owner.createBoard("Checkout service");
	}

	private void share(String access) {
		assertThat(owner.patch(board, Map.of("linkAccess", access)).status()).isEqualTo(200);
	}

	@Test
	void creatorOwnsTheBoard() {
		var body = owner.get(board);
		assertThat(body.text("role")).isEqualTo("owner");
		assertThat(body.text("linkAccess")).isEqualTo("none");
		// Boards last until someone deletes them.
		assertThat(body.body().has("expiresAt")).isFalse();
	}

	@Test
	void privateBoardsLookMissingToOthers() {
		assertThat(other.get(board).status()).isEqualTo(404);
		assertThat(other.patch(board, Map.of("title", "Mine")).status()).isEqualTo(404);
		assertThat(other.delete(board).status()).isEqualTo(404);
		assertThat(other.get(board + "/members").status()).isEqualTo(404);
		assertThat(other.post(board + "/join", null).status()).isEqualTo(404);
	}

	@Test
	void viewerLinkAllowsReadingOnly() {
		share("viewer");
		assertThat(other.get(board).text("role")).isEqualTo("viewer");
		assertThat(other.patch(board, Map.of("title", "Mine")).status()).isEqualTo(403);
	}

	@Test
	void editorsRenameButOnlyOwnersShareOrDelete() {
		share("editor");
		assertThat(other.patch(board, Map.of("title", "  Payments  ")).text("title")).isEqualTo("Payments");
		assertThat(other.patch(board, Map.of("linkAccess", "none")).status()).isEqualTo(403);
		assertThat(other.delete(board).status()).isEqualTo(403);
	}

	@Test
	void joiningKeepsAccessAfterTheLinkIsTurnedOff() {
		share("editor");
		assertThat(other.get("/api/boards").body().get("items").size()).isZero();
		other.post(board + "/join", null);
		share("none");
		assertThat(other.get(board).text("role")).isEqualTo("editor");
		assertThat(other.get("/api/boards").body().get("items").size()).isEqualTo(1);
	}

	@Test
	void joiningThroughAWeakerLinkKeepsTheStrongerRole() {
		share("editor");
		other.post(board + "/join", null);
		share("viewer");
		other.post(board + "/join", null);
		share("none");
		assertThat(other.get(board).text("role")).isEqualTo("editor");
	}

	@Test
	void theOwnerStaysTheOwnerAfterOpeningTheirOwnLink() {
		share("viewer");
		assertThat(owner.post(board + "/join", null).text("role")).isEqualTo("owner");
		assertThat(owner.get(board + "/members").body().size()).isEqualTo(1);
	}

	@Test
	void ownerManagesMembers() {
		share("editor");
		other.post(board + "/join", null);
		share("none");
		var member = board + "/members/" + other.userId();
		assertThat(owner.get(board + "/members").body().size()).isEqualTo(2);

		assertThat(other.put(member, Map.of("role", "editor")).status()).isEqualTo(403);
		assertThat(owner.put(member, Map.of("role", "owner")).status()).isEqualTo(400);
		assertThat(owner.put(board + "/members/" + UUID.randomUUID(), Map.of("role", "viewer")).status()).isEqualTo(404);
		assertThat(owner.put(member, Map.of("role", "viewer")).status()).isEqualTo(204);
		assertThat(other.get(board).text("role")).isEqualTo("viewer");

		assertThat(owner.delete(member).status()).isEqualTo(204);
		assertThat(other.get(board).status()).isEqualTo(404);
	}

	@Test
	void membersCanLeaveButTheOwnerCannot() {
		share("viewer");
		other.post(board + "/join", null);
		assertThat(other.delete(board + "/members/" + other.userId()).status()).isEqualTo(204);
		assertThat(owner.delete(board + "/members/" + owner.userId()).status()).isEqualTo(404);
		assertThat(owner.get(board).text("role")).isEqualTo("owner");
	}

	@Test
	void ownersInviteByEmail() {
		var ada = account("Ada");
		var invited = owner.post(board + "/members", Map.of("email", ada.email().toUpperCase(), "role", "viewer"));
		assertThat(invited.status()).isEqualTo(201);
		assertThat(invited.text("displayName")).isEqualTo("Ada");
		assertThat(ada.get(board).text("role")).isEqualTo("viewer");
		assertThat(ada.get("/api/boards").body().get("items").size()).isEqualTo(1);

		// Inviting again changes the role.
		owner.post(board + "/members", Map.of("email", ada.email(), "role", "editor"));
		assertThat(ada.get(board).text("role")).isEqualTo("editor");
	}

	@Test
	void invitesAreForOwnersAndExistingAccounts() {
		var ada = account("Ada");
		var lin = account("Lin");
		var board = "/api/boards/" + ada.createBoard("Plan");
		assertThat(ada.post(board + "/members", Map.of("email", "nobody@example.com", "role", "editor")).status())
			.isEqualTo(404);
		assertThat(ada.post(board + "/members", Map.of("email", lin.email(), "role", "owner")).status()).isEqualTo(400);
		assertThat(ada.post(board + "/members", Map.of("email", ada.email(), "role", "viewer")).status()).isEqualTo(400);
		assertThat(ada.get(board).text("role")).isEqualTo("owner");

		ada.post(board + "/members", Map.of("email", lin.email(), "role", "editor"));
		assertThat(lin.post(board + "/members", Map.of("email", other.email(), "role", "editor")).status())
			.isEqualTo(403);
	}

	@Test
	void deletedBoardsAreGone() {
		assertThat(owner.delete(board).status()).isEqualTo(204);
		assertThat(owner.get(board).status()).isEqualTo(404);
	}

	@Test
	void listPagesThroughEveryBoardOnceNewestFirst() {
		for (var title : List.of("B", "C", "D", "E")) {
			owner.createBoard(title);
		}
		var titles = new ArrayList<String>();
		String cursor = null;
		do {
			var page = owner.get("/api/boards?limit=2" + (cursor == null ? "" : "&cursor=" + cursor)).body();
			page.get("items").forEach(item -> titles.add(item.get("title").asString()));
			cursor = page.get("nextCursor").isNull() ? null : page.get("nextCursor").asString();
		}
		while (cursor != null);
		assertThat(titles).containsExactly("E", "D", "C", "B", "Checkout service");
	}

	@Test
	void titlesNeedSomethingToShow() {
		// Wide, unbreakable, and control characters, and one that Postgres can't store.
		for (var title : List.of("", "\u3000", "\u00a0", "\u001f", "a\u0000b")) {
			assertThat(owner.post("/api/boards", Map.of("title", title)).status()).isEqualTo(400);
			assertThat(owner.patch(board, Map.of("title", title)).status()).isEqualTo(400);
		}
		assertThat(owner.post("/api/boards", Map.of()).status()).isEqualTo(400);
		assertThat(owner.patch(board, Map.of("title", "\u3000 Café 🦊\t計画 ")).text("title")).isEqualTo("Café 🦊\t計画");
	}

	@Test
	void descriptionsAreOptional() {
		assertThat(owner.get(board).text("description")).isEmpty();
		assertThat(owner.patch(board, Map.of("description", " How we pay\nand get paid 🦊 ")).text("description"))
			.isEqualTo("How we pay\nand get paid 🦊");
		assertThat(owner.patch(board, Map.of("title", "Payments")).text("description")).startsWith("How we pay");
		var cleared = owner.patch(board, Map.of("description", ""));
		assertThat(cleared.text("description")).isEmpty();
		assertThat(cleared.text("title")).isEqualTo("Payments");
	}

	@Test
	void invalidInputIsRejected() {
		assertThat(owner.patch(board, Map.of("description", "x".repeat(1001))).status()).isEqualTo(400);
		assertThat(owner.patch(board, Map.of("description", "a\u0000b")).status()).isEqualTo(400);
		assertThat(owner.post("/api/boards", Map.of("title", " ")).status()).isEqualTo(400);
		assertThat(owner.post("/api/boards", Map.of("title", "x".repeat(121))).status()).isEqualTo(400);
		assertThat(owner.patch(board, Map.of("title", " ")).status()).isEqualTo(400);
		assertThat(owner.patch(board, Map.of("linkAccess", "admin")).status()).isEqualTo(400);
		assertThat(owner.get("/api/boards?cursor=nope").status()).isEqualTo(400);
		assertThat(owner.get("/api/boards?limit=0").status()).isEqualTo(400);
		assertThat(owner.get("/api/boards/not-a-uuid").status()).isEqualTo(400);
	}
}
