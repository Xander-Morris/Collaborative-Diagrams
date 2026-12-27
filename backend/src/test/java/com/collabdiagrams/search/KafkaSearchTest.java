package com.collabdiagrams.search;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.stream.IntStream;

import com.collabdiagrams.Application;
import com.collabdiagrams.TestClient;
import com.collabdiagrams.sync.SavedEdits;
import com.collabdiagrams.sync.SyncClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.core.env.Environment;
import org.springframework.dao.TransientDataAccessResourceException;
import org.springframework.kafka.config.KafkaListenerEndpointRegistry;
import org.springframework.kafka.core.KafkaAdmin;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.test.context.EmbeddedKafka;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.util.AopTestUtils;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

import static com.collabdiagrams.sync.Elements.create;
import static com.collabdiagrams.sync.Elements.node;
import static com.collabdiagrams.sync.Elements.update;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** The whole way from an edit to finding it, through a real Kafka that runs inside the test. */
@EmbeddedKafka(partitions = 1, bootstrapServersProperty = "KAFKA_SERVERS",
		brokerProperties = "auto.create.topics.enable=false")
@ActiveProfiles("kafka")
class KafkaSearchTest extends SearchIntegrationTest {

	@Autowired
	private KafkaListenerEndpointRegistry consumers;

	@Autowired
	private KafkaTemplate<String, String> kafka;

	@Autowired
	private KafkaDelivery delivery;

	@Autowired
	private SearchFeed feed;

	@Autowired
	private TransactionTemplate transaction;

	@Autowired
	private SavedEdits saved;

	@Autowired
	private JsonMapper json;

	@Autowired
	private Environment environment;

	@MockitoSpyBean
	private SearchIndex index;

	private TestClient ada;

	private String board;

	private UUID boardId;

	@BeforeEach
	void createBoard() {
		ada = account("Ada");
		board = ada.createBoard("Checkout");
		boardId = UUID.fromString(board);
	}

	@Test
	void editsArriveThroughKafka() {
		edit(ada, board, create(node("a")), update("a", "label", "payment retries"));
		until(() -> labels(ada, "retries").equals(List.of("payment retries")));
		until(() -> position("published_seq", board) == 2);
	}

	@Test
	void editingGoesOnWhileTheConsumerIsStoppedAndItCatchesUpAfterwards() {
		consumers.stop();
		try {
			edit(ada, board, create(node("a")), update("a", "label", "first"), update("a", "label", "second"));
			until(() -> position("published_seq", board) == 3);
			assertThat(labels(ada, "second")).isEmpty();
			// A server that stops before saving how far it got sends the same edits again.
			jdbc.sql("UPDATE board_search SET published_seq = 0 WHERE board_id = :board").param("board", boardId).update();
			feed.checkAll();
			until(() -> position("published_seq", board) == 3);
		}
		finally {
			consumers.start();
		}
		until(() -> labels(ada, "second").equals(List.of("second")));
		assertThat(labels(ada, "first")).isEmpty();
	}

	@Test
	void unreadableAndLostMessagesAreMadeUpForByTheNextEdit() {
		kafka.send(KafkaConfig.TOPIC, board, "{nope").join();
		kafka.send(KafkaConfig.TOPIC, "not a board", "{\"seq\":1,\"changes\":[]}").join();
		edit(ada, board, create(node("a")));
		awaitIndexed(board);

		// As if the message was sent but Kafka lost it.
		jdbc.sql("UPDATE board_search SET published_seq = 2 WHERE board_id = :board").param("board", boardId).update();
		edit(ada, board, create(node("bravo")));
		assertThat(labels(ada, "bravo")).isEmpty();
		edit(ada, board, create(node("charlie")));
		awaitIndexed(board);
		assertThat(labels(ada, "bravo")).containsExactly("bravo");
		assertThat(labels(ada, "charlie")).containsExactly("charlie");
	}

	@Test
	void theConsumerTriesAgainWhenTheDatabaseFails() {
		doThrow(new TransientDataAccessResourceException("The database is down")).doCallRealMethod()
			.when(AopTestUtils.<SearchIndex>getUltimateTargetObject(index))
			.add(eq(boardId), any());
		edit(ada, board, create(node("alpha")));
		until(() -> labels(ada, "alpha").equals(List.of("alpha")));
	}

	@Test
	void nothingCountsAsSentUntilKafkaHasIt() {
		consumers.stop();
		try {
			edit(ada, board, create(node("a")));
			until(() -> position("published_seq", board) == 1);
			jdbc.sql("UPDATE board_search SET published_seq = 0 WHERE board_id = :board").param("board", boardId).update();
			@SuppressWarnings("unchecked")
			KafkaTemplate<String, String> broken = mock(KafkaTemplate.class);
			when(broken.send(anyString(), anyString(), anyString()))
				.thenReturn(CompletableFuture.failedFuture(new IllegalStateException("Kafka is down")));
			var admin = mock(KafkaAdmin.class);
			var failing = new KafkaDelivery(jdbc, transaction, saved, index, broken, admin, json);
			assertThatThrownBy(() -> failing.deliver(boardId)).hasRootCauseMessage("Kafka is down");
			assertThat(position("published_seq", board)).isZero();
			// The topic may be what is missing.
			verify(admin).initialize();
			assertThat(delivery.behind()).contains(boardId);
		}
		finally {
			consumers.start();
		}
	}

	@Test
	void aDeletedBoardHasNothingToSend() {
		ada.delete("/api/boards/" + board);
		delivery.deliver(boardId);
		assertThat(position("published_seq", board)).isZero();
	}

	@Test
	void twoServersShareTheWork() {
		var args = new ArrayList<>(List
			.of("spring.datasource.url", "spring.datasource.username", "spring.datasource.password", "FAKE_LOGIN_URL",
					"KAFKA_SERVERS")
			.stream()
			.map(name -> "--" + name + "=" + environment.getProperty(name))
			.toList());
		args.add("--server.port=0");
		try (var second = new SpringApplicationBuilder(Application.class).profiles("fake-login", "kafka")
			.run(args.toArray(String[]::new))) {
			int secondPort = second.getEnvironment().getRequiredProperty("local.server.port", Integer.class);
			var adaThere = elsewhere(ada, secondPort);
			for (int i = 0; i < 12; i++) {
				var next = ada.createBoard("Board " + i);
				edit(ada, next, create(node("here")));
				edit(secondPort, adaThere, next, create(node("there")), update("here", "label", "both " + i));
			}
			until(() -> titles(ada, "both").size() == 12 && titles(ada, "there").size() == 12);
			assertThat(titles(ada, "here")).isEmpty();
		}
	}

	@Test
	void theLargestEditFits() {
		var label = "\u6d41".repeat(500);
		var changes = IntStream.range(0, 300).mapToObj(i -> {
			var element = new HashMap<>(node("n" + i));
			element.put("label", label);
			return create(element);
		}).toList();
		var client = SyncClient.join(port, ada, board, null);
		client.next("welcome");
		client.submit(changes);
		client.next("committed");
		client.drop();
		awaitIndexed(board);
		assertThat(labels(ada, "\u6d41")).hasSize(3);
	}
}
