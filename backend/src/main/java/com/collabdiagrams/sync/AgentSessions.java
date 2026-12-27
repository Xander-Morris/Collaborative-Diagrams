package com.collabdiagrams.sync;

import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.TimeUnit;

import com.collabdiagrams.auth.UserPrincipal;
import com.collabdiagrams.board.Role;
import com.collabdiagrams.ratelimit.RateLimitingService;
import com.collabdiagrams.web.ApiException;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.github.benmanes.caffeine.cache.LoadingCache;
import com.github.benmanes.caffeine.cache.RemovalCause;
import com.github.benmanes.caffeine.cache.Scheduler;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.JsonNodeFactory;

/**
 * Lets people's AIs take part in boards. An AI joins the room like a browser does, so its edits are checked, ordered, and
 * shown in the same way. It has no connection of its own, so it counts as present until a while after its last edit.
 */
@Component
public class AgentSessions implements DisposableBean {

	private static final int ANSWER_WITHIN_SECONDS = 10;

	private record Seat(UserPrincipal person, UUID board) {
	}

	private final RoomManager rooms;

	private final RateLimitingService limits;

	private final JsonMapper json;

	/** Between showing where an edit will be and making it, so that people can follow along. */
	private final Duration pace;

	private final LoadingCache<Seat, Agent> agents;

	AgentSessions(RoomManager rooms, RateLimitingService limits, JsonMapper json,
			@Value("${app.agent.pace}") Duration pace, @Value("${app.agent.stay}") Duration stay) {
		this.rooms = rooms;
		this.limits = limits;
		this.json = json;
		this.pace = pace;
		this.agents = Caffeine.newBuilder()
			.expireAfterAccess(stay)
			// Otherwise it would only leave once something else happens here.
			.scheduler(Scheduler.systemScheduler())
			.executor(Runnable::run)
			.removalListener((Seat _, Agent agent, RemovalCause _) -> agent.leave())
			.build(Agent::new);
	}

	/**
	 * Points somewhere on the board, makes an edit there, and waits until it is saved.
	 *
	 * @param changes in the form that browsers send
	 * @throws ApiException when it was refused, with a reason that can be shown
	 */
	public void edit(UserPrincipal person, UUID board, double x, double y, ArrayNode changes) {
		limits.awaitEdit(person.id());
		agents.get(new Seat(person, board)).edit(x, y, changes);
	}

	@Override
	public void destroy() {
		agents.invalidateAll();
	}

	private record Question(String opId, CompletableFuture<Object> answer) {
	}

	private final class Agent implements Subscriber {

		private final Seat seat;

		private final Room room;

		private final CompletableFuture<Object> ended = new CompletableFuture<>();

		private volatile Question question;

		private volatile Role role;

		Agent(Seat seat) {
			this.seat = seat;
			this.room = rooms.acquire(seat.board());
			room.join(this, null);
		}

		/** One at a time, in case an AI does several things at once. */
		synchronized void edit(double x, double y, ArrayNode changes) {
			var opId = UUID.randomUUID();
			question = new Question(opId.toString(), new CompletableFuture<>());
			room.presence(this, new Presence(JsonNodeFactory.instance.objectNode().put("x", x).put("y", y),
					JsonNodeFactory.instance.arrayNode()));
			try {
				Thread.sleep(pace);
				room.submit(this, opId, Change.parse(changes));
				var answer = json.readTree((String) CompletableFuture.anyOf(question.answer(), ended)
					.orTimeout(ANSWER_WITHIN_SECONDS, TimeUnit.SECONDS)
					.join());
				if (answer.get("type").stringValue().equals("rejected")) {
					throw ApiException.conflict(answer.get("message").stringValue());
				}
			}
			catch (CompletionException | InterruptedException ex) {
				throw ApiException.conflict("Lost contact with the board. Read it before trying again");
			}
		}

		/** Runs exactly once, when this is dropped from {@link #agents}. */
		void leave() {
			room.leave(this);
			rooms.release(seat.board());
		}

		@Override
		public UUID userId() {
			return seat.person().id();
		}

		@Override
		public int loginVersion() {
			return seat.person().loginVersion();
		}

		@Override
		public boolean ai() {
			return true;
		}

		@Override
		public Role role() {
			return role;
		}

		@Override
		public void role(Role role) {
			this.role = role;
		}

		/** Only the answer to its own edit matters here. AIs read the board when they need to. */
		@Override
		public void send(String message) {
			var asked = question;
			if (asked != null && message.contains(asked.opId())) {
				asked.answer().complete(message);
			}
		}

		@Override
		public void sendIfKeepingUp(String message) {
			// Where others are pointing.
		}

		@Override
		public void close(CloseStatus status) {
			ended.completeExceptionally(new IllegalStateException(status.getReason()));
			agents.asMap().remove(seat, this);
		}
	}
}
