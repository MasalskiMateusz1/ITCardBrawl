package com.example.itcardbrawl.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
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
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import jakarta.servlet.http.Cookie;

import com.example.itcardbrawl.game.BoardCharacter;
import com.example.itcardbrawl.game.Card;
import com.example.itcardbrawl.game.CardCatalog;
import com.example.itcardbrawl.game.CardInstance;
import com.example.itcardbrawl.game.Language;
import com.example.itcardbrawl.game.Match;
import com.example.itcardbrawl.game.MatchEngine;
import com.example.itcardbrawl.game.MatchRules;
import com.example.itcardbrawl.game.MatchService;
import com.example.itcardbrawl.game.MatchSide;
import com.example.itcardbrawl.game.MatchStore;
import com.example.itcardbrawl.game.Move;
import com.example.itcardbrawl.game.MutableClock;
import com.example.itcardbrawl.game.Target;

import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.mockito.ArgumentCaptor;

@SpringBootTest
@AutoConfigureMockMvc
class MatchControllerTests {

	@Autowired
	private MockMvc mockMvc;

	@Autowired
	private ClientRegistrationRepository clientRegistrations;

	@Autowired
	private CardCatalog catalog;

	@Autowired
	private MatchLogFormatter logFormatter;

	@Autowired
	private MatchEngine engine;

	@Autowired
	private MatchStore store;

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

	// The match store is shared in the Spring context - each test uses its own player.
	// oauth2Login() takes the principal name from the "sub" attribute.
	private RequestPostProcessor player(String name) {
		return oauth2Login()
			.clientRegistration(clientRegistrations.findByRegistrationId("github"))
			.attributes(a -> a.put("sub", name));
	}

	private RequestPostProcessor newPlayer() {
		return player("player-" + UUID.randomUUID());
	}

	// CSRF token as in the SPA (XSRF-TOKEN cookie -> X-XSRF-TOKEN header). Deliberately without the csrf()
	// post-processor: it replaces the token repository in the shared context (see SecurityFlowTests).
	private MockHttpServletRequestBuilder postMatches() throws Exception {
		return csrfPost("/api/matches");
	}

	private MockHttpServletRequestBuilder csrfPost(String url) throws Exception {
		Cookie xsrf = mockMvc.perform(get("/api/factions").with(newPlayer()))
			.andExpect(status().isOk())
			.andReturn()
			.getResponse()
			.getCookie("XSRF-TOKEN");
		assertThat(xsrf).isNotNull();
		return post(url).cookie(xsrf).header("X-XSRF-TOKEN", xsrf.getValue())
			.contentType(MediaType.APPLICATION_JSON);
	}

	private MockHttpServletRequestBuilder startMatch(String body) throws Exception {
		return postMatches().content(body);
	}

	private DocumentContext start(RequestPostProcessor player, String factionId) throws Exception {
		String json = mockMvc.perform(startMatch("{\"factionId\":\"" + factionId + "\"}").with(player))
			.andExpect(status().isCreated())
			.andReturn().getResponse().getContentAsString();
		return JsonPath.parse(json);
	}

	@Test
	void factionsListsOnlyPlayableFactions() throws Exception {
		mockMvc.perform(get("/api/factions").with(newPlayer()))
			.andExpect(status().isOk())
			.andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
			.andExpect(jsonPath("$", hasSize(2)))
			.andExpect(jsonPath("$[*].id", containsInAnyOrder("developers", "testers")))
			.andExpect(jsonPath("$[*].id", not(hasItem("neutral"))))
			.andExpect(jsonPath("$[0].name").isNotEmpty())
			.andExpect(jsonPath("$[0].description").isNotEmpty());
	}

	@Test
	void factionsWithoutLanguageHeaderArePolish() throws Exception {
		mockMvc.perform(get("/api/factions").with(newPlayer()))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$[*].name", containsInAnyOrder("Developerzy", "Testerzy")));
	}

	@Test
	void localizedResponsesVaryByAcceptLanguage() throws Exception {
		mockMvc.perform(get("/api/factions").with(newPlayer()).header(HttpHeaders.ACCEPT_LANGUAGE, "en"))
			.andExpect(status().isOk())
			.andExpect(header().stringValues(HttpHeaders.VARY, hasItem(HttpHeaders.ACCEPT_LANGUAGE)));
	}

	@Test
	void factionsInEnglishWhenRequested() throws Exception {
		mockMvc.perform(get("/api/factions").with(newPlayer()).header(HttpHeaders.ACCEPT_LANGUAGE, "en"))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$[*].name", containsInAnyOrder("Developers", "Testers")))
			.andExpect(jsonPath("$[0].id").value("developers"))
			.andExpect(jsonPath("$[0].description")
				.value(catalog.faction("developers").orElseThrow().description().in(Language.EN)));
	}

	@Test
	void unsupportedPreferredLanguageFallsBackToSupportedEnglish() throws Exception {
		mockMvc.perform(get("/api/factions").with(newPlayer()).header(HttpHeaders.ACCEPT_LANGUAGE, "de, en;q=0.9"))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$[*].name", containsInAnyOrder("Developers", "Testers")));
	}

	@Test
	void unsupportedLanguageOnlyFallsBackToPolish() throws Exception {
		mockMvc.perform(get("/api/factions").with(newPlayer()).header(HttpHeaders.ACCEPT_LANGUAGE, "de"))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$[*].name", containsInAnyOrder("Developerzy", "Testerzy")));
	}

	@Test
	void startInEnglishReturnsEnglishTable() throws Exception {
		String json = mockMvc.perform(startMatch("{\"factionId\":\"developers\"}").with(newPlayer())
				.header(HttpHeaders.ACCEPT_LANGUAGE, "en"))
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.player.faction.name").value("Developers"))
			.andExpect(jsonPath("$.opponent.faction.name").value("Testers"))
			.andReturn().getResponse().getContentAsString();

		assertHandIn(JsonPath.parse(json), Language.EN);
	}

	@Test
	void sameMatchCanBeReadInBothLanguages() throws Exception {
		RequestPostProcessor player = newPlayer();
		start(player, "developers");

		DocumentContext polish = current(player, "pl");
		DocumentContext english = current(player, "en");

		assertThat((String) english.read("$.matchId")).isEqualTo(polish.read("$.matchId"));
		List<Integer> polishIds = polish.read("$.player.hand[*].instanceId");
		List<Integer> englishIds = english.read("$.player.hand[*].instanceId");
		assertThat(englishIds).isEqualTo(polishIds);
		assertThat((String) polish.read("$.player.faction.name")).isEqualTo("Developerzy");
		assertThat((String) english.read("$.player.faction.name")).isEqualTo("Developers");
		assertThat((String) english.read("$.player.hand[0].text"))
			.isNotEqualTo(polish.read("$.player.hand[0].text"));
		assertHandIn(polish, Language.PL);
		assertHandIn(english, Language.EN);
	}

	private DocumentContext current(RequestPostProcessor player, String language) throws Exception {
		String json = mockMvc.perform(get("/api/matches/current").with(player)
				.header(HttpHeaders.ACCEPT_LANGUAGE, language))
			.andExpect(status().isOk())
			.andReturn().getResponse().getContentAsString();
		return JsonPath.parse(json);
	}

	// Every card in hand has a name and text from the catalog in the given language.
	private void assertHandIn(DocumentContext match, Language language) {
		List<String> cardIds = match.read("$.player.hand[*].cardId");
		List<String> names = match.read("$.player.hand[*].name");
		List<String> texts = match.read("$.player.hand[*].text");
		assertThat(cardIds).isNotEmpty();
		for (int i = 0; i < cardIds.size(); i++) {
			Card card = catalog.card(cardIds.get(i)).orElseThrow();
			assertThat(names.get(i)).isEqualTo(card.name().in(language));
			assertThat(texts.get(i)).isEqualTo(card.text().in(language));
		}
	}

	@Test
	void startReturns201WithDealtTable() throws Exception {
		mockMvc.perform(startMatch("{\"factionId\":\"developers\"}").with(newPlayer()))
			.andExpect(status().isCreated())
			.andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
			.andExpect(jsonPath("$.matchId").isNotEmpty())
			.andExpect(jsonPath("$.status").value("IN_PROGRESS"))
			.andExpect(jsonPath("$.result").value(nullValue()))
			.andExpect(jsonPath("$.turn.number").isNumber())
			.andExpect(jsonPath("$.player.faction.id").value("developers"))
			.andExpect(jsonPath("$.player.faction.name").value("Developerzy"))
			.andExpect(jsonPath("$.opponent.faction.id").value("testers"))
			.andExpect(jsonPath("$.player.hand").isArray())
			.andExpect(jsonPath("$.player.deckCount").isNumber())
			.andExpect(jsonPath("$.opponent.deckCount").value(25))
			.andExpect(jsonPath("$.opponent.handCount").isNumber())
			// The player's HP may already have dropped if the computer started (On play ability); full HP is checked by
			// startAlwaysHandsTurnToPlayer for turn 1.
			.andExpect(jsonPath("$.player.hp").isNumber())
			.andExpect(jsonPath("$.player.maxHp").value(30))
			.andExpect(jsonPath("$.opponent.hp").value(30))
			.andExpect(jsonPath("$.opponent.maxHp").value(30))
			.andExpect(jsonPath("$.player.board").isArray())
			.andExpect(jsonPath("$.player.activeEvents").isArray())
			.andExpect(jsonPath("$.player.graveyardCount").isNumber())
			.andExpect(jsonPath("$.opponent.board").isArray())
			.andExpect(jsonPath("$.opponent.activeEvents").isArray())
			.andExpect(jsonPath("$.opponent.graveyardCount").isNumber())
			.andExpect(jsonPath("$.log").isNotEmpty())
			.andExpect(jsonPath("$.log[0].side").isNotEmpty())
			.andExpect(jsonPath("$.log[0].text").isNotEmpty())
			.andExpect(jsonPath("$.player.hand[0].instanceId").isNumber())
			.andExpect(jsonPath("$.player.hand[0].cardId").isNotEmpty())
			.andExpect(jsonPath("$.player.hand[0].name").isNotEmpty())
			.andExpect(jsonPath("$.player.hand[0].type").isNotEmpty())
			.andExpect(jsonPath("$.player.hand[0].cost").isNumber())
			.andExpect(jsonPath("$.player.hand[0].text").exists())
			.andExpect(jsonPath("$.player.hand[0].neutral").isBoolean());
	}

	// Who starts is random. When the computer starts, start plays its turn 1 right away — the player always
	// gets the board on their own turn: turn 1 with a hand of 5, or turn 2 with the second player bonus card
	// and a drawn card on top of the 5.
	@Test
	void startAlwaysHandsTurnToPlayer() throws Exception {
		DocumentContext match = start(newPlayer(), "testers");

		assertThat((String) match.read("$.turn.active")).isEqualTo("PLAYER");
		// The player contract contains only hp/maxHp — the former counter is no longer in the JSON.
		Map<String, Object> player = match.read("$.player");
		assertThat(player).containsOnlyKeys("faction", "hp", "maxHp", "budget", "deckCount", "hand", "board",
				"activeEvents", "graveyardCount", "lastEvent", "graveyard");
		Map<String, Object> opponent = match.read("$.opponent");
		assertThat(opponent).containsOnlyKeys("faction", "hp", "maxHp", "budget", "deckCount", "handCount", "board",
				"activeEvents", "graveyardCount", "lastEvent", "graveyard", "profile");
		assertThat(opponent.get("profile")).as("komputer nie ma profilu gracza").isNull();
		// The start response carries no move of its own: a computer turn played first is in the replay.
		Map<String, Object> view = match.read("$");
		assertThat(view).containsOnlyKeys("matchId", "status", "turn", "player", "opponent", "result", "log", "replay",
				"actions", "fxMs", "mode");
		assertThat((String) match.read("$.mode")).isEqualTo("COMPUTER");
		List<?> actions = match.read("$.actions");
		assertThat(actions).isEmpty();
		assertThat((Integer) match.read("$.fxMs")).isZero();
		// The turn starts without a card-play bonus.
		Map<String, Object> turnView = match.read("$.turn");
		assertThat(turnView).containsOnlyKeys("number", "active", "timeLimitSeconds", "bonusSeconds")
			.containsEntry("bonusSeconds", 0);
		assertThat((Integer) match.read("$.player.budget.current")).isEqualTo(1);
		assertThat((Integer) match.read("$.player.budget.max")).isEqualTo(1);
		int turn = match.read("$.turn.number");
		assertThat(turn).isIn(1, 2);
		if (turn == 1) {
			assertThat((Integer) match.read("$.player.hp")).isEqualTo(30);
			assertThat((Integer) match.read("$.opponent.budget.max")).isZero();
			assertThat((List<?>) match.read("$.player.hand")).hasSize(5);
			assertThat((Integer) match.read("$.player.deckCount")).isEqualTo(25);
		}
		else {
			assertThat((Integer) match.read("$.opponent.budget.max")).isEqualTo(1);
			assertThat((List<?>) match.read("$.player.hand")).hasSize(7);
			assertThat((Integer) match.read("$.player.deckCount")).isEqualTo(24);
		}
	}

	@Test
	void responseDoesNotRevealOpponentCards() throws Exception {
		RequestPostProcessor player = newPlayer();
		mockMvc.perform(startMatch("{\"factionId\":\"developers\"}").with(player))
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.opponent.hand").doesNotExist())
			.andExpect(jsonPath("$.opponent.deck").doesNotExist())
			.andExpect(jsonPath("$.player.deck").doesNotExist());

		mockMvc.perform(get("/api/matches/current").with(player))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.opponent.hand").doesNotExist())
			.andExpect(jsonPath("$.opponent.deck").doesNotExist())
			.andExpect(jsonPath("$.player.deck").doesNotExist());
	}

	@Test
	void currentReturnsStartedMatch() throws Exception {
		RequestPostProcessor player = newPlayer();
		DocumentContext started = start(player, "developers");
		String matchId = started.read("$.matchId");
		Integer firstCard = started.read("$.player.hand[0].instanceId");

		mockMvc.perform(get("/api/matches/current").with(player))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.matchId").value(matchId))
			.andExpect(jsonPath("$.player.hand[0].instanceId").value(firstCard));
	}

	@Test
	void secondStartReplacesMatch() throws Exception {
		RequestPostProcessor player = newPlayer();
		String firstId = start(player, "developers").read("$.matchId");
		String secondId = start(player, "testers").read("$.matchId");

		assertThat(secondId).isNotEqualTo(firstId);
		mockMvc.perform(get("/api/matches/current").with(player))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.matchId").value(secondId))
			.andExpect(jsonPath("$.player.faction.id").value("testers"));
	}

	@Test
	void currentWithoutMatchReturns404() throws Exception {
		mockMvc.perform(get("/api/matches/current").with(newPlayer()))
			.andExpect(status().isNotFound());
	}

	@Test
	void neutralFactionIsRejected() throws Exception {
		mockMvc.perform(startMatch("{\"factionId\":\"neutral\"}").with(newPlayer()))
			.andExpect(status().isBadRequest());
	}

	@Test
	void unknownFactionIsRejected() throws Exception {
		mockMvc.perform(startMatch("{\"factionId\":\"managers\"}").with(newPlayer()))
			.andExpect(status().isBadRequest());
	}

	@Test
	void missingFactionIsRejected() throws Exception {
		mockMvc.perform(startMatch("{}").with(newPlayer()))
			.andExpect(status().isBadRequest());
	}

	@Test
	void missingBodyIsRejected() throws Exception {
		mockMvc.perform(postMatches().with(newPlayer()))
			.andExpect(status().isBadRequest());
	}

	@Test
	void rejectedStartLeavesNoMatch() throws Exception {
		RequestPostProcessor player = newPlayer();
		mockMvc.perform(startMatch("{\"factionId\":\"neutral\"}").with(player))
			.andExpect(status().isBadRequest());
		mockMvc.perform(get("/api/matches/current").with(player))
			.andExpect(status().isNotFound());
	}

	@Test
	void playersHaveIndependentMatches() throws Exception {
		String suffix = UUID.randomUUID().toString();
		RequestPostProcessor alice = player("alice-" + suffix);
		RequestPostProcessor bob = player("bob-" + suffix);

		String aliceMatch = start(alice, "developers").read("$.matchId");
		mockMvc.perform(get("/api/matches/current").with(bob))
			.andExpect(status().isNotFound());

		String bobMatch = start(bob, "testers").read("$.matchId");
		assertThat(bobMatch).isNotEqualTo(aliceMatch);

		mockMvc.perform(get("/api/matches/current").with(alice))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.matchId").value(aliceMatch))
			.andExpect(jsonPath("$.player.faction.id").value("developers"));
		mockMvc.perform(get("/api/matches/current").with(bob))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.matchId").value(bobMatch))
			.andExpect(jsonPath("$.player.faction.id").value("testers"));
	}

	@Test
	void unauthenticatedRequestsReturn401() throws Exception {
		mockMvc.perform(get("/api/factions"))
			.andExpect(status().isUnauthorized())
			.andExpect(header().doesNotExist("Location"));
		mockMvc.perform(get("/api/matches/current"))
			.andExpect(status().isUnauthorized())
			.andExpect(header().doesNotExist("Location"));
		mockMvc.perform(startMatch("{\"factionId\":\"developers\"}"))
			.andExpect(status().isUnauthorized())
			.andExpect(header().doesNotExist("Location"));
	}

	@Test
	void startWithoutCsrfReturns403() throws Exception {
		RequestPostProcessor player = newPlayer();
		mockMvc.perform(post("/api/matches").with(player)
				.contentType(MediaType.APPLICATION_JSON)
				.content("{\"factionId\":\"developers\"}"))
			.andExpect(status().isForbidden());
		mockMvc.perform(get("/api/matches/current").with(player))
			.andExpect(status().isNotFound());
	}

	// --- Moves ---

	private MockHttpServletRequestBuilder movePost(String matchId, String move, String body) throws Exception {
		return csrfPost("/api/matches/" + matchId + "/" + move).content(body);
	}

	private DocumentContext move(RequestPostProcessor player, String matchId, String move, String body)
			throws Exception {
		String json = mockMvc.perform(movePost(matchId, move, body).with(player))
			.andExpect(status().isOk())
			.andReturn().getResponse().getContentAsString();
		return JsonPath.parse(json);
	}

	private DocumentContext endTurn(RequestPostProcessor player, DocumentContext match) throws Exception {
		return move(player, match.read("$.matchId"), "end-turn", "{\"turn\":" + match.read("$.turn.number") + "}");
	}

	private static String playBody(DocumentContext match, int instanceId) {
		return "{\"turn\":" + match.read("$.turn.number") + ",\"instanceId\":" + instanceId + "}";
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

	@Test
	void playAffordableCardMovesItFromHandToTable() throws Exception {
		RequestPostProcessor player = newPlayer();
		DocumentContext match = start(player, "developers");
		// This test checks a move without a target; targeted events get a separate test in the API phase.
		while (affordableCharacter(match) == null) {
			assertThat((String) match.read("$.status")).isEqualTo("IN_PROGRESS");
			match = endTurn(player, match);
		}
		Map<String, Object> card = affordableCharacter(match);
		int instanceId = (Integer) card.get("instanceId");
		int graveyardBefore = match.read("$.player.graveyardCount");

		DocumentContext after = move(player, match.read("$.matchId"), "play", playBody(match, instanceId));

		List<Integer> hand = after.read("$.player.hand[*].instanceId");
		assertThat(hand).doesNotContain(instanceId);
		List<Integer> board = after.read("$.player.board[*].instanceId");
		List<Integer> events = after.read("$.player.activeEvents[*].instanceId");
		int graveyardAfter = after.read("$.player.graveyardCount");
		if ("CHARACTER".equals(card.get("type"))) {
			assertThat(board).contains(instanceId);
			List<String> names = after.read("$.player.board[?(@.instanceId == " + instanceId + ")].name");
			assertThat(names).containsExactly((String) card.get("name"));
		}
		else {
			assertThat(events.contains(instanceId) || graveyardAfter == graveyardBefore + 1).isTrue();
		}
		List<String> log = after.read("$.log[*].text");
		assertThat(log).contains("Zagrywasz: " + card.get("name"));
	}

	@Test
	void playRequestMapsCharacterAndPlayerTargetsToEngineMoves() {
		MatchService service = mock(MatchService.class);
		OAuth2AuthenticationToken authentication = mock(OAuth2AuthenticationToken.class);
		when(authentication.getAuthorizedClientRegistrationId()).thenReturn("github");
		when(authentication.getName()).thenReturn("target-test");
		when(service.move(anyString(), any(UUID.class), anyInt(), any(Move.class))).thenReturn(Optional.empty());
		MatchController controller = new MatchController(catalog, service,
				new MatchViewRenderer(catalog, logFormatter, engine));
		UUID matchId = UUID.randomUUID();

		controller.play(matchId, new MatchController.PlayRequest(2, 12,
				new MatchController.TargetRequest("CHARACTER", 7, null)), authentication, Locale.forLanguageTag("pl"));
		ArgumentCaptor<Move> move = ArgumentCaptor.forClass(Move.class);
		verify(service).move(eq("github:target-test"), eq(matchId), eq(2), move.capture());
		assertThat(move.getValue()).isEqualTo(new Move.PlayCard(12, new Target.Character(7)));

		reset(service);
		when(service.move(anyString(), any(UUID.class), anyInt(), any(Move.class))).thenReturn(Optional.empty());
		controller.play(matchId, new MatchController.PlayRequest(2, 13,
				new MatchController.TargetRequest("PLAYER", null, Match.Side.OPPONENT)), authentication,
				Locale.forLanguageTag("pl"));
		verify(service).move(eq("github:target-test"), eq(matchId), eq(2), move.capture());
		assertThat(move.getValue()).isEqualTo(new Move.PlayCard(13, new Target.Player(Match.Side.OPPONENT)));
	}

	@Test
	void playRequestRejectsInvalidTargetShapesAsBadRequest() throws Exception {
		MatchService service = mock(MatchService.class);
		OAuth2AuthenticationToken authentication = mock(OAuth2AuthenticationToken.class);
		MatchController controller = new MatchController(catalog, service,
				new MatchViewRenderer(catalog, logFormatter, engine));
		UUID matchId = UUID.randomUUID();

		assertThatThrownBy(() -> controller.play(matchId,
				new MatchController.PlayRequest(1, 1, new MatchController.TargetRequest("PLAYER", 7, null)),
				authentication, Locale.forLanguageTag("pl")))
				.isInstanceOf(com.example.itcardbrawl.game.IllegalMoveException.class);
		assertThatThrownBy(() -> controller.play(matchId,
				new MatchController.PlayRequest(1, 1, new MatchController.TargetRequest("CHARACTER", null, null)),
				authentication, Locale.forLanguageTag("pl")))
				.isInstanceOf(com.example.itcardbrawl.game.IllegalMoveException.class);
	}

	// --- Targeted events over HTTP (board set up in the store, so as not to depend on randomness) ---

	private static final int TARGETED_EVENT = 900; // dev-force-push: DAMAGE TARGET 3

	private static final int UNTARGETED_EVENT = 901; // dev-stackoverflow: DRAW SELF 2

	private static final int OWN_CHARACTER = 902;

	private static final int ENEMY_CHARACTER = 903;

	// Starts a match over HTTP, then replaces the hand, budget and boards with known cards.
	private DocumentContext seededTable(String sub) throws Exception {
		DocumentContext started = start(player(sub), "developers");
		store.updateByPlayer("github:" + sub, entry -> entry.withMatch(seeded(entry.match())));
		return started;
	}

	private Match seeded(Match m) {
		MatchSide p = m.player();
		MatchSide o = m.opponent();
		MatchSide player = new MatchSide(p.faction(), p.deck(),
				List.of(instance(TARGETED_EVENT, "dev-force-push"), instance(UNTARGETED_EVENT, "dev-stackoverflow")),
				30, MatchRules.BUDGET_CAP, MatchRules.BUDGET_CAP, List.of(new BoardCharacter(instance(OWN_CHARACTER, "dev-tech-lead"), 0, false, false)),
				p.graveyard(), List.of());
		MatchSide opponent = new MatchSide(o.faction(), o.deck(), o.hand(), 30, o.budgetCurrent(),
				o.budgetMax(), List.of(new BoardCharacter(instance(ENEMY_CHARACTER, "tst-manual"), 0, false, false)),
				o.graveyard(), List.of());
		return new Match(m.id(), m.turnNumber(), m.activeSide(), player, opponent, m.status(), m.result(), m.log());
	}

	private CardInstance instance(int instanceId, String cardId) {
		return new CardInstance(instanceId, catalog.card(cardId).orElseThrow());
	}

	private static String playBody(DocumentContext match, int instanceId, String target) {
		return "{\"turn\":" + match.read("$.turn.number") + ",\"instanceId\":" + instanceId + ",\"target\":" + target
				+ "}";
	}

	@Test
	void currentExposesEffectsTargetsPlayableAndAttackTargets() throws Exception {
		String sub = "seed-" + UUID.randomUUID();
		seededTable(sub);
		Match stored = store.findCurrent("github:" + sub).orElseThrow();
		long attackMoves = engine.legalMoves(stored, Match.Side.PLAYER).stream()
			.filter(m -> m instanceof Move.Attack a && a.attackerId() == OWN_CHARACTER)
			.count();

		for (Language language : Language.values()) {
			DocumentContext match = current(player(sub), language.name().toLowerCase(Locale.ROOT));
			String targeted = "$.player.hand[?(@.instanceId == " + TARGETED_EVENT + ")]";
			String untargeted = "$.player.hand[?(@.instanceId == " + UNTARGETED_EVENT + ")]";
			List<Boolean> requiresTarget = match.read(targeted + ".requiresTarget");
			List<Boolean> playable = match.read(targeted + ".playable");
			List<String> effectTexts = match.read(targeted + ".effects[*].text");
			List<Map<String, Object>> targets = match.read(targeted + ".targets[*]");
			assertThat(requiresTarget).containsExactly(true);
			assertThat(playable).containsExactly(true);
			assertThat(effectTexts).containsExactly(
					catalog.card("dev-force-push").orElseThrow().effects().getFirst().describe().in(language));
			assertThat(targets)
				.extracting(t -> t.get("kind") + ":" + t.get("instanceId") + ":" + t.get("side"))
				.containsExactlyInAnyOrder("CHARACTER:" + OWN_CHARACTER + ":null",
						"CHARACTER:" + ENEMY_CHARACTER + ":null", "PLAYER:null:PLAYER", "PLAYER:null:OPPONENT");

			List<Boolean> untargetedRequires = match.read(untargeted + ".requiresTarget");
			List<Boolean> untargetedPlayable = match.read(untargeted + ".playable");
			List<List<?>> untargetedTargets = match.read(untargeted + ".targets");
			assertThat(untargetedRequires).containsExactly(false);
			assertThat(untargetedPlayable).containsExactly(true);
			assertThat(untargetedTargets).containsExactly(List.of());

			List<List<?>> attackTargets = match.read("$.player.board[?(@.instanceId == " + OWN_CHARACTER
					+ ")].attackTargets");
			assertThat(attackTargets).hasSize(1);
			assertThat(attackTargets.getFirst()).hasSize((int) attackMoves).isNotEmpty();
			List<List<?>> enemyAttackTargets = match.read("$.opponent.board[*].attackTargets");
			assertThat(enemyAttackTargets).containsExactly(List.of());
		}
	}

	@Test
	void playWithPlayerTargetAppliesEffectOverHttp() throws Exception {
		String sub = "seed-" + UUID.randomUUID();
		DocumentContext match = seededTable(sub);

		DocumentContext after = move(player(sub), match.read("$.matchId"), "play",
				playBody(match, TARGETED_EVENT, "{\"kind\":\"PLAYER\",\"side\":\"OPPONENT\"}"));

		assertThat((Integer) after.read("$.opponent.hp")).isEqualTo(27);
		assertThat((List<Integer>) after.read("$.player.hand[*].instanceId")).doesNotContain(TARGETED_EVENT);
	}

	@Test
	void playWithCharacterTargetAppliesEffectOverHttp() throws Exception {
		String sub = "seed-" + UUID.randomUUID();
		DocumentContext match = seededTable(sub);

		DocumentContext after = move(player(sub), match.read("$.matchId"), "play",
				playBody(match, TARGETED_EVENT, "{\"kind\":\"CHARACTER\",\"instanceId\":" + ENEMY_CHARACTER + "}"));

		// The Manual Tester has 5 HP - three damage hits it without defeating it.
		assertThat((List<Integer>) after.read("$.opponent.board[?(@.instanceId == " + ENEMY_CHARACTER + ")].damage"))
			.containsExactly(3);
		assertThat((Integer) after.read("$.opponent.hp")).isEqualTo(30);
	}

	@Test
	void missingRequiredTargetOrUnnecessaryTargetReturns400() throws Exception {
		String sub = "seed-" + UUID.randomUUID();
		DocumentContext match = seededTable(sub);
		String matchId = match.read("$.matchId");

		mockMvc.perform(movePost(matchId, "play", playBody(match, TARGETED_EVENT)).with(player(sub)))
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.message").isNotEmpty());
		mockMvc.perform(movePost(matchId, "play",
				playBody(match, UNTARGETED_EVENT, "{\"kind\":\"PLAYER\",\"side\":\"OPPONENT\"}")).with(player(sub)))
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.message").isNotEmpty());

		List<Integer> hand = current(player(sub), "pl").read("$.player.hand[*].instanceId");
		assertThat(hand).contains(TARGETED_EVENT, UNTARGETED_EVENT);
	}

	private static Map<String, Object> affordableCharacter(DocumentContext match) {
		int budget = match.read("$.player.budget.current");
		List<Map<String, Object>> hand = match.read("$.player.hand");
		return hand.stream()
			.filter(card -> "CHARACTER".equals(card.get("type")) && (Integer) card.get("cost") <= budget)
			.findFirst()
			.orElse(null);
	}

	@Test
	void unaffordableCardReturns400AndLeavesStateUnchanged() throws Exception {
		RequestPostProcessor player = newPlayer();
		DocumentContext match = start(player, "developers");
		// At the start the budget is 1 and the deck has at most 3 one-cost cards - there is always an unaffordable
		// card in hand.
		Map<String, Object> card = handCard(match, false);
		assertThat(card).isNotNull();
		int instanceId = (Integer) card.get("instanceId");

		mockMvc.perform(movePost(match.read("$.matchId"), "play", playBody(match, instanceId)).with(player))
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.message").isNotEmpty());

		List<Integer> hand = current(player, "pl").read("$.player.hand[*].instanceId");
		assertThat(hand).contains(instanceId);
	}

	@Test
	void attackWithUnknownCharacterReturns400() throws Exception {
		RequestPostProcessor player = newPlayer();
		DocumentContext match = start(player, "testers");
		String body = "{\"turn\":" + match.read("$.turn.number") + ",\"attackerId\":-1,\"targetId\":null}";

		mockMvc.perform(movePost(match.read("$.matchId"), "attack", body).with(player))
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.message").isNotEmpty());
	}

	@Test
	void wrongTurnReturns409AndLeavesStateUnchanged() throws Exception {
		RequestPostProcessor player = newPlayer();
		DocumentContext match = start(player, "developers");
		int turn = match.read("$.turn.number");

		mockMvc.perform(movePost(match.read("$.matchId"), "end-turn", "{\"turn\":" + (turn + 1) + "}").with(player))
			.andExpect(status().isConflict());

		DocumentContext after = current(player, "pl");
		assertThat((Integer) after.read("$.turn.number")).isEqualTo(turn);
		assertThat((String) after.read("$.turn.active")).isEqualTo("PLAYER");
	}

	@Test
	void foreignMatchIdReturns409() throws Exception {
		RequestPostProcessor player = newPlayer();
		DocumentContext match = start(player, "developers");
		String body = "{\"turn\":" + match.read("$.turn.number") + "}";

		mockMvc.perform(movePost(UUID.randomUUID().toString(), "end-turn", body).with(player))
			.andExpect(status().isConflict());
	}

	@Test
	void moveWithoutMatchReturns404() throws Exception {
		mockMvc.perform(movePost(UUID.randomUUID().toString(), "end-turn", "{\"turn\":1}").with(newPlayer()))
			.andExpect(status().isNotFound());
	}

	@Test
	void moveWithoutCsrfReturns403() throws Exception {
		RequestPostProcessor player = newPlayer();
		DocumentContext match = start(player, "developers");
		int turn = match.read("$.turn.number");

		mockMvc.perform(post("/api/matches/" + match.read("$.matchId") + "/end-turn").with(player)
				.contentType(MediaType.APPLICATION_JSON)
				.content("{\"turn\":" + turn + "}"))
			.andExpect(status().isForbidden());
		assertThat((Integer) current(player, "pl").read("$.turn.number")).isEqualTo(turn);
	}

	@Test
	void missingOrMalformedMoveBodyReturns400() throws Exception {
		RequestPostProcessor player = newPlayer();
		String matchId = start(player, "developers").read("$.matchId");

		mockMvc.perform(csrfPost("/api/matches/" + matchId + "/end-turn").with(player))
			.andExpect(status().isBadRequest());
		mockMvc.perform(movePost(matchId, "play", "{}").with(player))
			.andExpect(status().isBadRequest());
		mockMvc.perform(movePost(matchId, "play", "{\"turn\":1,\"instanceId\":1,"
				+ "\"target\":{\"kind\":\"CHARACTER\",\"side\":\"PLAYER\"}}").with(player))
			.andExpect(status().isBadRequest());
		mockMvc.perform(movePost(matchId, "attack", "{\"turn\":\"abc\"}").with(player))
			.andExpect(status().isBadRequest());
	}

	@Test
	void endTurnPlaysOpponentTurnAndReturnsToPlayer() throws Exception {
		RequestPostProcessor player = newPlayer();
		DocumentContext match = start(player, "developers");
		int turn = match.read("$.turn.number");

		DocumentContext after = endTurn(player, match);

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

	// The opponent draws on their turn - the log only says that they drew, and the view has neither their hand
	// nor deck.
	@Test
	void viewDoesNotRevealOpponentHandOrDraws() throws Exception {
		RequestPostProcessor player = newPlayer();
		DocumentContext after = endTurn(player, start(player, "developers"));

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
		String sub = "draw-" + UUID.randomUUID();
		DocumentContext started = start(player(sub), "developers");
		store.updateByPlayer("github:" + sub, entry -> entry.withMatch(withOpponentDrawEvent(entry.match())));
		DocumentContext afterDrawEvent = endTurn(player(sub), started);

		List<Map<String, Object>> drawEffects = afterDrawEvent
			.read("$.replay[*].actions[?(@.type == 'EFFECT' && @.kind == 'DRAW' && @.side == 'OPPONENT')]");
		assertThat(drawEffects).as("the computer plays its draw event").isNotEmpty();
		List<Map<String, Object>> drawsAfterEvent = afterDrawEvent
			.read("$.replay[*].actions[?(@.type == 'DRAW' && @.side == 'OPPONENT')]");
		assertThat(drawsAfterEvent).hasSizeGreaterThanOrEqualTo(3).allSatisfy(OPPONENT_DRAW_HIDDEN);
		List<Map<String, Object>> responseActions = afterDrawEvent.read("$.actions");
		assertThat(responseActions).isEmpty();
	}

	private static final java.util.function.Consumer<Map<String, Object>> OPPONENT_DRAW_HIDDEN = draw -> assertThat(draw)
		.containsOnlyKeys("type", "side", "instanceId", "durationMs")
		.containsEntry("instanceId", null);

	// The opponent's hand is only dev-stackoverflow (DRAW 2, cost 3), the boards are empty and its deck holds only
	// cards it cannot afford next to it (the shuffle depends on the shared random): its one move is that event.
	private Match withOpponentDrawEvent(Match m) {
		MatchSide p = m.player();
		MatchSide o = m.opponent();
		MatchSide player = new MatchSide(p.faction(), p.deck(), p.hand(), p.hp(), p.budgetCurrent(), p.budgetMax(),
				List.of(), p.graveyard(), List.of());
		List<CardInstance> deck = java.util.stream.IntStream.range(0, o.deck().size())
			.mapToObj(i -> instance(2000 + i, "dev-tech-lead"))
			.toList();
		MatchSide opponent = new MatchSide(o.faction(), deck, List.of(instance(950, "dev-stackoverflow")), o.hp(), 2, 2,
				List.of(), o.graveyard(), List.of());
		return new Match(m.id(), m.turnNumber(), m.activeSide(), player, opponent, m.status(), m.result(), m.log());
	}

	// Computer turn steps: lightweight states without a log, with a growing number of visible entries and no
	// opponent hand.
	@Test
	void endTurnReturnsReplayStepsWithGrowingLogSize() throws Exception {
		RequestPostProcessor player = newPlayer();
		DocumentContext after = endTurn(player, start(player, "developers"));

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
			@SuppressWarnings("unchecked")
			Map<String, Object> opponent = (Map<String, Object>) step.get("opponent");
			assertThat(opponent).containsKeys("handCount", "hp").containsEntry("maxHp", MatchRules.MAX_HP)
				.doesNotContainKeys("hand", "deck");
			@SuppressWarnings("unchecked")
			Map<String, Object> stepPlayer = (Map<String, Object>) step.get("player");
			assertThat(stepPlayer).containsKey("hp").containsEntry("maxHp", MatchRules.MAX_HP);
			// The full list of keys: the budget is under budget, the former field name is gone.
			assertThat(stepPlayer).containsOnlyKeys("faction", "hp", "maxHp", "budget", "deckCount", "hand", "board",
					"activeEvents", "graveyardCount", "lastEvent", "graveyard");
			assertThat(opponent).containsOnlyKeys("faction", "hp", "maxHp", "budget", "deckCount", "handCount",
					"board", "activeEvents", "graveyardCount", "lastEvent", "graveyard", "profile");
			@SuppressWarnings("unchecked")
			Map<String, Object> playerBudget = (Map<String, Object>) stepPlayer.get("budget");
			assertThat(playerBudget).containsOnlyKeys("current", "max");
			@SuppressWarnings("unchecked")
			Map<String, Object> opponentBudget = (Map<String, Object>) opponent.get("budget");
			assertThat(opponentBudget).containsOnlyKeys("current", "max");
		}
	}

	// Every computer turn step starts with a reason; the reason field is in every entry, true only for reasons.
	@Test
	void endTurnLogFlagsOneReasonPerComputerStep() throws Exception {
		RequestPostProcessor player = newPlayer();
		DocumentContext after = endTurn(player, start(player, "developers"));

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
		RequestPostProcessor player = newPlayer();
		DocumentContext match = start(player, "developers");
		while (affordableCharacter(match) == null) {
			match = endTurn(player, match);
		}
		int instanceId = (Integer) affordableCharacter(match).get("instanceId");

		DocumentContext played = move(player, match.read("$.matchId"), "play", playBody(match, instanceId));

		assertThat((List<?>) played.read("$.replay")).isEmpty();
		mockMvc.perform(get("/api/matches/current").with(player))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.replay").isArray())
			.andExpect(jsonPath("$.replay", hasSize(0)));
	}

	@Test
	void sameLogCanBeReadInBothLanguages() throws Exception {
		RequestPostProcessor player = newPlayer();
		endTurn(player, start(player, "developers"));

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

	// --- Turn time limit ---

	@Test
	void turnCarriesTimeLimitOnlyOnPlayersTurn() throws Exception {
		RequestPostProcessor player = newPlayer();
		DocumentContext match = endTurn(player, start(player, "developers"));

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
		String sub = "fx-" + UUID.randomUUID();
		DocumentContext started = start(player(sub), "developers");
		Instant now = clock.instant();

		DocumentContext after = endTurn(player(sub), started);

		if ("IN_PROGRESS".equals(after.read("$.status"))) {
			List<Integer> stepFxMs = after.read("$.replay[*].fxMs");
			long replayMs = stepFxMs.stream().mapToLong(Integer::longValue).sum();
			assertThat(store.findByPlayer("github:" + sub).orElseThrow().turnDeadline())
				.isEqualTo(now.plusMillis(replayMs).plus(MatchRules.TURN_LIMIT).plus(MatchRules.TURN_GRACE));
		}
	}

	// Every card played adds playing time; the response reports the bonus so far, and fxMs sums its actions.
	@Test
	void playAddsTheCardPlayBonusToTheTurn() throws Exception {
		String sub = "seed-" + UUID.randomUUID();
		DocumentContext match = seededTable(sub);
		assertThat((Integer) current(player(sub), "pl").read("$.turn.bonusSeconds")).isZero();

		DocumentContext played = move(player(sub), match.read("$.matchId"), "play", playBody(match, UNTARGETED_EVENT));

		assertThat((Integer) played.read("$.turn.bonusSeconds")).isEqualTo(7);
		assertThat((Integer) played.read("$.turn.timeLimitSeconds")).isEqualTo(45);
		List<Integer> durations = played.read("$.actions[*].durationMs");
		assertThat((Integer) played.read("$.fxMs")).isEqualTo(durations.stream().mapToInt(Integer::intValue).sum())
			.isGreaterThan(0);
		assertThat((Integer) current(player(sub), "pl").read("$.turn.bonusSeconds")).isEqualTo(7);
	}

	@Test
	void currentBeforeDeadlineReturnsUnchangedTurn() throws Exception {
		RequestPostProcessor player = newPlayer();
		DocumentContext started = start(player, "developers");
		clock.advance(Duration.ofSeconds(10));

		DocumentContext current = current(player, "pl");

		assertThat((Integer) current.read("$.turn.number")).isEqualTo(started.read("$.turn.number"));
		assertThat((String) current.read("$.turn.active")).isEqualTo("PLAYER");
		assertThat((List<?>) current.read("$.replay")).isEmpty();
	}

	@Test
	void currentAfterDeadlineReturnsComputerTurnReplay() throws Exception {
		RequestPostProcessor player = newPlayer();
		DocumentContext started = start(player, "developers");
		int turn = started.read("$.turn.number");
		clock.advance(Duration.ofMinutes(10));

		DocumentContext current = current(player, "pl");

		List<String> texts = current.read("$.log[*].text");
		assertThat(texts).contains("Kończysz turę", "Tura przeciwnika " + (turn + 1));
		assertThat((List<?>) current.read("$.replay")).hasSizeGreaterThanOrEqualTo(2);
		assertThat((String) current.read("$.replay[0].turn.active")).isEqualTo("OPPONENT");
		if ("IN_PROGRESS".equals(current.read("$.status"))) {
			assertThat((Integer) current.read("$.turn.number")).isEqualTo(turn + 2);
			assertThat((String) current.read("$.turn.active")).isEqualTo("PLAYER");
		}
	}

	@Test
	void moveAfterDeadlineReturns409AndTurnIsEnded() throws Exception {
		RequestPostProcessor player = newPlayer();
		DocumentContext started = start(player, "developers");
		int turn = started.read("$.turn.number");
		clock.advance(Duration.ofMinutes(10));

		mockMvc.perform(movePost(started.read("$.matchId"), "end-turn", "{\"turn\":" + turn + "}").with(player))
			.andExpect(status().isConflict());

		// The SPA reloads after the 409: the computer turn ended by the server is replayed once.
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
		String sub = "player-" + UUID.randomUUID();
		RequestPostProcessor player = player(sub);
		DocumentContext started = start(player, "developers");
		store.updateByPlayer("github:" + sub, entry -> entry.withMatch(withPlayerOvertimeAndOpponentAtOneHp(entry.match())));

		DocumentContext after = endTurn(player, started);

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

}
