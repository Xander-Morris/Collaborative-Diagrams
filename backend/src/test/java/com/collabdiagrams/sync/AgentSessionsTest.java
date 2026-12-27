package com.collabdiagrams.sync;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.collabdiagrams.IntegrationTest;
import com.collabdiagrams.auth.UserPrincipal;
import com.collabdiagrams.ratelimit.RateLimitingService;
import com.collabdiagrams.web.ApiException;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.socket.CloseStatus;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;

import static com.collabdiagrams.sync.Elements.create;
import static com.collabdiagrams.sync.Elements.node;
import static com.collabdiagrams.sync.Elements.op;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.willAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** An AI among people. What it can do through its tools is in {@code BoardToolsTest}. */
class AgentSessionsTest extends IntegrationTest {

	@Autowired
	private AgentSessions sessions;

	@Autowired
	private RoomManager rooms;

	private static ArrayNode creating(String id) {
		return JsonMapper.shared().valueToTree(op(create(node(id))));
	}

	@Test
	void anAiHearsWhyAnEditClashedAndThenLeavesTheRoom() throws Exception {
		var ada = account("Ada");
		var board = ada.createBoard("Plan");
		var person = new UserPrincipal(UUID.fromString(ada.userId()), 0);
		var watching = SyncClient.join(port, ada, board, null);
		watching.next("welcome");
		watching.submit(op(create(node("taken"))));
		watching.next("committed");

		sessions.edit(person, UUID.fromString(board), 1, 2, creating("free"));
		watching.send(Map.of("type", "presence", "cursor", Map.of("x", 1, "y", 2), "drag", List.of()));
		assertThatThrownBy(() -> sessions.edit(person, UUID.fromString(board), 1, 2, creating("taken")))
			.isInstanceOfSatisfying(ApiException.class,
					ex -> assertThat(ex.getBody().getDetail()).isEqualTo("Element already exists"));

		// Its room closes with the last to leave, which is the AI.
		watching.drop();
		var open = new boolean[] { true };
		for (int i = 0; i < 100 && open[0]; i++) {
			Thread.sleep(100);
			open[0] = false;
			rooms.with(UUID.fromString(board), _ -> open[0] = true);
		}
		assertThat(open[0]).isFalse();
	}

	@Test
	void anAiThatLosesTheBoardDuringAnEditHearsSoAndLeavesOnce() {
		var room = mock(Room.class);
		var rooms = mock(RoomManager.class);
		var board = UUID.randomUUID();
		when(rooms.acquire(board)).thenReturn(room);
		willAnswer(call -> {
			call.<Subscriber>getArgument(0).send("welcome");
			return null;
		}).given(room).join(any(), any());
		willAnswer(call -> {
			call.<Subscriber>getArgument(0).send("someone else's edit");
			call.<Subscriber>getArgument(0).close(CloseStatus.POLICY_VIOLATION);
			return null;
		}).given(room).submit(any(), any(), any());
		var sessions = new AgentSessions(rooms, mock(RateLimitingService.class), JsonMapper.shared(), Duration.ZERO,
				Duration.ofMinutes(1));

		assertThatThrownBy(() -> sessions.edit(new UserPrincipal(UUID.randomUUID(), 0), board, 1, 2, creating("box")))
			.isInstanceOfSatisfying(ApiException.class, ex -> assertThat(ex.getBody().getDetail())
				.isEqualTo("Lost contact with the board. Read it before trying again"));
		sessions.destroy();
		verify(room, times(1)).leave(any());
		verify(rooms, times(1)).release(board);
	}
}
