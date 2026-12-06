package com.example.itcardbrawl.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oauth2Login;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.stream.IntStream;

import jakarta.servlet.http.Cookie;

import com.example.itcardbrawl.game.BoardCharacter;
import com.example.itcardbrawl.game.CardCatalog;
import com.example.itcardbrawl.game.CardInstance;
import com.example.itcardbrawl.game.ChosenDeck;
import com.example.itcardbrawl.game.DeckService;
import com.example.itcardbrawl.game.Language;
import com.example.itcardbrawl.game.Match;
import com.example.itcardbrawl.game.MatchOutcome;
import com.example.itcardbrawl.game.MatchRules;
import com.example.itcardbrawl.game.MatchService;
import com.example.itcardbrawl.game.MatchSide;
import com.example.itcardbrawl.game.MatchStore;
import com.example.itcardbrawl.game.Move;
import com.example.itcardbrawl.game.MutableClock;
import com.example.itcardbrawl.game.Target;

import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessagingException;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.support.AbstractSubscribableChannel;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.web.csrf.InvalidCsrfTokenException;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import tools.jackson.databind.json.JsonMapper;

/**
 * STOMP at the channel level: frames go into {@code clientInboundChannel} (through the real security, CSRF and
 * {@code @MessageMapping} path) and whatever the server sends back is captured from {@code clientOutboundChannel}.
 * No server port: a "session" is a session id, a user and the attributes the handshake would have stored.
 */
@SpringBootTest
@AutoConfigureMockMvc
class MatchMessagingTests {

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
	private MockMvc mockMvc;

	@Autowired
	private ClientRegistrationRepository clientRegistrations;

	private final List<ChannelStompClient> clients = new ArrayList<>();

	@AfterEach
	void stopCapturing() {
		clients.forEach(ChannelStompClient::close);
	}

	// --- Handshake over HTTP ---

	@Test
	void unauthenticatedHandshakeReturns401() throws Exception {
		mockMvc.perform(get("/api/ws")).andExpect(status().isUnauthorized());
	}

	@Test
	void authenticatedHandshakeReachesTheWebSocketHandlerNotTheSpaFallback() throws Exception {
		// Without the Upgrade header the WebSocket handler answers 400; the SPA fallback would answer 404.
		mockMvc.perform(get("/api/ws").with(oauth2Login().clientRegistration(
				clientRegistrations.findByRegistrationId("github"))))
			.andExpect(status().isBadRequest());
	}

	// --- CONNECT and CSRF ---

	@Test
	void connectWithoutCsrfHeaderIsRejected() {
		ChannelStompClient client = stomp();

		assertThatThrownBy(() -> client.connect("github", freshName(), "Gracz", null))
			.as("CONNECT bez naglowka X-XSRF-TOKEN jest odrzucany")
			.isInstanceOf(MessagingException.class)
			.hasRootCauseInstanceOf(InvalidCsrfTokenException.class);
	}

	@Test
	void connectWithWrongCsrfTokenIsRejected() {
		ChannelStompClient client = stomp();

		assertThatThrownBy(() -> client.connect("github", freshName(), "Gracz", "not-the-token"))
			.isInstanceOf(MessagingException.class)
			.hasRootCauseInstanceOf(InvalidCsrfTokenException.class);
	}

	@Test
	void connectWithRawCsrfTokenIsAccepted() throws Exception {
		ChannelStompClient client = stomp();

		assertThatCode(() -> client.connect("github", freshName(), "Gracz", client.csrfToken()))
			.doesNotThrowAnyException();
		Message<?> ack = client.next(SimpMessageType.CONNECT_ACK, null);
		assertThat(ack).as("serwer potwierdza CONNECT").isNotNull();
	}

	// --- Heartbeats ---

	@Test
	void connectAskingForHeartbeatsIsAnsweredWithHeartbeatsBothWays() throws Exception {
		Message<?> ack = stomp().connectWithHeartbeat("github", freshName(), "Gracz", new long[] {10_000, 10_000});

		assertThat(ack).as("serwer potwierdza CONNECT").isNotNull();
		assertThat(SimpMessageHeaderAccessor.getHeartbeat(ack.getHeaders()))
			.as("broker uzgadnia heartbeaty co 10 s w obie strony")
			.containsExactly(10_000L, 10_000L);
	}

	// Client heartbeats have no destination: they pass the secured inbound channel only through its null-destination
	// rule. Denied, the broker would never see them and would close every session after its read timeout.
	@Test
	void clientHeartbeatPassesTheSecuredInboundChannelAndTheSessionStaysOpen() throws Exception {
		ChannelStompClient client = stomp();
		assertThat(client.connectWithHeartbeat("github", freshName(), "Gracz", new long[] {10_000, 10_000}))
			.as("serwer potwierdza CONNECT")
			.isNotNull();

		assertThatCode(client::heartbeat).as("heartbeat klienta przechodzi przez zabezpieczony kanał")
			.doesNotThrowAnyException();

		assertThatCode(() -> client.subscribe("/user/queue/match"))
			.as("sesja po heartbeacie dalej przyjmuje ramki")
			.doesNotThrowAnyException();
		assertThat(client.next(SimpMessageType.DISCONNECT_ACK, null, ChannelStompClient.SILENCE))
			.as("serwer nie zamyka sesji")
			.isNull();
	}

	// --- Subscriptions ---

	@Test
	void subscribingToNonUserDestinationIsDenied() throws Exception {
		ChannelStompClient client = connected();

		assertThatThrownBy(() -> client.subscribe("/queue/anything"))
			.isInstanceOf(MessagingException.class)
			.hasRootCauseInstanceOf(AccessDeniedException.class);
	}

	@Test
	void subscribingToAnotherPlayersUserDestinationIsDenied() throws Exception {
		ChannelStompClient client = connected();

		assertThatThrownBy(() -> client.subscribe("/user/github:someone-else/queue/match"))
			.isInstanceOf(MessagingException.class)
			.hasRootCauseInstanceOf(AccessDeniedException.class);
	}

	@Test
	void sendingStraightToTheBrokerIsDenied() throws Exception {
		ChannelStompClient client = connected();

		assertThatThrownBy(() -> client.send("/queue/match", "{}", null))
			.isInstanceOf(MessagingException.class)
			.hasRootCauseInstanceOf(AccessDeniedException.class);
	}

	// --- Moves ---

	@Test
	void endTurnIsPushedToTheMoverWithTheirRequestId() throws Exception {
		ChannelStompClient client = connected();
		client.subscribe("/user/queue/match");
		MatchOutcome started = matchService.start(client.playerKey(), starter("developers"));
		String requestId = UUID.randomUUID().toString();

		client.send("/app/match.end-turn", endTurn(started, started.match().turnNumber(), requestId), "en");

		DocumentContext push = client.payload("/user/queue/match");
		assertThat((String) push.read("$.requestId")).as("push niesie requestId ruchu").isEqualTo(requestId);
		assertThat((String) push.read("$.view.matchId")).isEqualTo(started.match().id().toString());
		assertThat((Integer) push.read("$.view.turn.number")).isGreaterThan(started.match().turnNumber());
		List<String> log = push.read("$.view.log[*].text");
		assertThat(log).as("widok w jezyku z naglowka Accept-Language ramki SEND").contains("You end your turn");
	}

	@Test
	void staleTurnIsReportedToTheSenderOnly() throws Exception {
		ChannelStompClient mover = connected();
		mover.subscribe("/user/queue/match");
		mover.subscribe("/user/queue/errors");
		ChannelStompClient other = connected();
		other.subscribe("/user/queue/match");
		other.subscribe("/user/queue/errors");
		MatchOutcome started = matchService.start(mover.playerKey(), starter("developers"));
		String requestId = UUID.randomUUID().toString();

		mover.send("/app/match.end-turn", endTurn(started, started.match().turnNumber() + 1, requestId), null);

		DocumentContext error = mover.payload("/user/queue/errors");
		assertThat((String) error.read("$.requestId")).isEqualTo(requestId);
		assertThat((String) error.read("$.code")).as("nieaktualna tura daje STALE").isEqualTo(MatchError.STALE);
		assertThat(mover.next(SimpMessageType.MESSAGE, "/user/queue/match", ChannelStompClient.SILENCE))
			.as("odrzucony ruch nie wysyla widoku").isNull();
		assertThat(other.next(SimpMessageType.MESSAGE, null, ChannelStompClient.SILENCE))
			.as("blad trafia tylko do nadawcy").isNull();
	}

	@Test
	void illegalMoveIsRejected() throws Exception {
		ChannelStompClient client = connected();
		client.subscribe("/user/queue/errors");
		MatchOutcome started = matchService.start(client.playerKey(), starter("developers"));

		client.send("/app/match.attack", "{\"matchId\":\"" + started.match().id() + "\",\"requestId\":\"r1\","
				+ "\"turn\":" + started.match().turnNumber() + ",\"attackerId\":999999}", null);

		DocumentContext error = client.payload("/user/queue/errors");
		assertThat((String) error.read("$.code")).isEqualTo(MatchError.REJECTED);
		assertThat((String) error.read("$.requestId")).isEqualTo("r1");
	}

	@Test
	void moveWithoutMatchIsNotFound() throws Exception {
		ChannelStompClient client = connected();
		client.subscribe("/user/queue/errors");

		client.send("/app/match.end-turn", "{\"matchId\":\"" + UUID.randomUUID() + "\",\"requestId\":\"r2\",\"turn\":1}",
				null);

		DocumentContext error = client.payload("/user/queue/errors");
		assertThat((String) error.read("$.code")).isEqualTo(MatchError.NOT_FOUND);
	}

	@Test
	void unreadableBodyIsRejectedWithItsRequestIdWhenReadable() throws Exception {
		ChannelStompClient client = connected();
		client.subscribe("/user/queue/errors");
		MatchOutcome started = matchService.start(client.playerKey(), starter("developers"));

		client.send("/app/match.end-turn", "{\"matchId\":\"" + started.match().id()
				+ "\",\"requestId\":\"r-bad\",\"turn\":\"not-a-number\"}", null);

		DocumentContext error = client.payload("/user/queue/errors");
		assertThat((String) error.read("$.code")).as("pole zlego typu daje REJECTED").isEqualTo(MatchError.REJECTED);
		assertThat((String) error.read("$.requestId")).as("requestId odczytany z tresci").isEqualTo("r-bad");
		assertThat((String) error.read("$.message")).isNotEmpty();
		assertThat(matchService.current(client.playerKey()).map(outcome -> outcome.match().turnNumber()))
			.as("stan partii bez zmian").contains(started.match().turnNumber());
	}

	@Test
	void bodyThatIsNotJsonIsRejectedWithoutRequestId() throws Exception {
		ChannelStompClient client = connected();
		client.subscribe("/user/queue/errors");

		client.send("/app/match.resign", "not json {", null);

		DocumentContext error = client.payload("/user/queue/errors");
		assertThat((String) error.read("$.code")).isEqualTo(MatchError.REJECTED);
		assertThat((Object) error.read("$.requestId")).as("brak requestId do odzyskania").isNull();
	}

	@Test
	void acceptLanguageHeaderPicksTheViewLanguage() {
		assertThat(MatchMessageController.language("en-US,en;q=0.9")).isEqualTo(Language.EN);
		assertThat(MatchMessageController.language("pl")).isEqualTo(Language.PL);
		assertThat(MatchMessageController.language("de")).isEqualTo(Language.PL);
		assertThat(MatchMessageController.language(null)).isEqualTo(Language.PL);
		assertThat(MatchMessageController.language(";;;")).isEqualTo(Language.PL);
	}

	private static String endTurn(MatchOutcome started, int turn, String requestId) {
		return "{\"matchId\":\"" + started.match().id() + "\",\"requestId\":\"" + requestId + "\",\"turn\":" + turn
				+ "}";
	}

	private ChannelStompClient stomp() {
		ChannelStompClient client = new ChannelStompClient(inbound, outbound, events);
		clients.add(client);
		return client;
	}

	/** A fresh player's STOMP session, connected. */
	private ChannelStompClient connected() throws Exception {
		return stomp().connect("github", freshName(), "Gracz");
	}

	private static String freshName() {
		return "player-" + UUID.randomUUID();
	}

	// --- Moves and their views (moved here from the former REST move endpoints of MatchControllerTests) ---

	@Autowired
	private MatchStore store;

	@Autowired
	private CardCatalog catalog;

	@Autowired
	private DeckService decks;

	@Autowired
	private MutableClock clock;

	// A fixed clock moved forward by hand; it only ever advances, so the tests sharing the context stay independent.
	@TestConfiguration
	static class FixedClockConfig {

		@Bean
		@Primary
		MutableClock testClock() {
			return new MutableClock(Instant.parse("2026-01-01T12:00:00Z"));
		}

	}

	/**
	 * A fresh player with a STOMP session subscribed to its match and error queues, and the same identity over HTTP
	 * (starting a match and reading the current one stay on REST).
	 */
	private final class Player {

		final ChannelStompClient stomp;

		final RequestPostProcessor http;

		Player() throws Exception {
			stomp = connected();
			stomp.subscribe("/user/queue/match");
			stomp.subscribe("/user/queue/errors");
			// oauth2Login() takes the principal name from the "sub" attribute.
			String name = stomp.playerKey().substring("github:".length());
			http = oauth2Login().clientRegistration(clientRegistrations.findByRegistrationId("github"))
				.attributes(a -> a.put("sub", name));
		}

		String key() {
			return stomp.playerKey();
		}

	}

	// CSRF token as in the SPA (XSRF-TOKEN cookie -> X-XSRF-TOKEN header).
	private DocumentContext start(Player player, String factionId) throws Exception {
		Cookie xsrf = mockMvc.perform(get("/api/factions").with(player.http))
			.andExpect(status().isOk())
			.andReturn()
			.getResponse()
			.getCookie("XSRF-TOKEN");
		assertThat(xsrf).isNotNull();
		String json = mockMvc.perform(post("/api/matches").with(player.http).cookie(xsrf)
				.header("X-XSRF-TOKEN", xsrf.getValue())
				.contentType(MediaType.APPLICATION_JSON)
				.content("{\"deckId\":\"" + starterDeck(player, factionId) + "\"}"))
			.andExpect(status().isCreated())
			.andReturn().getResponse().getContentAsString();
		return JsonPath.parse(json);
	}

	// The player's seeded starter deck of the faction (the first list seeds it).
	private UUID starterDeck(Player player, String factionId) {
		return decks.list(player.key(), Language.PL).stream()
			.filter(deck -> deck.factionId().equals(factionId))
			.findFirst().orElseThrow().id();
	}

	private DocumentContext current(Player player, String language) throws Exception {
		String json = mockMvc.perform(get("/api/matches/current").with(player.http)
				.header(HttpHeaders.ACCEPT_LANGUAGE, language))
			.andExpect(status().isOk())
			.andReturn().getResponse().getContentAsString();
		return JsonPath.parse(json);
	}

	// A move against the given view; `fields` follow the turn (",\"instanceId\":7"). No Accept-Language: Polish.
	private static String moveBody(DocumentContext match, String requestId, String fields) {
		return "{\"matchId\":\"" + match.read("$.matchId") + "\",\"requestId\":\"" + requestId + "\",\"turn\":"
				+ match.read("$.turn.number") + fields + "}";
	}

	// Sends the move and returns the view pushed back to the mover with the move's requestId.
	private DocumentContext move(Player player, String kind, DocumentContext match, String fields) throws Exception {
		String requestId = UUID.randomUUID().toString();
		player.stomp.send("/app/match." + kind, moveBody(match, requestId, fields), null);
		DocumentContext push = player.stomp.payload("/user/queue/match");
		assertThat((String) push.read("$.requestId")).as("widok odpowiada na ten ruch").isEqualTo(requestId);
		return JsonPath.parse((Object) push.read("$.view"));
	}

	// Sends the move and returns the error reported back to the mover with the move's requestId.
	private DocumentContext rejected(Player player, String kind, DocumentContext match, String fields)
			throws Exception {
		String requestId = UUID.randomUUID().toString();
		player.stomp.send("/app/match." + kind, moveBody(match, requestId, fields), null);
		DocumentContext error = player.stomp.payload("/user/queue/errors");
		assertThat((String) error.read("$.requestId")).isEqualTo(requestId);
		assertThat((String) error.read("$.message")).isNotEmpty();
		return error;
	}

	private DocumentContext endTurnMove(Player player, DocumentContext match) throws Exception {
		return move(player, "end-turn", match, "");
	}

	private DocumentContext play(Player player, DocumentContext match, int instanceId, String target)
			throws Exception {
		return move(player, "play", match, playFields(instanceId, target));
	}

	private static String playFields(int instanceId, String target) {
		return ",\"instanceId\":" + instanceId + (target == null ? "" : ",\"target\":" + target);
	}

	// The first card in hand that is (or is not) affordable with the player's current budget; null if there is none.
	private static Map<String, Object> handCard(DocumentContext match, boolean affordable) {
		int budget = match.read("$.player.budget.current");
		List<Map<String, Object>> hand = match.read("$.player.hand");
		return hand.stream()
			.filter(card -> ((Integer) card.get("cost") <= budget) == affordable)
			.findFirst()
			.orElse(null);
	}

	private static Map<String, Object> affordableCharacter(DocumentContext match) {
		int budget = match.read("$.player.budget.current");
		List<Map<String, Object>> hand = match.read("$.player.hand");
		return hand.stream()
			.filter(card -> "CHARACTER".equals(card.get("type")) && (Integer) card.get("cost") <= budget)
			.findFirst()
			.orElse(null);
	}

	private static final int TARGETED_EVENT = 900; // dev-force-push: DAMAGE TARGET 3

	private static final int UNTARGETED_EVENT = 901; // dev-stackoverflow: DRAW SELF 2

	private static final int OWN_CHARACTER = 902;

	private static final int ENEMY_CHARACTER = 903;

	// Starts a match, then replaces the hand, budget and boards with known cards (so as not to depend on randomness).
	private DocumentContext seededTable(Player player) throws Exception {
		DocumentContext started = start(player, "developers");
		store.updateByPlayer(player.key(), entry -> entry.withMatch(seeded(entry.match())));
		return started;
	}

	private Match seeded(Match m) {
		MatchSide p = m.player();
		MatchSide o = m.opponent();
		MatchSide player = new MatchSide(p.faction(), p.deck(),
				List.of(instance(TARGETED_EVENT, "dev-force-push"), instance(UNTARGETED_EVENT, "dev-stackoverflow")),
				30, MatchRules.BUDGET_CAP, MatchRules.BUDGET_CAP,
				List.of(new BoardCharacter(instance(OWN_CHARACTER, "dev-tech-lead"), 0, false, false)), p.graveyard(),
				List.of());
		MatchSide opponent = new MatchSide(o.faction(), o.deck(), o.hand(), 30, o.budgetCurrent(), o.budgetMax(),
				List.of(new BoardCharacter(instance(ENEMY_CHARACTER, "tst-manual"), 0, false, false)), o.graveyard(),
				List.of());
		return new Match(m.id(), m.turnNumber(), m.activeSide(), player, opponent, m.status(), m.result(), m.log());
	}

	private CardInstance instance(int instanceId, String cardId) {
		return new CardInstance(instanceId, catalog.card(cardId).orElseThrow());
	}

	@Test
	void playAffordableCardMovesItFromHandToTable() throws Exception {
		Player player = new Player();
		DocumentContext match = start(player, "developers");
		while (affordableCharacter(match) == null) {
			assertThat((String) match.read("$.status")).isEqualTo("IN_PROGRESS");
			match = endTurnMove(player, match);
		}
		Map<String, Object> card = affordableCharacter(match);
		int instanceId = (Integer) card.get("instanceId");

		DocumentContext after = play(player, match, instanceId, null);

		List<Integer> hand = after.read("$.player.hand[*].instanceId");
		assertThat(hand).doesNotContain(instanceId);
		List<String> names = after.read("$.player.board[?(@.instanceId == " + instanceId + ")].name");
		assertThat(names).containsExactly((String) card.get("name"));
		List<String> log = after.read("$.log[*].text");
		assertThat(log).contains("Zagrywasz: " + card.get("name"));
	}

	@Test
	void playMessageMapsCharacterAndPlayerTargetsToEngineMoves() {
		MatchService service = mock(MatchService.class);
		when(service.sideIn(any(UUID.class), anyString())).thenReturn(Optional.of(Match.Side.PLAYER));
		when(service.move(anyString(), any(UUID.class), anyInt(), any(Move.class))).thenReturn(Optional.empty());
		MatchMessageController controller = new MatchMessageController(service, mock(MatchUpdates.class),
				mock(MatchPublisher.class), mock(PlayerLanguages.class), JsonMapper.builder().build());
		ChannelStompClient client = stomp().identify("github", freshName(), "Gracz");
		UUID matchId = UUID.randomUUID();

		controller.play(new MatchMessageController.PlayMessage(matchId, "r1", 2, 12,
				new MatchController.TargetRequest("CHARACTER", 7, null)), client.user(), SimpMessageHeaderAccessor.create());
		ArgumentCaptor<Move> move = ArgumentCaptor.forClass(Move.class);
		verify(service).move(eq(client.playerKey()), eq(matchId), eq(2), move.capture());
		assertThat(move.getValue()).isEqualTo(new Move.PlayCard(12, new Target.Character(7)));

		reset(service);
		when(service.sideIn(any(UUID.class), anyString())).thenReturn(Optional.of(Match.Side.PLAYER));
		when(service.move(anyString(), any(UUID.class), anyInt(), any(Move.class))).thenReturn(Optional.empty());
		controller.play(new MatchMessageController.PlayMessage(matchId, "r2", 2, 13,
				new MatchController.TargetRequest("PLAYER", null, Match.Side.OPPONENT)), client.user(),
				SimpMessageHeaderAccessor.create());
		verify(service).move(eq(client.playerKey()), eq(matchId), eq(2), move.capture());
		assertThat(move.getValue()).isEqualTo(new Move.PlayCard(13, new Target.Player(Match.Side.OPPONENT)));
	}

	@Test
	void invalidTargetShapesOrMissingMatchIdAreRejected() throws Exception {
		Player player = new Player();
		DocumentContext match = seededTable(player);

		for (String target : List.of("{\"kind\":\"PLAYER\",\"instanceId\":7}", "{\"kind\":\"CHARACTER\"}",
				"{\"kind\":\"CHARACTER\",\"side\":\"PLAYER\"}")) {
			DocumentContext error = rejected(player, "play", match, playFields(TARGETED_EVENT, target));
			assertThat((String) error.read("$.code")).as("cel " + target).isEqualTo(MatchError.REJECTED);
		}
		player.stomp.send("/app/match.play", "{\"requestId\":\"no-match\",\"turn\":1,\"instanceId\":1}", null);
		DocumentContext error = player.stomp.payload("/user/queue/errors");
		assertThat((String) error.read("$.code")).as("ruch bez partii").isEqualTo(MatchError.REJECTED);
		assertThat((String) error.read("$.requestId")).isEqualTo("no-match");

		List<Integer> hand = current(player, "pl").read("$.player.hand[*].instanceId");
		assertThat(hand).contains(TARGETED_EVENT, UNTARGETED_EVENT);
	}

	@Test
	void playWithPlayerTargetAppliesEffect() throws Exception {
		Player player = new Player();
		DocumentContext match = seededTable(player);

		DocumentContext after = play(player, match, TARGETED_EVENT, "{\"kind\":\"PLAYER\",\"side\":\"OPPONENT\"}");

		assertThat((Integer) after.read("$.opponent.hp")).isEqualTo(27);
		List<Integer> hand = after.read("$.player.hand[*].instanceId");
		assertThat(hand).doesNotContain(TARGETED_EVENT);
	}

	@Test
	void playWithCharacterTargetAppliesEffect() throws Exception {
		Player player = new Player();
		DocumentContext match = seededTable(player);

		DocumentContext after = play(player, match, TARGETED_EVENT,
				"{\"kind\":\"CHARACTER\",\"instanceId\":" + ENEMY_CHARACTER + "}");

		// The Manual Tester has 5 HP - three damage hits it without defeating it.
		List<Integer> damage = after.read("$.opponent.board[?(@.instanceId == " + ENEMY_CHARACTER + ")].damage");
		assertThat(damage).containsExactly(3);
		assertThat((Integer) after.read("$.opponent.hp")).isEqualTo(30);
	}

	@Test
	void missingRequiredTargetOrUnnecessaryTargetIsRejected() throws Exception {
		Player player = new Player();
		DocumentContext match = seededTable(player);

		assertThat((String) rejected(player, "play", match, playFields(TARGETED_EVENT, null)).read("$.code"))
			.isEqualTo(MatchError.REJECTED);
		assertThat((String) rejected(player, "play", match,
				playFields(UNTARGETED_EVENT, "{\"kind\":\"PLAYER\",\"side\":\"OPPONENT\"}")).read("$.code"))
			.isEqualTo(MatchError.REJECTED);

		List<Integer> hand = current(player, "pl").read("$.player.hand[*].instanceId");
		assertThat(hand).contains(TARGETED_EVENT, UNTARGETED_EVENT);
	}

	@Test
	void unaffordableCardIsRejectedAndLeavesStateUnchanged() throws Exception {
		Player player = new Player();
		DocumentContext match = start(player, "developers");
		// At the start the budget is 1 and the deck has at most 3 one-cost cards - there is always an unaffordable
		// card in hand.
		Map<String, Object> card = handCard(match, false);
		assertThat(card).isNotNull();
		int instanceId = (Integer) card.get("instanceId");

		assertThat((String) rejected(player, "play", match, playFields(instanceId, null)).read("$.code"))
			.isEqualTo(MatchError.REJECTED);

		List<Integer> hand = current(player, "pl").read("$.player.hand[*].instanceId");
		assertThat(hand).contains(instanceId);
	}

	@Test
	void wrongTurnIsStaleAndLeavesStateUnchanged() throws Exception {
		Player player = new Player();
		DocumentContext match = start(player, "developers");
		int turn = match.read("$.turn.number");
		DocumentContext nextTurn = JsonPath.parse(match.jsonString()).set("$.turn.number", turn + 1);

		assertThat((String) rejected(player, "end-turn", nextTurn, "").read("$.code")).isEqualTo(MatchError.STALE);

		DocumentContext after = current(player, "pl");
		assertThat((Integer) after.read("$.turn.number")).isEqualTo(turn);
		assertThat((String) after.read("$.turn.active")).isEqualTo("PLAYER");
	}

	@Test
	void foreignMatchIdIsStale() throws Exception {
		Player player = new Player();
		DocumentContext match = start(player, "developers");
		DocumentContext foreign = JsonPath.parse(match.jsonString()).set("$.matchId", UUID.randomUUID().toString());

		assertThat((String) rejected(player, "end-turn", foreign, "").read("$.code")).isEqualTo(MatchError.STALE);
	}

	@Test
	void endTurnPlaysOpponentTurnAndReturnsToPlayer() throws Exception {
		Player player = new Player();
		DocumentContext match = start(player, "developers");
		int turn = match.read("$.turn.number");

		DocumentContext after = endTurnMove(player, match);

		List<String> sides = after.read("$.log[*].side");
		List<String> texts = after.read("$.log[*].text");
		assertThat(texts).contains("Kończysz turę");
		assertThat(sides).contains("OPPONENT");
		if ("FINISHED".equals(after.read("$.status"))) {
			assertThat((String) after.read("$.result.winner")).isIn("PLAYER", "OPPONENT");
			return;
		}
		assertThat((String) after.read("$.turn.active")).isEqualTo("PLAYER");
		assertThat((Integer) after.read("$.turn.number")).isEqualTo(turn + 2);
		assertThat(texts).contains("Tura przeciwnika " + (turn + 1), "Przeciwnik dobiera kartę",
				"Przeciwnik kończy turę", "Twoja tura " + (turn + 2));
		assertThat((Object) after.read("$.result")).isNull();
	}

	// Every view carries the version of the stored entry it shows, so the SPA can order views from any source.
	@Test
	void viewVersionGrowsAfterAMoveAndEqualsTheStoredEntryVersion() throws Exception {
		Player player = new Player();
		DocumentContext started = start(player, "developers");
		long startedVersion = version(started);
		assertThat(startedVersion).as("wersja widoku startu to wersja zapisanego wpisu")
			.isEqualTo(store.findByPlayer(player.key()).orElseThrow().version());

		DocumentContext after = endTurnMove(player, started);

		long storedVersion = store.findByPlayer(player.key()).orElseThrow().version();
		assertThat(version(after)).as("wersja widoku rośnie po ruchu").isGreaterThan(startedVersion);
		assertThat(version(after)).as("wersja widoku po ruchu to wersja zapisanego wpisu").isEqualTo(storedVersion);
		assertThat(version(current(player, "pl"))).as("odczyt bieżącej partii niesie tę samą wersję")
			.isEqualTo(storedVersion);
	}

	private static long version(DocumentContext view) {
		return ((Number) view.read("$.version")).longValue();
	}

	// The opponent draws on their turn - the log only says that they drew, and the view has neither their hand
	// nor deck.
	@Test
	void viewDoesNotRevealOpponentHandOrDraws() throws Exception {
		Player player = new Player();
		DocumentContext after = endTurnMove(player, start(player, "developers"));

		Map<String, Object> opponent = after.read("$.opponent");
		assertThat(opponent).doesNotContainKeys("hand", "deck");
		List<String> opponentTexts = after.read("$.log[?(@.side == 'OPPONENT')].text");
		assertThat(opponentTexts).noneMatch(text -> text.startsWith("Dobierasz"));
		assertThat(opponentTexts).filteredOn(text -> text.contains("dobiera"))
			.containsOnly("Przeciwnik dobiera kartę");
		// The actions of the computer's turn: its draw (turn start) is shown without the card.
		List<Map<String, Object>> opponentDraws = after
			.read("$.replay[*].actions[?(@.type == 'DRAW' && @.side == 'OPPONENT')]");
		assertThat(opponentDraws).isNotEmpty().allSatisfy(OPPONENT_DRAW_HIDDEN);

		// After an opponent DRAW event (its only card in hand), the cards it draws stay hidden too.
		Player drawing = new Player();
		DocumentContext started = start(drawing, "developers");
		store.updateByPlayer(drawing.key(), entry -> entry.withMatch(withOpponentDrawEvent(entry.match())));
		DocumentContext afterDrawEvent = endTurnMove(drawing, started);

		List<Map<String, Object>> drawEffects = afterDrawEvent
			.read("$.replay[*].actions[?(@.type == 'EFFECT' && @.kind == 'DRAW' && @.side == 'OPPONENT')]");
		assertThat(drawEffects).as("komputer zagrywa swoje wydarzenie dobierania").isNotEmpty();
		List<Map<String, Object>> drawsAfterEvent = afterDrawEvent
			.read("$.replay[*].actions[?(@.type == 'DRAW' && @.side == 'OPPONENT')]");
		assertThat(drawsAfterEvent).hasSizeGreaterThanOrEqualTo(3).allSatisfy(OPPONENT_DRAW_HIDDEN);
		List<Map<String, Object>> responseActions = afterDrawEvent.read("$.actions");
		assertThat(responseActions).isEmpty();
	}

	private static final Consumer<Map<String, Object>> OPPONENT_DRAW_HIDDEN = draw -> assertThat(draw)
		.containsOnlyKeys("type", "side", "instanceId", "durationMs")
		.containsEntry("instanceId", null);

	// The opponent's hand is only dev-stackoverflow (DRAW 2, cost 3), the boards are empty and its deck holds only
	// cards it cannot afford next to it (the shuffle depends on the shared random): its one move is that event.
	private Match withOpponentDrawEvent(Match m) {
		MatchSide p = m.player();
		MatchSide o = m.opponent();
		MatchSide player = new MatchSide(p.faction(), p.deck(), p.hand(), p.hp(), p.budgetCurrent(), p.budgetMax(),
				List.of(), p.graveyard(), List.of());
		List<CardInstance> deck = IntStream.range(0, o.deck().size())
			.mapToObj(i -> instance(2000 + i, "dev-tech-lead"))
			.toList();
		MatchSide opponent = new MatchSide(o.faction(), deck, List.of(instance(950, "dev-stackoverflow")), o.hp(), 2, 2,
				List.of(), o.graveyard(), List.of());
		return new Match(m.id(), m.turnNumber(), m.activeSide(), player, opponent, m.status(), m.result(), m.log());
	}

	// Computer turn steps: lightweight states without a log, with a growing number of visible entries and no
	// opponent hand.
	@Test
	@SuppressWarnings("unchecked")
	void endTurnReturnsReplayStepsWithGrowingLogSize() throws Exception {
		Player player = new Player();
		DocumentContext after = endTurnMove(player, start(player, "developers"));

		List<Map<String, Object>> steps = after.read("$.replay");
		List<?> log = after.read("$.log");
		assertThat(steps).hasSizeGreaterThanOrEqualTo(2);
		List<Integer> logSizes = after.read("$.replay[*].logSize");
		assertThat(logSizes).isSorted();
		assertThat(logSizes.getFirst()).isLessThan(logSizes.getLast());
		assertThat(logSizes.getLast()).isLessThanOrEqualTo(log.size());
		assertThat((String) after.read("$.replay[0].turn.active")).isEqualTo("OPPONENT");
		for (Map<String, Object> step : steps) {
			assertThat(step).containsOnlyKeys("turn", "status", "result", "player", "opponent", "logSize", "reason",
					"actions", "fxMs");
			assertThat((Integer) step.get("fxMs")).isGreaterThanOrEqualTo((int) MatchRules.REPLAY_STEP.toMillis());
			Map<String, Object> opponent = (Map<String, Object>) step.get("opponent");
			assertThat(opponent).containsOnlyKeys("faction", "hp", "maxHp", "budget", "deckCount", "handCount",
					"board", "activeEvents", "graveyardCount", "lastEvent", "graveyard", "profile")
				.containsEntry("maxHp", MatchRules.MAX_HP);
			Map<String, Object> stepPlayer = (Map<String, Object>) step.get("player");
			assertThat(stepPlayer).containsOnlyKeys("faction", "hp", "maxHp", "budget", "deckCount", "hand", "board",
					"activeEvents", "graveyardCount", "lastEvent", "graveyard")
				.containsEntry("maxHp", MatchRules.MAX_HP);
			assertThat((Map<String, Object>) stepPlayer.get("budget")).containsOnlyKeys("current", "max");
			assertThat((Map<String, Object>) opponent.get("budget")).containsOnlyKeys("current", "max");
		}
	}

	// Every computer turn step starts with a reason; the reason field is in every entry, true only for reasons.
	@Test
	void endTurnLogFlagsOneReasonPerComputerStep() throws Exception {
		Player player = new Player();
		DocumentContext after = endTurnMove(player, start(player, "developers"));

		List<Map<String, Object>> log = after.read("$.log");
		assertThat(log).allSatisfy(entry -> assertThat(entry).containsKey("reason"));
		List<Integer> logSizes = after.read("$.replay[*].logSize");
		List<Boolean> flags = after.read("$.log[*].reason");
		assertThat(flags.stream().filter(Boolean::booleanValue).count()).isGreaterThanOrEqualTo(logSizes.size() - 1);
		assertThat((String) after.read("$.replay[0].reason")).isNull();
		for (int i = 1; i < logSizes.size(); i++) {
			Map<String, Object> first = log.get(logSizes.get(i - 1));
			assertThat(first).containsEntry("reason", true).containsEntry("side", "OPPONENT");
			assertThat((String) first.get("text")).startsWith("Przeciwnik: ");
			assertThat((String) after.read("$.replay[" + i + "].reason")).isEqualTo(first.get("text"));
			assertThat(log.subList(logSizes.get(i - 1) + 1, logSizes.get(i)))
				.allSatisfy(entry -> assertThat(entry).containsEntry("reason", false));
		}
	}

	@Test
	void playAndCurrentReturnEmptyReplay() throws Exception {
		Player player = new Player();
		DocumentContext match = start(player, "developers");
		while (affordableCharacter(match) == null) {
			match = endTurnMove(player, match);
		}
		int instanceId = (Integer) affordableCharacter(match).get("instanceId");

		DocumentContext played = play(player, match, instanceId, null);

		assertThat((List<?>) played.read("$.replay")).isEmpty();
		assertThat((List<?>) current(player, "pl").read("$.replay")).isEmpty();
	}

	@Test
	void sameLogCanBeReadInBothLanguages() throws Exception {
		Player player = new Player();
		endTurnMove(player, start(player, "developers"));

		DocumentContext polish = current(player, "pl");
		DocumentContext english = current(player, "en");

		List<String> polishSides = polish.read("$.log[*].side");
		List<String> englishSides = english.read("$.log[*].side");
		List<String> polishTexts = polish.read("$.log[*].text");
		List<String> englishTexts = english.read("$.log[*].text");
		assertThat(englishSides).isEqualTo(polishSides);
		assertThat(englishTexts).hasSameSizeAs(polishTexts);
		for (int i = 0; i < polishTexts.size(); i++) {
			assertThat(englishTexts.get(i)).isNotBlank().isNotEqualTo(polishTexts.get(i));
		}
		assertThat(polishTexts).contains("Kończysz turę");
		assertThat(englishTexts).contains("You end your turn");
	}

	@Test
	void turnCarriesTimeLimitOnlyOnPlayersTurn() throws Exception {
		Player player = new Player();
		DocumentContext match = endTurnMove(player, start(player, "developers"));

		if ("IN_PROGRESS".equals(match.read("$.status"))) {
			assertThat((Integer) match.read("$.turn.timeLimitSeconds")).isEqualTo(45);
		}
		assertThat((Integer) match.read("$.replay[0].turn.timeLimitSeconds")).isNull();
		assertThat((Integer) match.read("$.replay[0].turn.bonusSeconds")).isZero();
		assertThat((Integer) match.read("$.turn.bonusSeconds")).isZero();
		assertThat((Integer) current(player, "pl").read("$.turn.timeLimitSeconds"))
			.isEqualTo("IN_PROGRESS".equals(match.read("$.status")) ? 45 : null);
	}

	// The deadline allows exactly the playback the view reports: the fxMs of every step, the last included.
	@Test
	void deadlineAllowsTheReportedReplayFxMs() throws Exception {
		Player player = new Player();
		DocumentContext started = start(player, "developers");
		Instant now = clock.instant();

		DocumentContext after = endTurnMove(player, started);

		if ("IN_PROGRESS".equals(after.read("$.status"))) {
			List<Integer> stepFxMs = after.read("$.replay[*].fxMs");
			long replayMs = stepFxMs.stream().mapToLong(Integer::longValue).sum();
			assertThat(store.findByPlayer(player.key()).orElseThrow().turnDeadline())
				.isEqualTo(now.plusMillis(replayMs).plus(MatchRules.TURN_LIMIT).plus(MatchRules.TURN_GRACE));
		}
	}

	// Every card played adds playing time; the view reports the bonus so far, and fxMs sums its actions.
	@Test
	void playAddsTheCardPlayBonusToTheTurn() throws Exception {
		Player player = new Player();
		DocumentContext match = seededTable(player);
		assertThat((Integer) current(player, "pl").read("$.turn.bonusSeconds")).isZero();

		DocumentContext played = play(player, match, UNTARGETED_EVENT, null);

		assertThat((Integer) played.read("$.turn.bonusSeconds")).isEqualTo(7);
		assertThat((Integer) played.read("$.turn.timeLimitSeconds")).isEqualTo(45);
		List<Integer> durations = played.read("$.actions[*].durationMs");
		assertThat((Integer) played.read("$.fxMs")).isEqualTo(durations.stream().mapToInt(Integer::intValue).sum())
			.isGreaterThan(0);
		assertThat((Integer) current(player, "pl").read("$.turn.bonusSeconds")).isEqualTo(7);
	}

	@Test
	void moveAfterDeadlineIsStaleAndTurnIsEnded() throws Exception {
		Player player = new Player();
		DocumentContext started = start(player, "developers");
		int turn = started.read("$.turn.number");
		clock.advance(Duration.ofMinutes(10));

		assertThat((String) rejected(player, "end-turn", started, "").read("$.code")).isEqualTo(MatchError.STALE);

		// The SPA resyncs after STALE: the computer turn ended by the server is replayed once.
		DocumentContext current = current(player, "pl");
		assertThat((List<?>) current.read("$.replay")).hasSizeGreaterThanOrEqualTo(2);
		assertThat((String) current.read("$.replay[0].turn.active")).isEqualTo("OPPONENT");
		List<String> texts = current.read("$.log[*].text");
		assertThat(texts).containsOnlyOnce("Kończysz turę");
		assertThat(texts).contains("Tura przeciwnika " + (turn + 1));

		assertThat((List<?>) current(player, "pl").read("$.replay")).isEmpty();
	}

	@Test
	@SuppressWarnings("unchecked")
	void endTurnWhoseOvertimeFinishesTheMatchReturnsItsActions() throws Exception {
		Player player = new Player();
		DocumentContext started = start(player, "developers");
		store.updateByPlayer(player.key(), entry -> entry.withMatch(withPlayerOvertimeAndOpponentAtOneHp(entry.match())));

		DocumentContext after = endTurnMove(player, started);

		assertThat((String) after.read("$.status")).isEqualTo("FINISHED");
		assertThat((String) after.read("$.result.winner")).isEqualTo("PLAYER");
		assertThat((List<?>) after.read("$.replay")).isEmpty();
		List<Map<String, Object>> abilities = after.read("$.actions[?(@.type == 'ABILITY')]");
		assertThat(abilities).singleElement().satisfies(ability -> {
			assertThat(ability).containsEntry("side", "PLAYER")
				.containsEntry("sourceInstanceId", OWN_CHARACTER)
				.containsEntry("keyword", "OVERTIME");
			// The opponent's hero (instanceId null) loses its last HP.
			assertThat((List<Map<String, Object>>) ability.get("targets")).singleElement()
				.satisfies(hit -> assertThat(hit).containsEntry("instanceId", null)
					.containsEntry("side", "OPPONENT")
					.containsEntry("delta", -1));
		});
		assertThat((Integer) after.read("$.fxMs")).isPositive();
		assertThat((Object) after.read("$.turn.timeLimitSeconds")).isNull();
	}

	private Match withPlayerOvertimeAndOpponentAtOneHp(Match m) {
		MatchSide p = m.player();
		MatchSide o = m.opponent();
		MatchSide player = new MatchSide(p.faction(), p.deck(), p.hand(), p.hp(), p.budgetCurrent(), p.budgetMax(),
				List.of(new BoardCharacter(instance(OWN_CHARACTER, "neu-devops"), 0, false, false)), p.graveyard(),
				p.activeEvents());
		MatchSide opponent = new MatchSide(o.faction(), o.deck(), o.hand(), 1, o.budgetCurrent(), o.budgetMax(),
				o.board(), o.graveyard(), o.activeEvents());
		return new Match(m.id(), m.turnNumber(), m.activeSide(), player, opponent, m.status(), m.result(), m.log());
	}

	// The catalog starter deck of the faction.
	private ChosenDeck starter(String factionId) {
		return ChosenDeck.starter(catalog, factionId);
	}

}
