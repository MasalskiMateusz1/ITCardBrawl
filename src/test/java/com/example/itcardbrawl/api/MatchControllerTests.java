package com.example.itcardbrawl.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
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
import java.util.UUID;

import jakarta.servlet.http.Cookie;

import com.example.itcardbrawl.game.BoardCharacter;
import com.example.itcardbrawl.game.Card;
import com.example.itcardbrawl.game.CardCatalog;
import com.example.itcardbrawl.game.CardInstance;
import com.example.itcardbrawl.game.ChosenDeck;
import com.example.itcardbrawl.game.DeckEntry;
import com.example.itcardbrawl.game.DeckService;
import com.example.itcardbrawl.game.Language;
import com.example.itcardbrawl.game.Match;
import com.example.itcardbrawl.game.MatchEngine;
import com.example.itcardbrawl.game.MatchRules;
import com.example.itcardbrawl.game.MatchService;
import com.example.itcardbrawl.game.MatchSide;
import com.example.itcardbrawl.game.MatchStore;
import com.example.itcardbrawl.game.Move;
import com.example.itcardbrawl.game.MutableClock;
import com.example.itcardbrawl.game.Participant;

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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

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
	private MatchEngine engine;

	@Autowired
	private MatchStore store;

	@Autowired
	private MutableClock clock;

	@Autowired
	private MatchService matchService;

	@Autowired
	private DeckService deckService;

	@Autowired
	private JdbcTemplate jdbc;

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

	// A start with the player's seeded starter deck of the faction.
	private MockHttpServletRequestBuilder startMatch(RequestPostProcessor player, String factionId) throws Exception {
		return startMatch(deckBody(deckId(player, factionId))).with(player);
	}

	private DocumentContext start(RequestPostProcessor player, String factionId) throws Exception {
		String json = mockMvc.perform(startMatch(player, factionId))
			.andExpect(status().isCreated())
			.andReturn().getResponse().getContentAsString();
		return JsonPath.parse(json);
	}

	// The id of the player's first deck of the faction (the first list seeds the starter decks).
	private String deckId(RequestPostProcessor player, String factionId) throws Exception {
		String json = mockMvc.perform(get("/api/decks").with(player))
			.andExpect(status().isOk())
			.andReturn().getResponse().getContentAsString();
		List<String> ids = JsonPath.parse(json).read("$[?(@.factionId == '" + factionId + "')].id");
		return ids.getFirst();
	}

	private static String deckBody(Object deckId) {
		return "{\"deckId\":\"" + deckId + "\"}";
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
	void factionsCarryKeywordsAndShowcase() throws Exception {
		mockMvc.perform(get("/api/factions").with(newPlayer()))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$[0].keywords",
					contains("Obrażenia po zagraniu", "Leczenie po zagraniu", "Ochrona", "Szarża")))
			.andExpect(jsonPath("$[1].keywords", contains("Obrażenia po zagraniu", "Ochrona", "Nadgodziny")))
			.andExpect(jsonPath("$[0].showcase[*].cardId", contains("dev-tech-lead", "dev-junior", "dev-force-push")))
			.andExpect(jsonPath("$[1].showcase[*].cardId", contains("tst-qa-lead", "tst-intern", "tst-edge-case")))
			.andExpect(jsonPath("$[0].showcase[0].name").value("Tech Lead"))
			.andExpect(jsonPath("$[0].showcase[0].type").value("CHARACTER"))
			.andExpect(jsonPath("$[0].showcase[0].cost").value(10))
			.andExpect(jsonPath("$[0].showcase[0].faction").value("developers"))
			.andExpect(jsonPath("$[0].showcase[0].attack").value(7))
			.andExpect(jsonPath("$[0].showcase[0].health").value(8))
			.andExpect(jsonPath("$[0].showcase[0].ability.keyword").value("ON_PLAY_DAMAGE"))
			.andExpect(jsonPath("$[0].showcase[0].ability.text").value("Po zagraniu: zadaj przeciwnikowi 4 obrażenia"))
			.andExpect(jsonPath("$[0].showcase[2].type").value("EVENT"))
			.andExpect(jsonPath("$[0].showcase[2].duration").value(0))
			.andExpect(jsonPath("$[0].showcase[2].effects", hasSize(1)))
			.andExpect(jsonPath("$[0].showcase[2].attack").value(nullValue()))
			.andExpect(jsonPath("$[0].showcase[0].instanceId").doesNotExist())
			.andExpect(jsonPath("$[0].showcase[0].text")
				.value(catalog.card("dev-tech-lead").orElseThrow().text().in(Language.PL)));
	}

	@Test
	void factionKeywordsAndShowcaseInEnglishWhenRequested() throws Exception {
		mockMvc.perform(get("/api/factions").with(newPlayer()).header(HttpHeaders.ACCEPT_LANGUAGE, "en"))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$[0].keywords", contains("Damage on play", "Heal on play", "Guard", "Rush")))
			.andExpect(jsonPath("$[1].keywords", contains("Damage on play", "Guard", "Overtime")))
			.andExpect(jsonPath("$[1].showcase[*].cardId", contains("tst-qa-lead", "tst-intern", "tst-edge-case")))
			.andExpect(jsonPath("$[1].showcase[1].name").value("QA Intern"))
			.andExpect(jsonPath("$[1].showcase[1].ability.text").value("On play: deal 1 damage to the opponent"))
			.andExpect(jsonPath("$[1].showcase[2].text")
				.value(catalog.card("tst-edge-case").orElseThrow().text().in(Language.EN)));
	}

	@Test
	void rulesComeFromMatchRules() throws Exception {
		mockMvc.perform(get("/api/rules").with(newPlayer()))
			.andExpect(status().isOk())
			.andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
			.andExpect(jsonPath("$.maxHp").value(MatchRules.MAX_HP))
			.andExpect(jsonPath("$.deckSize").value(MatchRules.DECK_SIZE))
			.andExpect(jsonPath("$.budgetCap").value(MatchRules.BUDGET_CAP))
			.andExpect(jsonPath("$.handLimit").value(MatchRules.HAND_LIMIT))
			.andExpect(jsonPath("$.boardLimit").value(MatchRules.BOARD_LIMIT))
			.andExpect(jsonPath("$.startingHand").value(MatchRules.STARTING_HAND))
			.andExpect(jsonPath("$.turnSeconds").value((int) MatchRules.TURN_LIMIT.toSeconds()))
			.andExpect(jsonPath("$.startingBudget").value(MatchRules.STARTING_BUDGET))
			.andExpect(jsonPath("$.budgetPerTurn").value(MatchRules.BUDGET_PER_TURN))
			.andExpect(jsonPath("$.drawPerTurn").value(MatchRules.DRAW_PER_TURN))
			.andExpect(jsonPath("$.secondPlayerBonus").value("Gumowa kaczka"))
			.andExpect(jsonPath("$.keywords[*].keyword",
					contains("GUARD", "RUSH", "OVERTIME", "ON_PLAY_DAMAGE", "HEAL")))
			.andExpect(jsonPath("$.keywords[*].name",
					contains("Ochrona", "Szarża", "Nadgodziny", "Obrażenia po zagraniu", "Leczenie po zagraniu")))
			.andExpect(jsonPath("$.keywords[0].description").value("Musi zostać zaatakowana jako pierwsza."))
			.andExpect(jsonPath("$.keywords[4].description")
				.value("Po zagraniu przywraca Ci podaną liczbę HP (najwyżej do %d).".formatted(MatchRules.MAX_HP)))
			.andExpect(jsonPath("$.exampleCard.cardId").value("tst-manual"))
			.andExpect(jsonPath("$.exampleCard.name").value("Tester manualny"))
			.andExpect(jsonPath("$.exampleCard.attack").value(2))
			.andExpect(jsonPath("$.exampleCard.health").value(5))
			.andExpect(jsonPath("$.exampleCard.ability.keyword").value("GUARD"));
	}

	@Test
	void rulesInEnglishWhenRequested() throws Exception {
		mockMvc.perform(get("/api/rules").with(newPlayer()).header(HttpHeaders.ACCEPT_LANGUAGE, "en"))
			.andExpect(status().isOk())
			.andExpect(header().stringValues(HttpHeaders.VARY, hasItem(HttpHeaders.ACCEPT_LANGUAGE)))
			.andExpect(jsonPath("$.maxHp").value(MatchRules.MAX_HP))
			.andExpect(jsonPath("$.secondPlayerBonus").value("Rubber duck"))
			.andExpect(jsonPath("$.keywords[*].name", contains("Guard", "Rush", "Overtime", "Damage on play",
					"Heal on play")))
			.andExpect(jsonPath("$.keywords[1].description").value("Attacks the turn it is played."))
			.andExpect(jsonPath("$.exampleCard.cardId").value("tst-manual"))
			.andExpect(jsonPath("$.exampleCard.name").value("Manual Tester"));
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
		String json = mockMvc.perform(startMatch(newPlayer(), "developers")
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
		mockMvc.perform(startMatch(newPlayer(), "developers"))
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
		assertThat(view).containsOnlyKeys("matchId", "version", "status", "turn", "player", "opponent", "result", "log",
				"replay", "actions", "fxMs", "mode", "rematch", "tutorial");
		assertThat((Object) match.read("$.rematch")).isNull();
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
		mockMvc.perform(startMatch(player, "developers"))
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
	void startDealsFromTheChosenDeck() throws Exception {
		String name = "player-" + UUID.randomUUID();
		String key = "github:" + name;
		List<DeckEntry> edited = MatchDecks.edited(catalog, "developers");
		UUID deckId = deckService.create(key, Language.PL, "Moja talia", "developers", edited).id();

		mockMvc.perform(startMatch(deckBody(deckId)).with(player(name)))
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.player.faction.id").value("developers"))
			.andExpect(jsonPath("$.opponent.faction.id").value("testers"));

		assertThat(MatchDecks.heldCardIds(store, key)).as("ręka i talia gracza to jego talia")
			.isEqualTo(MatchDecks.cardIds(edited))
			.contains(MatchDecks.SWAPPED_IN)
			.doesNotContain(MatchDecks.SWAPPED_OUT);
	}

	@Test
	void unknownDeckIsNotFound() throws Exception {
		mockMvc.perform(startMatch(deckBody(UUID.randomUUID())).with(newPlayer()))
			.andExpect(status().isNotFound())
			.andExpect(jsonPath("$.code").value("DECK_NOT_FOUND"));
	}

	@Test
	void anotherPlayersDeckIsNotFound() throws Exception {
		String othersDeck = deckId(newPlayer(), "developers");

		mockMvc.perform(startMatch(deckBody(othersDeck)).with(newPlayer()))
			.andExpect(status().isNotFound())
			.andExpect(jsonPath("$.code").value("DECK_NOT_FOUND"));
	}

	@Test
	void deckTheRulesNoLongerAllowIsRejected() throws Exception {
		RequestPostProcessor player = newPlayer();
		String id = deckId(player, "developers");
		jdbc.update("delete from deck_cards where deck_id = ?::uuid and card_id = 'neu-coffee'", id);
		jdbc.update("insert into deck_cards (deck_id, card_id, copies) values (?::uuid, 'neu-retired', 1)", id);

		mockMvc.perform(startMatch(deckBody(id)).with(player))
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.code").value("DECK_INVALID"))
			.andExpect(jsonPath("$.problems[0].code").value("UNKNOWN_CARD"));
		mockMvc.perform(get("/api/matches/current").with(player))
			.andExpect(status().isNotFound());
	}

	@Test
	void missingDeckIsNotFound() throws Exception {
		mockMvc.perform(startMatch("{}").with(newPlayer()))
			.andExpect(status().isNotFound())
			.andExpect(jsonPath("$.code").value("DECK_NOT_FOUND"));
	}

	@Test
	void malformedDeckIdIsRejected() throws Exception {
		mockMvc.perform(startMatch("{\"deckId\":\"not-a-uuid\"}").with(newPlayer()))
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
		mockMvc.perform(startMatch(deckBody(UUID.randomUUID())).with(player))
			.andExpect(status().isNotFound());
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
		mockMvc.perform(get("/api/rules"))
			.andExpect(status().isUnauthorized())
			.andExpect(header().doesNotExist("Location"));
		mockMvc.perform(startMatch(deckBody(UUID.randomUUID())))
			.andExpect(status().isUnauthorized())
			.andExpect(header().doesNotExist("Location"));
	}

	@Test
	void startWithoutCsrfReturns403() throws Exception {
		RequestPostProcessor player = newPlayer();
		mockMvc.perform(post("/api/matches").with(player)
				.contentType(MediaType.APPLICATION_JSON)
				.content(deckBody(UUID.randomUUID())))
			.andExpect(status().isForbidden());
		mockMvc.perform(get("/api/matches/current").with(player))
			.andExpect(status().isNotFound());
	}

	// Moves travel only over STOMP (MatchMessagingTests): the former REST move endpoints are gone. No handler takes a
	// POST there any more (the path only matches GET routes, hence 405).
	@Test
	void restMoveEndpointsAreGone() throws Exception {
		RequestPostProcessor player = newPlayer();
		DocumentContext match = start(player, "developers");
		int turn = match.read("$.turn.number");

		for (String move : List.of("play", "attack", "end-turn")) {
			mockMvc.perform(csrfPost("/api/matches/" + match.read("$.matchId") + "/" + move)
					.content("{\"turn\":" + turn + "}").with(player))
				.andExpect(status().isMethodNotAllowed());
		}
		assertThat((Integer) current(player, "pl").read("$.turn.number")).as("tura bez zmian").isEqualTo(turn);
	}

	// --- Event targets in the current view (board set up in the store, so as not to depend on randomness) ---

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

	// --- Turn time limit ---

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

	// --- Tutorial ---

	private MockHttpServletRequestBuilder startTutorial() throws Exception {
		return csrfPost("/api/matches/tutorial");
	}

	@Test
	void tutorialStartReturns201WithStagedBoard() throws Exception {
		String json = mockMvc.perform(startTutorial().with(newPlayer()))
			.andExpect(status().isCreated())
			.andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
			.andExpect(jsonPath("$.mode").value("TUTORIAL"))
			.andExpect(jsonPath("$.status").value("IN_PROGRESS"))
			.andExpect(jsonPath("$.tutorial").isNotEmpty())
			.andExpect(jsonPath("$.tutorial.step").value("BUDGET_AND_RUSH"))
			.andExpect(jsonPath("$.tutorial.highlights[*].kind", contains("BUDGET", "HAND_CARD")))
			.andExpect(jsonPath("$.tutorial.endTurnAllowed").value(false))
			.andExpect(jsonPath("$.tutorial.params.card").value("Junior Developer"))
			.andExpect(jsonPath("$.turn.active").value("PLAYER"))
			.andExpect(jsonPath("$.turn.number").value(7))
			.andExpect(jsonPath("$.turn.timeLimitSeconds").value(nullValue()))
			.andExpect(jsonPath("$.replay", hasSize(0)))
			.andExpect(jsonPath("$.player.faction.id").value("developers"))
			.andExpect(jsonPath("$.opponent.faction.id").value("testers"))
			.andExpect(jsonPath("$.player.hp").value(26))
			.andExpect(jsonPath("$.opponent.hp").value(24))
			.andExpect(jsonPath("$.player.budget.current").value(4))
			.andExpect(jsonPath("$.player.budget.max").value(4))
			.andExpect(jsonPath("$.player.board[*].cardId", contains("dev-fullstack")))
			.andExpect(jsonPath("$.player.hand[*].cardId", contains("dev-junior", "dev-force-push", "neu-coffee",
					"neu-rubber-duck", "dev-friday-hotfix")))
			.andExpect(jsonPath("$.opponent.board[*].cardId", contains("tst-manual", "tst-automation")))
			.andExpect(jsonPath("$.opponent.handCount").value(4))
			.andReturn().getResponse().getContentAsString();

		// The first step allows only the RUSH character: the other affordable cards are not playable.
		List<Boolean> playable = JsonPath.parse(json).read("$.player.hand[*].playable");
		assertThat(playable).as("grywalny jest tylko Junior").containsExactly(true, false, false, false, false);
		List<Boolean> canAttack = JsonPath.parse(json).read("$.player.board[*].canAttack");
		assertThat(canAttack).as("w pierwszym kroku nikt nie atakuje").containsExactly(false);
	}

	@Test
	void tutorialReplacesComputerMatchAndBecomesCurrent() throws Exception {
		RequestPostProcessor player = newPlayer();
		DocumentContext computer = start(player, "testers");
		assertThat((Object) computer.read("$.tutorial")).as("partia z komputerem nie ma samouczka").isNull();
		String computerId = computer.read("$.matchId");

		String json = mockMvc.perform(startTutorial().with(player))
			.andExpect(status().isCreated())
			.andReturn().getResponse().getContentAsString();
		String tutorialId = JsonPath.parse(json).read("$.matchId");

		assertThat(tutorialId).isNotEqualTo(computerId);
		mockMvc.perform(get("/api/matches/current").with(player))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.matchId").value(tutorialId))
			.andExpect(jsonPath("$.mode").value("TUTORIAL"))
			.andExpect(jsonPath("$.tutorial").isNotEmpty())
			.andExpect(jsonPath("$.player.faction.id").value("developers"));
	}

	@Test
	void tutorialWhileInPvpReturns409() throws Exception {
		String name = "player-" + UUID.randomUUID();
		String key = "github:" + name;
		String matchId = matchService.startPvp(new Participant.Human(key, "Ala", null),
				ChosenDeck.starter(catalog, "developers"),
				new Participant.Human("github:guest-" + UUID.randomUUID(), "Ola", null),
				ChosenDeck.starter(catalog, "testers")).match().id().toString();

		mockMvc.perform(startTutorial().with(player(name)))
			.andExpect(status().isConflict());
		mockMvc.perform(get("/api/matches/current").with(player(name)))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.matchId").value(matchId))
			.andExpect(jsonPath("$.mode").value("PVP"))
			.andExpect(jsonPath("$.tutorial").value(nullValue()));
	}

	@Test
	void tutorialWithoutSignInReturns401() throws Exception {
		mockMvc.perform(startTutorial())
			.andExpect(status().isUnauthorized())
			.andExpect(header().doesNotExist("Location"));
	}

}
