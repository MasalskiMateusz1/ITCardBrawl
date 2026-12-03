package com.example.itcardbrawl.api;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import com.example.itcardbrawl.config.PlayerAuthenticationToken;
import com.example.itcardbrawl.game.BoardCharacter;
import com.example.itcardbrawl.game.CardCatalog;
import com.example.itcardbrawl.game.CardInstance;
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
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpHeaders;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageHandler;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.AbstractSubscribableChannel;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.DefaultCsrfToken;
import org.springframework.util.MimeTypeUtils;
import org.springframework.web.socket.messaging.SessionConnectedEvent;

/**
 * Two players over STOMP at the channel level (as in {@link MatchMessagingTests}): each move, resign and expired turn
 * reaches both players, each with their own view and in their own language.
 */
@SpringBootTest
class PvpMessagingTests {

	private static final Duration RECEIVE_TIMEOUT = Duration.ofSeconds(5);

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
	private CardCatalog catalog;

	@Autowired
	private MutableClock clock;

	private final BlockingQueue<Message<?>> sent = new LinkedBlockingQueue<>();

	private final MessageHandler capture = sent::add;

	@TestConfiguration
	static class FixedClockConfig {

		// A fixed clock moved forward by hand; it only ever advances, so the tests sharing the context stay independent.
		@Bean
		@Primary
		MutableClock testClock() {
			return new MutableClock(Instant.parse("2026-01-01T12:00:00Z"));
		}

	}

	@BeforeEach
	void captureOutbound() {
		outbound.subscribe(capture);
	}

	@AfterEach
	void stopCapturing() {
		outbound.unsubscribe(capture);
	}

	/** Two connected players subscribed to their match and error queues, in a new PvP match. */
	private record Table(Client host, Client guest, MatchOutcome started) {

		Client active() {
			return started.match().activeSide() == Match.Side.PLAYER ? host : guest;
		}

		Client waiting() {
			return active() == host ? guest : host;
		}

		Match.Side activeSide() {
			return started.match().activeSide();
		}

	}

	private Table table() throws Exception {
		Client host = connected();
		Client guest = connected();
		MatchOutcome started = matchService.startPvp(new Participant.Human(host.playerKey, "Ala", null), "developers",
				new Participant.Human(guest.playerKey, "Bartek", null), "testers");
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

		for (Client client : List.of(table.host(), table.guest())) {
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
	}

	@Test
	void resignAgainstTheComputerEndsTheMatch() throws Exception {
		Client client = connected();
		MatchOutcome started = matchService.start(client.playerKey, "developers");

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

	private Client connected() throws Exception {
		Client client = new Client();
		client.connect();
		assertThat(client.next(SimpMessageType.CONNECT_ACK, null, RECEIVE_TIMEOUT)).isNotNull();
		client.subscribe("/user/queue/match");
		client.subscribe("/user/queue/errors");
		return client;
	}

	/** One STOMP session of a fresh player, as the handshake would have set it up (see MatchMessagingTests). */
	private final class Client {

		final String sessionId = UUID.randomUUID().toString();

		final String csrfToken = UUID.randomUUID().toString();

		final PlayerAuthenticationToken user;

		final String playerKey;

		final Map<String, Object> sessionAttributes = new ConcurrentHashMap<>();

		private int subscriptions;

		Client() {
			String name = "player-" + UUID.randomUUID();
			DefaultOAuth2User principal = new DefaultOAuth2User(AuthorityUtils.createAuthorityList("OAUTH2_USER"),
					Map.of("sub", name), "sub");
			user = new PlayerAuthenticationToken(
					new OAuth2AuthenticationToken(principal, principal.getAuthorities(), "github"));
			playerKey = "github:" + name;
			sessionAttributes.put(CsrfToken.class.getName(), new DefaultCsrfToken("X-XSRF-TOKEN", "_csrf", csrfToken));
		}

		void connect() {
			StompHeaderAccessor accessor = accessor(StompCommand.CONNECT);
			accessor.setNativeHeader("X-XSRF-TOKEN", csrfToken);
			Message<byte[]> message = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
			inbound.send(message);
			events.publishEvent(new SessionConnectedEvent(this, message, user));
		}

		void subscribe(String destination) {
			StompHeaderAccessor accessor = accessor(StompCommand.SUBSCRIBE);
			accessor.setDestination(destination);
			accessor.setSubscriptionId("sub-" + subscriptions++);
			inbound.send(MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders()));
		}

		void send(String destination, String json, String acceptLanguage) {
			StompHeaderAccessor accessor = accessor(StompCommand.SEND);
			accessor.setDestination(destination);
			accessor.setContentType(MimeTypeUtils.APPLICATION_JSON);
			if (acceptLanguage != null) {
				accessor.setNativeHeader(HttpHeaders.ACCEPT_LANGUAGE, acceptLanguage);
			}
			inbound.send(MessageBuilder.createMessage(json.getBytes(StandardCharsets.UTF_8),
					accessor.getMessageHeaders()));
		}

		DocumentContext payload(String destination) throws InterruptedException {
			Message<?> message = next(SimpMessageType.MESSAGE, destination, RECEIVE_TIMEOUT);
			assertThat(message).as("wiadomosc na " + destination).isNotNull();
			return JsonPath.parse(new String((byte[]) message.getPayload(), StandardCharsets.UTF_8));
		}

		Message<?> next(SimpMessageType type, String destination, Duration timeout) throws InterruptedException {
			long deadline = System.nanoTime() + timeout.toNanos();
			while (true) {
				for (Message<?> message : sent) {
					if (matches(message, type, destination) && sent.remove(message)) {
						return message;
					}
				}
				long left = deadline - System.nanoTime();
				if (left <= 0) {
					return null;
				}
				TimeUnit.MILLISECONDS.sleep(Math.min(20, TimeUnit.NANOSECONDS.toMillis(left) + 1));
			}
		}

		private boolean matches(Message<?> message, SimpMessageType type, String destination) {
			SimpMessageHeaderAccessor headers = SimpMessageHeaderAccessor.wrap(message);
			return sessionId.equals(headers.getSessionId()) && type == headers.getMessageType()
					&& (destination == null || destination.equals(
							headers.getFirstNativeHeader(SimpMessageHeaderAccessor.ORIGINAL_DESTINATION)));
		}

		private StompHeaderAccessor accessor(StompCommand command) {
			StompHeaderAccessor accessor = StompHeaderAccessor.create(command);
			accessor.setSessionId(sessionId);
			accessor.setUser(user);
			accessor.setSessionAttributes(sessionAttributes);
			accessor.setLeaveMutable(true);
			return accessor;
		}

	}

}
