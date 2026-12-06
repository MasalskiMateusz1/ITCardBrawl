package com.example.itcardbrawl.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import com.example.itcardbrawl.game.CardCatalog;
import com.example.itcardbrawl.game.ChosenDeck;
import com.example.itcardbrawl.game.Match;
import com.example.itcardbrawl.game.Match.Side;
import com.example.itcardbrawl.game.MatchEngine;
import com.example.itcardbrawl.game.MatchOutcome;
import com.example.itcardbrawl.game.MatchService;
import com.example.itcardbrawl.game.MatchStore;
import com.example.itcardbrawl.game.MatchStore.Entry;
import com.example.itcardbrawl.game.Move;
import com.example.itcardbrawl.game.MutableClock;
import com.example.itcardbrawl.game.Participant;
import com.example.itcardbrawl.game.SeededRandom;
import com.example.itcardbrawl.game.Target;
import com.example.itcardbrawl.game.TurnDeadlineSweeper;

import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.support.AbstractSubscribableChannel;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;

/**
 * Pushes follow commit order per match. A deterministic interleaving of a move and the deadline sweep: the move
 * commits and its thread is held between the commit and its publish ({@link MatchUpdates#moved} gated by a latch on a
 * spy); meanwhile the clock passes the new deadline and the sweep commits and publishes the timeout; then the move's
 * publish runs. Each member's last push must still show the stored state (the turn after the timeout), and the mover
 * must still get an answer carrying its {@code requestId}. Its own context because of the spy.
 */
@SpringBootTest
class PvpPublishOrderTests {

	private static final String MATCH = "/user/queue/match";

	private static final String ERRORS = "/user/queue/errors";

	private static final long SEED = 20261204L;

	/** How long the test waits on a latch, so a regression fails instead of hanging the build. */
	private static final Duration GATE_TIMEOUT = Duration.ofSeconds(10);

	@Autowired
	@Qualifier("clientInboundChannel")
	private AbstractSubscribableChannel inbound;

	@Autowired
	@Qualifier("clientOutboundChannel")
	private AbstractSubscribableChannel outbound;

	@Autowired
	private ApplicationEventPublisher events;

	@Autowired
	private MatchService matchService;

	@Autowired
	private MatchEngine engine;

	@Autowired
	private TurnDeadlineSweeper sweeper;

	@Autowired
	private MatchStore store;

	@Autowired
	private MutableClock clock;

	@Autowired
	private SeededRandom random;

	@Autowired
	private CardCatalog catalog;

	@MockitoSpyBean
	private MatchUpdates updates;

	private final List<ChannelStompClient> clients = new ArrayList<>();

	@TestConfiguration
	static class PublishOrderConfig {

		// A fixed clock moved forward by hand.
		@Bean
		@Primary
		MutableClock testClock() {
			return new MutableClock(Instant.parse("2026-01-01T12:00:00Z"));
		}

		// Reseeded right before the match is dealt.
		@Bean
		@Primary
		SeededRandom seededGameRandom() {
			return new SeededRandom(0);
		}

	}

	@AfterEach
	void stopCapturing() {
		clients.forEach(ChannelStompClient::close);
	}

	@Test
	void moveHeldBeforeItsPublishWhileTheSweepEndsTheTurnLeavesEveryoneOnTheStoredState() throws Exception {
		CountDownLatch entered = new CountDownLatch(1);
		CountDownLatch release = new CountDownLatch(1);
		CountDownLatch published = new CountDownLatch(1);
		doAnswer(invocation -> {
			entered.countDown();
			try {
				if (!release.await(GATE_TIMEOUT.toMillis(), TimeUnit.MILLISECONDS)) {
					throw new IllegalStateException("Bramka ruchu nie została zwolniona");
				}
				return invocation.callRealMethod();
			}
			finally {
				published.countDown();
			}
		}).when(updates).moved(any(), any(), any(), any());

		ChannelStompClient host = connected("player-" + UUID.randomUUID());
		ChannelStompClient guest = connected("player-" + UUID.randomUUID());
		random.reseed(SEED);
		MatchOutcome started = matchService.startPvp(new Participant.Human(host.playerKey(), "Ala", null),
				starter("developers"), new Participant.Human(guest.playerKey(), "Bartek", null), starter("testers"));
		UUID matchId = started.match().id();
		Map<Side, ChannelStompClient> members = Map.of(Side.PLAYER, host, Side.OPPONENT, guest);

		Match before = stored(matchId).match();
		Side mover = before.activeSide();
		Side waiting = mover.opponent();
		int turn = before.turnNumber();
		Move.PlayCard play = engine.legalMoves(before, mover).stream().filter(Move.PlayCard.class::isInstance)
			.map(Move.PlayCard.class::cast).findFirst()
			.orElseThrow(() -> new AssertionError("brak karty do zagrania w pierwszej turze (seed " + SEED + ")"));

		// The clock stays inside the deadline while the move is sent: a move into an expired turn would store the
		// automatic end of the turn itself instead of the play.
		String requestId = "race-play";
		members.get(mover).send("/app/match.play", "{\"matchId\":\"" + matchId + "\",\"requestId\":\"" + requestId
				+ "\",\"turn\":" + turn + ",\"instanceId\":" + play.instanceId() + target(play.target(), mover) + "}",
				"pl");

		assertThat(entered.await(GATE_TIMEOUT.toMillis(), TimeUnit.MILLISECONDS))
			.as("ruch dociera do publikacji (seed %d)", SEED).isTrue();
		Entry afterPlay = stored(matchId);
		assertThat(afterPlay.match().turnNumber()).as("zagranie zapisane w tej samej turze (seed %d)", SEED)
			.isEqualTo(turn);
		assertThat(afterPlay.match().side(mover).hand()).as("zagrana karta zniknęła z ręki (seed %d)", SEED)
			.noneMatch(card -> card.instanceId() == play.instanceId());

		clock.advance(Duration.between(clock.instant(), afterPlay.turnDeadline()).plusSeconds(1));
		sweeper.sweep();

		Entry afterTimeout = stored(matchId);
		assertThat(afterTimeout.match().turnNumber()).as("sweep kończy turę (seed %d)", SEED).isEqualTo(turn + 1);
		assertThat(afterTimeout.match().activeSide()).as("po sweepie ruch ma strona czekająca (seed %d)", SEED)
			.isEqualTo(waiting);

		// The sweep's pushes are taken before the gate opens, so the order each member sees does not depend on the
		// outbound thread pool racing the two publishes.
		Map<Side, List<DocumentContext>> pushes = Map.of(Side.PLAYER, new ArrayList<>(), Side.OPPONENT,
				new ArrayList<>());
		for (Side side : Side.values()) {
			Message<?> timeout = members.get(side).next(SimpMessageType.MESSAGE, MATCH);
			assertThat(timeout).as("push sweepa dla strony %s (seed %d)", side, SEED).isNotNull();
			pushes.get(side).add(json(timeout));
		}

		release.countDown();
		assertThat(published.await(GATE_TIMEOUT.toMillis(), TimeUnit.MILLISECONDS))
			.as("publikacja ruchu kończy się (seed %d)", SEED).isTrue();
		// The mover's answer is awaited with the full receive timeout (a slow runner may need longer than the silence
		// window); whatever follows it is drained as for the waiting player.
		DocumentContext answer;
		do {
			Message<?> next = members.get(mover).next(SimpMessageType.MESSAGE, MATCH);
			assertThat(next).as("ruszający dostaje odpowiedź z requestId %s (seed %d)", requestId, SEED).isNotNull();
			answer = json(next);
			pushes.get(mover).add(answer);
		}
		while (!requestId.equals(answer.read("$.requestId")));
		for (Side side : Side.values()) {
			pushes.get(side).addAll(rest(members.get(side)));
		}

		Entry entry = stored(matchId);
		for (Side side : List.of(waiting, mover)) {
			List<DocumentContext> received = pushes.get(side);
			DocumentContext last = received.getLast();
			String described = String.format("ostatni push strony %s (%s) z %d: turn.number=%s, turn.active=%s; "
					+ "magazyn: tura %d, aktywna %s (seed %d)", side, side == mover ? "ruszający" : "czekający",
					received.size(), last.read("$.view.turn.number"), last.read("$.view.turn.active"),
					entry.match().turnNumber(), entry.match().activeSide(), SEED);
			assertThat((Integer) last.read("$.view.turn.number")).as(described)
				.isEqualTo(entry.match().turnNumber());
			assertThat(absolute(last.read("$.view.turn.active"), side)).as(described)
				.isEqualTo(entry.match().activeSide());
		}
		assertThat(pushes.get(mover)).as("ruszający dostaje push ze swoim requestId (seed %d)", SEED)
			.anyMatch(push -> requestId.equals(push.read("$.requestId")));
	}

	/** A player's STOMP session, subscribed to match and errors. */
	private ChannelStompClient connected(String principalName) throws Exception {
		ChannelStompClient client = new ChannelStompClient(inbound, outbound, events);
		clients.add(client);
		client.connect("github", principalName, "Gracz");
		client.subscribe(MATCH);
		client.subscribe(ERRORS);
		return client;
	}

	private Entry stored(UUID matchId) {
		return store.find(matchId).orElseThrow();
	}

	/** Every further match push until none arrives within {@link ChannelStompClient#SILENCE}. */
	private static List<DocumentContext> rest(ChannelStompClient client) throws InterruptedException {
		List<DocumentContext> rest = new ArrayList<>();
		Message<?> message;
		while ((message = client.next(SimpMessageType.MESSAGE, MATCH, ChannelStompClient.SILENCE)) != null) {
			rest.add(json(message));
		}
		return rest;
	}

	// turn.active is relative to the viewer.
	private static Side absolute(String active, Side viewer) {
		Side relative = Side.valueOf(active);
		return viewer == Side.PLAYER ? relative : relative.opponent();
	}

	private static DocumentContext json(Message<?> message) {
		return JsonPath.parse(new String((byte[]) message.getPayload(), StandardCharsets.UTF_8));
	}

	// The target as the mover's SPA sends it: a player side relative to the mover.
	private static String target(Target target, Side mover) {
		return switch (target) {
			case null -> "";
			case Target.Character character -> ",\"target\":{\"kind\":\"CHARACTER\",\"instanceId\":"
					+ character.instanceId() + "}";
			case Target.Player player -> ",\"target\":{\"kind\":\"PLAYER\",\"side\":\""
					+ player.side().relativeTo(mover) + "\"}";
		};
	}

	// The catalog starter deck of the faction.
	private ChosenDeck starter(String factionId) {
		return ChosenDeck.starter(catalog, factionId);
	}

}
