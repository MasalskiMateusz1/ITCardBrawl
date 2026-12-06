package com.example.itcardbrawl.api;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import com.example.itcardbrawl.game.BoardCharacter;
import com.example.itcardbrawl.game.CardCatalog;
import com.example.itcardbrawl.game.CardInstance;
import com.example.itcardbrawl.game.ChosenDeck;
import com.example.itcardbrawl.game.Language;
import com.example.itcardbrawl.game.Match;
import com.example.itcardbrawl.game.MatchEngine;
import com.example.itcardbrawl.game.MatchOutcome;
import com.example.itcardbrawl.game.MatchRules;
import com.example.itcardbrawl.game.MatchService;
import com.example.itcardbrawl.game.MatchSide;
import com.example.itcardbrawl.game.MatchStore;
import com.example.itcardbrawl.game.Move;
import com.example.itcardbrawl.game.MutableClock;
import com.example.itcardbrawl.game.Participant;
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
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.broker.SimpleBrokerMessageHandler;
import org.springframework.messaging.support.AbstractSubscribableChannel;

import tools.jackson.databind.json.JsonMapper;

/**
 * Two players over STOMP at the channel level (as in {@link MatchMessagingTests}): each move, resign and expired turn
 * reaches both players, each with their own view and in their own language; so do the endings by resign and by
 * abandonment (three timeouts in a row).
 */
@SpringBootTest
class PvpMessagingTests {

	@Autowired
	@Qualifier("clientInboundChannel")
	private AbstractSubscribableChannel inbound;

	@Autowired
	@Qualifier("clientOutboundChannel")
	private AbstractSubscribableChannel outbound;

	@Autowired
	private ApplicationEventPublisher events;

	@Autowired
	private SimpleBrokerMessageHandler broker;

	@Autowired
	private MatchService matchService;

	@Autowired
	private MatchEngine engine;

	@Autowired
	private TurnDeadlineSweeper sweeper;

	@Autowired
	private MatchStore store;

	@Autowired
	private CardCatalog catalog;

	@Autowired
	private MutableClock clock;

	@Autowired
	private MatchViewRenderer renderer;

	@Autowired
	private JsonMapper jsonMapper;

	private final List<ChannelStompClient> clients = new ArrayList<>();

	@TestConfiguration
	static class FixedClockConfig {

		// A fixed clock moved forward by hand; it only ever advances, so the tests sharing the context stay independent.
		@Bean
		@Primary
		MutableClock testClock() {
			return new MutableClock(Instant.parse("2026-01-01T12:00:00Z"));
		}

	}

	@AfterEach
	void stopCapturing() {
		clients.forEach(ChannelStompClient::close);
	}

	/** Two connected players subscribed to their match and error queues, in a new PvP match. */
	private record Table(ChannelStompClient host, ChannelStompClient guest, MatchOutcome started) {

		ChannelStompClient active() {
			return started.match().activeSide() == Match.Side.PLAYER ? host : guest;
		}

		ChannelStompClient waiting() {
			return active() == host ? guest : host;
		}

		Match.Side activeSide() {
			return started.match().activeSide();
		}

	}

	private Table table() throws Exception {
		ChannelStompClient host = connected();
		ChannelStompClient guest = connected();
		MatchOutcome started = matchService.startPvp(new Participant.Human(host.playerKey(), "Ala", null),
				starter("developers"), new Participant.Human(guest.playerKey(), "Bartek", null), starter("testers"));
		return new Table(host, guest, started);
	}

	@Test
	void moveIsPushedToBothPlayersWithoutTheMoversHand() throws Exception {
		Table table = table();
		Match match = table.started().match();
		Optional<Move.PlayCard> play = engine.legalMoves(match, table.activeSide()).stream()
			.filter(Move.PlayCard.class::isInstance).map(Move.PlayCard.class::cast)
			.filter(move -> move.target() == null).findFirst();
		String requestId = UUID.randomUUID().toString();

		if (play.isPresent()) {
			table.active().send("/app/match.play", "{\"matchId\":\"" + match.id() + "\",\"requestId\":\"" + requestId
					+ "\",\"turn\":" + match.turnNumber() + ",\"instanceId\":" + play.get().instanceId() + "}", "pl");
		}
		else {
			table.active().send("/app/match.end-turn", endTurn(match, requestId), "pl");
		}

		DocumentContext mover = table.active().payload("/user/queue/match");
		DocumentContext other = table.waiting().payload("/user/queue/match");
		assertThat((String) mover.read("$.requestId")).as("push wykonujacego ruch niesie requestId")
			.isEqualTo(requestId);
		assertThat((Object) other.read("$.requestId")).as("push drugiego gracza bez requestId").isNull();
		assertThat((String) other.read("$.view.matchId")).isEqualTo(match.id().toString());
		assertThat((String) other.read("$.view.mode")).isEqualTo("PVP");
		List<Integer> moverHand = mover.read("$.view.player.hand[*].instanceId");
		List<Integer> seenByOther = other.read("$.view..instanceId");
		assertThat(moverHand).isNotEmpty();
		assertThat(seenByOther).as("widok drugiego gracza nie zawiera kart z reki wykonujacego ruch")
			.doesNotContainAnyElementsOf(moverHand);
		assertThat((Integer) other.read("$.view.opponent.handCount")).isEqualTo(moverHand.size());
		assertThat((String) other.read("$.view.opponent.profile.displayName"))
			.isEqualTo(table.active() == table.host() ? "Ala" : "Bartek");
	}

	@Test
	void moveOnTheOtherPlayersTurnIsRejectedAndPushesUseEachPlayersLastLanguage() throws Exception {
		Table table = table();
		Match match = table.started().match();

		table.waiting().send("/app/match.end-turn", endTurn(match, "off-turn"), "en");

		DocumentContext error = table.waiting().payload("/user/queue/errors");
		assertThat((String) error.read("$.code")).as("ruch poza swoja tura").isEqualTo(MatchError.REJECTED);
		assertThat((String) error.read("$.requestId")).isEqualTo("off-turn");

		table.active().send("/app/match.end-turn", endTurn(match, "end"), "pl");

		List<String> moverLog = table.active().payload("/user/queue/match").read("$.view.log[*].text");
		List<String> otherLog = table.waiting().payload("/user/queue/match").read("$.view.log[*].text");
		assertThat(moverLog).as("widok wykonujacego ruch w jezyku jego ramki").contains("Kończysz turę");
		assertThat(otherLog).as("widok drugiego gracza w jego ostatnim jezyku (en)")
			.contains("Opponent ends their turn");
	}

	@Test
	void expiredTurnIsEndedByTheSweepAndPushedToBothPlayers() throws Exception {
		Table table = table();
		Match match = table.started().match();

		clock.advance(MatchRules.TURN_LIMIT.plus(MatchRules.TURN_GRACE).plusSeconds(1));
		sweeper.sweep();

		for (ChannelStompClient client : List.of(table.host(), table.guest())) {
			DocumentContext push = client.payload("/user/queue/match");
			assertThat((Object) push.read("$.requestId")).isNull();
			assertThat((String) push.read("$.view.matchId")).isEqualTo(match.id().toString());
			assertThat((Integer) push.read("$.view.turn.number")).isEqualTo(match.turnNumber() + 1);
		}
		sweeper.sweep();
		assertThat(table.host().next(SimpMessageType.MESSAGE, "/user/queue/match", Duration.ofMillis(300)))
			.as("nowa tura jeszcze trwa: brak kolejnych pushy").isNull();
	}

	/** An OVERTIME character (neu-devops) put on the board of the side to move; an id no dealt card has. */
	private static final int OVERTIME_CHARACTER = 9001;

	private Match withOvertimeOnTheActiveBoard(Table table) {
		Match match = table.started().match();
		MatchSide active = match.side(table.activeSide());
		MatchSide seeded = new MatchSide(active.faction(), active.deck(), active.hand(), active.hp(),
				active.budgetCurrent(), active.budgetMax(),
				List.of(new BoardCharacter(
						new CardInstance(OVERTIME_CHARACTER, catalog.card("neu-devops").orElseThrow()), 0, false,
						false)),
				active.graveyard(), active.activeEvents());
		Match next = new Match(match.id(), match.turnNumber(), match.activeSide(),
				table.activeSide() == Match.Side.PLAYER ? seeded : match.player(),
				table.activeSide() == Match.Side.PLAYER ? match.opponent() : seeded, match.status(), match.result(),
				match.log());
		store.update(match.id(), entry -> entry.withMatch(next));
		return next;
	}

	// Both players' pushes carry the end of the turn as actions, each relative to its viewer: the OVERTIME of the side
	// that ended its turn and the next player's draw, whose card only that player sees.
	@SuppressWarnings("unchecked")
	private static void assertEndOfTurnAnimatedForBoth(DocumentContext ender, DocumentContext next) {
		Map<String, Object> enderOvertime = overtime(ender);
		assertThat(enderOvertime).as("OVERTIME u konczacego ture jest jego").containsEntry("side", "PLAYER");
		assertThat((List<Map<String, Object>>) enderOvertime.get("targets")).singleElement()
			.satisfies(hit -> assertThat(hit).containsEntry("instanceId", null)
				.containsEntry("side", "OPPONENT")
				.containsEntry("delta", -1));
		Map<String, Object> nextOvertime = overtime(next);
		assertThat(nextOvertime).as("OVERTIME u drugiego gracza jest przeciwnika").containsEntry("side", "OPPONENT");
		assertThat((List<Map<String, Object>>) nextOvertime.get("targets")).singleElement()
			.satisfies(hit -> assertThat(hit).containsEntry("instanceId", null)
				.containsEntry("side", "PLAYER")
				.containsEntry("delta", -1));
		for (DocumentContext push : List.of(ender, next)) {
			assertThat((Integer) push.read("$.view.fxMs")).as("koniec tury jest animowany").isPositive();
			assertThat((List<?>) push.read("$.view.replay")).isEmpty();
		}

		List<Integer> nextHand = next.read("$.view.player.hand[*].instanceId");
		List<Map<String, Object>> nextDraws = next.read("$.view.actions[?(@.type == 'DRAW')]");
		assertThat(nextDraws).as("dobranie na poczatku tury drugiego gracza").isNotEmpty()
			.allSatisfy(draw -> assertThat(draw).containsEntry("side", "PLAYER"))
			.allSatisfy(draw -> assertThat(nextHand).contains((Integer) draw.get("instanceId")));
		List<Map<String, Object>> enderDraws = ender.read("$.view.actions[?(@.type == 'DRAW')]");
		assertThat(enderDraws).as("konczacy ture widzi dobranie przeciwnika bez karty").hasSameSizeAs(nextDraws)
			.allSatisfy(draw -> assertThat(draw).containsEntry("side", "OPPONENT").containsEntry("instanceId", null));
		List<Integer> seenByEnder = ender.read("$.view..instanceId");
		assertThat(seenByEnder).as("widok konczacego ture nie zawiera kart z reki drugiego gracza")
			.doesNotContainAnyElementsOf(nextHand);
	}

	private static Map<String, Object> overtime(DocumentContext push) {
		List<Map<String, Object>> abilities = push.read("$.view.actions[?(@.type == 'ABILITY')]");
		assertThat(abilities).as("akcja OVERTIME w pushu").singleElement()
			.satisfies(ability -> assertThat(ability).containsEntry("keyword", "OVERTIME")
				.containsEntry("sourceInstanceId", OVERTIME_CHARACTER));
		return abilities.getFirst();
	}

	@Test
	void endOfTurnIsAnimatedForBothPlayers() throws Exception {
		Table table = table();
		Match match = withOvertimeOnTheActiveBoard(table);

		table.active().send("/app/match.end-turn", endTurn(match, "end"), "pl");

		DocumentContext ender = table.active().payload("/user/queue/match");
		DocumentContext next = table.waiting().payload("/user/queue/match");
		assertThat((String) ender.read("$.requestId")).isEqualTo("end");
		assertEndOfTurnAnimatedForBoth(ender, next);
	}

	@Test
	void endOfTurnExpiredBySweepIsAnimatedForBothPlayers() throws Exception {
		Table table = table();
		withOvertimeOnTheActiveBoard(table);

		clock.advance(MatchRules.TURN_LIMIT.plus(MatchRules.TURN_GRACE).plusSeconds(1));
		sweeper.sweep();

		DocumentContext ender = table.active().payload("/user/queue/match");
		DocumentContext next = table.waiting().payload("/user/queue/match");
		assertThat((Object) ender.read("$.requestId")).isNull();
		assertThat((Object) next.read("$.requestId")).isNull();
		assertEndOfTurnAnimatedForBoth(ender, next);
	}

	@Test
	void resignOnTheOtherPlayersTurnEndsTheMatchForBoth() throws Exception {
		Table table = table();
		Match match = table.started().match();

		table.waiting().send("/app/match.resign",
				"{\"matchId\":\"" + match.id() + "\",\"requestId\":\"give-up\"}", "en");

		DocumentContext resigner = table.waiting().payload("/user/queue/match");
		DocumentContext winner = table.active().payload("/user/queue/match");
		assertThat((String) resigner.read("$.requestId")).isEqualTo("give-up");
		assertThat((String) resigner.read("$.view.status")).isEqualTo("FINISHED");
		assertThat((String) resigner.read("$.view.result.reason")).isEqualTo("RESIGNED");
		assertThat((String) resigner.read("$.view.result.winner")).isEqualTo("OPPONENT");
		List<String> resignerLog = resigner.read("$.view.log[*].text");
		assertThat(resignerLog).contains("You lose: you resigned");
		assertThat((Object) winner.read("$.requestId")).isNull();
		assertThat((String) winner.read("$.view.result.reason")).isEqualTo("RESIGNED");
		assertThat((String) winner.read("$.view.result.winner")).isEqualTo("PLAYER");
		// The winner never sent a frame: their push is in the default language, Polish.
		List<String> winnerLog = winner.read("$.view.log[*].text");
		assertThat(winnerLog).as("zwyciezca widzi powod w swoim jezyku").contains("Wygrywasz: przeciwnik się poddał");
	}

	@Test
	void resignOnTheResignersOwnTurnEndsTheMatchForBoth() throws Exception {
		Table table = table();
		Match match = table.started().match();
		table.waiting().send("/app/match.end-turn", endTurn(match, "off-turn"), "en");
		assertThat((String) table.waiting().payload("/user/queue/errors").read("$.code")).as("ruch poza swoja tura")
			.isEqualTo(MatchError.REJECTED);

		table.active().send("/app/match.resign",
				"{\"matchId\":\"" + match.id() + "\",\"requestId\":\"give-up\"}", "pl");

		DocumentContext resigner = table.active().payload("/user/queue/match");
		DocumentContext winner = table.waiting().payload("/user/queue/match");
		assertThat((String) resigner.read("$.requestId")).isEqualTo("give-up");
		assertThat((Object) winner.read("$.requestId")).isNull();
		for (DocumentContext push : List.of(resigner, winner)) {
			assertThat((String) push.read("$.view.status")).isEqualTo("FINISHED");
			assertThat((String) push.read("$.view.result.reason")).isEqualTo("RESIGNED");
		}
		assertThat((String) resigner.read("$.view.result.winner")).as("poddajacy sie przegrywa").isEqualTo("OPPONENT");
		assertThat((String) winner.read("$.view.result.winner")).as("drugi gracz wygrywa").isEqualTo("PLAYER");
		List<String> resignerLog = resigner.read("$.view.log[*].text");
		List<String> winnerLog = winner.read("$.view.log[*].text");
		assertThat(resignerLog).as("powod porazki po polsku").contains("Przegrywasz: poddajesz partię");
		assertThat(winnerLog).as("powod wygranej po angielsku").contains("You win: your opponent resigned");
	}

	@Test
	void abandonmentBySweepReachesBothPlayers() throws Exception {
		Table table = table();
		ChannelStompClient abandoner = table.active();
		ChannelStompClient other = table.waiting();
		UUID matchId = table.started().match().id();
		// Off-turn frames, rejected: they only set each player's language (other en, abandoner pl).
		other.send("/app/match.end-turn", endTurn(stored(matchId), "off-turn"), "en");
		assertThat((String) other.payload("/user/queue/errors").read("$.code")).isEqualTo(MatchError.REJECTED);

		activeTimesOutBySweep(matchId, abandoner, other);
		abandoner.send("/app/match.end-turn", endTurn(stored(matchId), "off-turn"), "pl");
		assertThat((String) abandoner.payload("/user/queue/errors").read("$.code")).isEqualTo(MatchError.REJECTED);
		endsTurn(matchId, other, abandoner, "en");
		activeTimesOutBySweep(matchId, abandoner, other);
		endsTurn(matchId, other, abandoner, "en");
		advancePastTheStoredDeadline(matchId);
		sweeper.sweep();

		DocumentContext loser = abandoner.payload("/user/queue/match");
		DocumentContext winner = other.payload("/user/queue/match");
		for (DocumentContext push : List.of(loser, winner)) {
			assertThat((Object) push.read("$.requestId")).isNull();
			assertThat((String) push.read("$.view.status")).as("trzecie przekroczenie z rzedu konczy partie")
				.isEqualTo("FINISHED");
			assertThat((String) push.read("$.view.result.reason")).isEqualTo("ABANDONED");
		}
		assertThat((String) loser.read("$.view.result.winner")).as("porzucajacy przegrywa").isEqualTo("OPPONENT");
		assertThat((String) winner.read("$.view.result.winner")).as("drugi gracz wygrywa").isEqualTo("PLAYER");
		List<String> loserLog = loser.read("$.view.log[*].text");
		List<String> winnerLog = winner.read("$.view.log[*].text");
		assertThat(loserLog).as("powod porazki po polsku")
			.contains("Przegrywasz: opuszczasz partię — czas tury minął 3 razy z rzędu");
		assertThat(winnerLog).as("powod wygranej po angielsku")
			.contains("You win: your opponent abandoned the match — 3 turns in a row timed out");
	}

	@Test
	void abandonmentNoticedByALateMoveReachesBothPlayers() throws Exception {
		Table table = table();
		ChannelStompClient abandoner = table.active();
		ChannelStompClient other = table.waiting();
		UUID matchId = table.started().match().id();

		activeTimesOutBySweep(matchId, abandoner, other);
		endsTurn(matchId, other, abandoner, "pl");
		activeTimesOutBySweep(matchId, abandoner, other);
		endsTurn(matchId, other, abandoner, "pl");
		Match late = stored(matchId);
		advancePastTheStoredDeadline(matchId);

		abandoner.send("/app/match.end-turn", endTurn(late, "late"), "en");

		DocumentContext error = abandoner.payload("/user/queue/errors");
		assertThat((String) error.read("$.code")).as("spozniony ruch").isEqualTo(MatchError.STALE);
		assertThat((String) error.read("$.requestId")).isEqualTo("late");
		DocumentContext winner = other.payload("/user/queue/match");
		assertThat((Object) winner.read("$.requestId")).isNull();
		assertThat((String) winner.read("$.view.status")).isEqualTo("FINISHED");
		assertThat((String) winner.read("$.view.result.reason")).isEqualTo("ABANDONED");
		assertThat((String) winner.read("$.view.result.winner")).as("drugi gracz wygrywa").isEqualTo("PLAYER");
		List<String> winnerLog = winner.read("$.view.log[*].text");
		assertThat(winnerLog).as("powod wygranej po polsku")
			.contains("Wygrywasz: przeciwnik opuścił partię — czas tury minął 3 razy z rzędu");
		assertThat(abandoner.nothingReceived("/user/queue/match")).as("spozniony gracz nie dostaje pushu partii")
			.isTrue();

		// The abandoner learns the ending on its next read, as a resync after STALE would.
		DocumentContext read = JsonPath.parse(jsonMapper.writeValueAsString(
				renderer.render(matchService.current(abandoner.playerKey()).orElseThrow(), Language.EN)));
		assertThat((String) read.read("$.status")).as("kolejny odczyt porzucajacego").isEqualTo("FINISHED");
		assertThat((String) read.read("$.result.reason")).isEqualTo("ABANDONED");
		assertThat((String) read.read("$.result.winner")).as("porzucajacy przegrywa").isEqualTo("OPPONENT");
		List<String> loserLog = read.read("$.log[*].text");
		assertThat(loserLog).as("powod porazki po angielsku")
			.contains("You lose: you abandoned the match — 3 turns in a row timed out");
	}

	private Match stored(UUID matchId) {
		return store.find(matchId).orElseThrow().match();
	}

	// Just past the stored deadline of the current turn, whatever extended it (playback, card-play bonus).
	private void advancePastTheStoredDeadline(UUID matchId) {
		clock.advance(Duration.between(clock.instant(), store.find(matchId).orElseThrow().turnDeadline())
			.plusMillis(1));
	}

	// The active player lets its turn run out and the sweep ends it: both players get the push, the match goes on.
	private void activeTimesOutBySweep(UUID matchId, ChannelStompClient active, ChannelStompClient waiting)
			throws InterruptedException {
		advancePastTheStoredDeadline(matchId);
		sweeper.sweep();
		for (ChannelStompClient client : List.of(active, waiting)) {
			DocumentContext push = client.payload("/user/queue/match");
			assertThat((String) push.read("$.view.status")).as("przekroczenie czasu przed trzecim nie konczy partii")
				.isEqualTo("IN_PROGRESS");
		}
	}

	// The active player ends its turn over STOMP; both players' pushes are taken off their queues.
	private void endsTurn(UUID matchId, ChannelStompClient active, ChannelStompClient waiting, String language)
			throws InterruptedException {
		active.send("/app/match.end-turn", endTurn(stored(matchId), "end"), language);
		assertThat((String) active.payload("/user/queue/match").read("$.requestId")).isEqualTo("end");
		assertThat((Object) waiting.payload("/user/queue/match").read("$.requestId")).isNull();
	}

	@Test
	void resignAgainstTheComputerEndsTheMatch() throws Exception {
		ChannelStompClient client = connected();
		MatchOutcome started = matchService.start(client.playerKey(), starter("developers"));

		client.send("/app/match.resign", "{\"matchId\":\"" + started.match().id() + "\",\"requestId\":\"r\"}", "pl");

		DocumentContext push = client.payload("/user/queue/match");
		assertThat((String) push.read("$.view.result.reason")).isEqualTo("RESIGNED");
		assertThat((String) push.read("$.view.result.winner")).isEqualTo("OPPONENT");
		List<String> log = push.read("$.view.log[*].text");
		assertThat(log).contains("Przegrywasz: poddajesz partię");
	}

	private static String endTurn(Match match, String requestId) {
		return "{\"matchId\":\"" + match.id() + "\",\"requestId\":\"" + requestId + "\",\"turn\":" + match.turnNumber()
				+ "}";
	}

	/** A fresh player's STOMP session, connected and subscribed to its match and error queues. */
	private ChannelStompClient connected() throws Exception {
		ChannelStompClient client = new ChannelStompClient(inbound, outbound, events);
		clients.add(client);
		client.connect("github", "player-" + UUID.randomUUID(), "Gracz");
		client.subscribe("/user/queue/match");
		client.subscribe("/user/queue/errors");
		// Pushes published on the test thread (the deadline sweep) must find both subscriptions in place.
		client.awaitSubscribed(broker, "/user/queue/match");
		client.awaitSubscribed(broker, "/user/queue/errors");
		return client;
	}

	// The catalog starter deck of the faction.
	private ChosenDeck starter(String factionId) {
		return ChosenDeck.starter(catalog, factionId);
	}

}
