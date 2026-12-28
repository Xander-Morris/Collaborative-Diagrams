package com.collabdiagrams.sync;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.LongStream;

import com.collabdiagrams.auth.User;
import com.collabdiagrams.auth.UserRepository;
import com.collabdiagrams.board.Board;
import com.collabdiagrams.board.BoardRepository;
import com.collabdiagrams.board.LinkAccess;
import com.collabdiagrams.board.Role;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.CloseStatus;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.JsonNodeFactory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Rare timing and failures, arranged by standing in for the database. */
class RoomTest {

	private final UUID boardId = UUID.randomUUID();

	private final UUID ada = UUID.randomUUID();

	private final BoardRepository boards = mock(BoardRepository.class);

	private final UserRepository users = mock(UserRepository.class);

	private final OperationLog log = mock(OperationLog.class);

	private final Snapshots snapshots = mock(Snapshots.class);

	private final Room room = new Room(boardId, boards, users, log, snapshots, null,
			new Messages(JsonMapper.shared()), mock(Peers.class));

	@BeforeEach
	void adaCanEdit() {
		var now = OffsetDateTime.now();
		when(boards.find(boardId, ada))
			.thenReturn(Optional.of(new Board(boardId, "Plan", "", LinkAccess.NONE, Role.EDITOR, now, now)));
		when(users.find(ada)).thenReturn(Optional.of(new User(ada, "Ada", "#3e63dd", "ada@example.com")));
	}

	@AfterEach
	void shutdown() {
		room.shutdown();
	}

	private static Operation operation(long seq) {
		return new Operation(seq, UUID.randomUUID(), UUID.randomUUID(), List.of(new Change.Delete("a")));
	}

	@Test
	void accessLostBetweenTheTicketAndJoiningCounts() {
		when(boards.find(boardId, ada)).thenReturn(Optional.empty());
		var subscriber = new RecordingSubscriber(ada);
		room.join(subscriber, null);
		assertThat(subscriber.closeStatus()).isEqualTo(Subscriber.NOT_FOUND);
	}

	@Test
	void aDeletedAccountCannotJoin() {
		when(users.find(ada)).thenReturn(Optional.empty());
		var subscriber = new RecordingSubscriber(ada);
		room.join(subscriber, null);
		assertThat(subscriber.closeStatus()).isEqualTo(Subscriber.NOT_FOUND);
	}

	@Test
	void catchingUpStopsWhereTheRoomIs() throws Exception {
		when(log.after(boardId, 0)).thenReturn(List.of(operation(1), operation(2)));
		// Another server commits the third just after the room caught up.
		when(log.after(boardId, 1)).thenReturn(List.of(operation(2), operation(3)));
		var subscriber = new RecordingSubscriber(ada);
		room.join(subscriber, 1L);
		var ops = subscriber.next("welcome").get("ops");
		assertThat(ops.valueStream().map(op -> op.get("seq").longValue())).containsExactly(2L);
	}

	@Test
	void someoneAwayTooLongGetsTheWholeBoard() throws Exception {
		when(log.after(boardId, 0))
			.thenReturn(LongStream.rangeClosed(1, 502).mapToObj(RoomTest::operation).toList());
		var subscriber = new RecordingSubscriber(ada);
		room.join(subscriber, 1L);
		assertThat(subscriber.next("welcome").at("/snapshot/seq").longValue()).isEqualTo(502);
	}

	@Test
	void aGapInTheLogDisconnectsInsteadOfShowingAWrongBoard() {
		when(log.after(boardId, 0)).thenReturn(List.of(operation(2)));
		var subscriber = new RecordingSubscriber(ada);
		room.join(subscriber, null);
		assertThat(subscriber.closeStatus()).isEqualTo(CloseStatus.SERVER_ERROR);
	}

	@Test
	void failingToCatchUpWithOtherServersIsTriedAgain() throws Exception {
		var subscriber = new RecordingSubscriber(ada);
		room.join(subscriber, null);
		subscriber.next("welcome");
		when(log.after(boardId, 0)).thenThrow(new IllegalStateException("database down"))
			.thenReturn(List.of(operation(1)));
		room.hear(new PeerMessage.Committed(boardId, 1));
		room.hear(new PeerMessage.Committed(boardId, 1));
		assertThat(subscriber.next("committed").get("seq").longValue()).isEqualTo(1);
	}

	@Test
	void failingToSaveASnapshotDisturbsNobody() throws Exception {
		when(log.after(boardId, 0)).thenReturn(List.of(operation(1)));
		when(snapshots.interval()).thenReturn(1L);
		doThrow(new IllegalStateException("database down")).when(snapshots).save(boardId, 1, List.of());
		var subscriber = new RecordingSubscriber(ada);
		room.join(subscriber, null);
		verify(snapshots, timeout(10_000)).save(boardId, 1, List.of());
		assertThat(subscriber.next("welcome").at("/snapshot/seq").longValue()).isEqualTo(1);
	}

	@Test
	void pointersFromSomeoneNotInTheRoomAreIgnored() throws Exception {
		var watching = new RecordingSubscriber(ada);
		var joined = new RecordingSubscriber(ada);
		room.join(watching, null);
		room.join(joined, null);
		watching.next("people");
		var joinedAs = watching.next("people").at("/people/0/connectionId");
		var nowhere = new Presence(null, JsonNodeFactory.instance.arrayNode());
		room.presence(new RecordingSubscriber(UUID.randomUUID()), nowhere);
		room.presence(joined, nowhere);
		// The first to arrive is from the person who joined.
		assertThat(watching.next("presence").get("from")).isEqualTo(joinedAs);
	}
}
