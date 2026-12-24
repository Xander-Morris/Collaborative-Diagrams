package com.collabdiagrams.sync;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.collabdiagrams.IntegrationTest;
import com.collabdiagrams.TestClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;

import static com.collabdiagrams.sync.Elements.create;
import static com.collabdiagrams.sync.Elements.node;
import static com.collabdiagrams.sync.Elements.op;
import static org.assertj.core.api.Assertions.assertThat;

class AccountDeletionTest extends IntegrationTest {

	@Autowired
	private JdbcClient jdbc;

	private TestClient ada;

	private TestClient lin;

	private String adasBoard;

	private String linsBoard;

	@BeforeEach
	void shareABoardEach() {
		ada = account("Ada");
		lin = account("Lin");
		adasBoard = ada.createBoard("Ada's");
		linsBoard = lin.createBoard("Lin's");
		ada.post("/api/boards/" + adasBoard + "/members", Map.of("email", lin.email(), "role", "editor"));
		lin.post("/api/boards/" + linsBoard + "/members", Map.of("email", ada.email(), "role", "editor"));
	}

	private static int deleteAccount(TestClient person, String password) {
		return person.post("/api/me/delete", Map.of("password", password)).status();
	}

	private SyncClient open(TestClient person, String board) {
		var client = SyncClient.join(port, person, board, null);
		client.next("welcome");
		return client;
	}

	@Test
	void theirBoardsGoAndTheirEditsToOthersStayWithoutTheirName() {
		var drawing = open(ada, linsBoard);
		drawing.submit(op(create(node("a"))));
		drawing.next("committed");
		var watching = open(lin, adasBoard);
		// Even a link that lets anyone edit doesn't keep a deleted account connected.
		lin.patch("/api/boards/" + linsBoard, Map.of("linkAccess", "editor"));

		assertThat(deleteAccount(ada, "correct horse")).isEqualTo(204);

		assertThat(watching.closeCode()).isEqualTo(Subscriber.NOT_FOUND.getCode());
		assertThat(drawing.closeCode()).isEqualTo(Subscriber.ACCESS_CHANGED.getCode());
		assertThat(lin.get("/api/boards/" + adasBoard).status()).isEqualTo(404);
		assertThat(lin.get("/api/boards/" + linsBoard + "/members").body().valueStream()
			.map(member -> member.get("displayName").stringValue())).containsExactly("Lin");
		var versions = lin.get("/api/boards/" + linsBoard + "/versions").body();
		assertThat(versions.at("/items/0/people/0/displayName").stringValue()).isEqualTo("Deleted user");
		assertThat(lin.get("/api/boards/" + linsBoard + "/versions/1").body().get("elements").size()).isEqualTo(1);
	}

	@Test
	void everyLoginEndsAndTheEmailIsForgotten() {
		var elsewhere = elsewhere(ada, port);
		ada.startReset(ada.email());
		assertThat(deleteAccount(ada, "correct horse")).isEqualTo(204);

		assertThat(ada.get("/api/me").status()).isEqualTo(401);
		assertThat(elsewhere.get("/api/me").status()).isEqualTo(401);
		assertThat(elsewhere(ada, port).get("/api/me").status()).isEqualTo(401);
		assertThat(jdbc.sql("""
				SELECT (SELECT count(*) FROM app_user WHERE email = :email)
				     + (SELECT count(*) FROM password_reset WHERE email = :email)
				""").param("email", ada.email()).query(Long.class).single()).isZero();

		ada.signUp("Ada again");
		assertThat(ada.get("/api/boards").body().get("items").size()).isZero();
	}

	@Test
	void itTakesThePasswordWhichCannotBeGuessedWithoutLimit() {
		for (int guess = 0; guess < 10; guess++) {
			assertThat(deleteAccount(ada, "wrong password")).isEqualTo(403);
		}
		assertThat(deleteAccount(ada, "correct horse")).isEqualTo(429);
		assertThat(ada.get("/api/boards/" + adasBoard).status()).isEqualTo(200);
		assertThat(deleteAccount(anonymous(), "correct horse")).isEqualTo(403); // No CSRF token.
	}

	@Test
	void anAccountCannotBeDeletedTwice() {
		jdbc.sql("UPDATE app_user SET email = NULL, password_hash = NULL WHERE id = :id")
			.param("id", UUID.fromString(ada.userId()))
			.update();
		assertThat(deleteAccount(ada, "correct horse")).isEqualTo(401);
		assertThat(List.of(ada.get("/api/me").status(), lin.get("/api/me").status())).containsExactly(401, 200);
	}
}
