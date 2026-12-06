package com.example.itcardbrawl.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oauth2Login;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import jakarta.servlet.http.Cookie;

import com.example.itcardbrawl.game.CardCatalog;
import com.example.itcardbrawl.game.DeckEntry;
import com.example.itcardbrawl.game.DeckService;
import com.example.itcardbrawl.game.Language;

import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import tools.jackson.databind.json.JsonMapper;

/**
 * The deck API on a real PostgreSQL (Testcontainers) with two players: seeding, the CRUD happy path, the ownership
 * boundary, the rules and limits, a stored deck the catalog no longer allows, CSRF, and parallel first requests.
 * Every test uses fresh players, so the tests sharing the database stay independent.
 */
@SpringBootTest
@AutoConfigureMockMvc
class DeckControllerTests {

	@Autowired
	private MockMvc mockMvc;

	@Autowired
	private ClientRegistrationRepository clientRegistrations;

	@Autowired
	private CardCatalog catalog;

	@Autowired
	private DeckService deckService;

	@Autowired
	private JdbcTemplate jdbc;

	@Autowired
	private JsonMapper json;

	/** A signed-in GitHub player. */
	private record Player(String name) {

		static Player fresh() {
			return new Player("player-" + UUID.randomUUID());
		}

		String key() {
			return "github:" + name;
		}

	}

	private RequestPostProcessor login(Player player) {
		return oauth2Login()
			.clientRegistration(clientRegistrations.findByRegistrationId("github"))
			.attributes(a -> {
				a.put("sub", player.name());
				a.put("name", player.name());
			});
	}

	// CSRF token as in the SPA (XSRF-TOKEN cookie -> X-XSRF-TOKEN header), as in InviteControllerTests.
	private MockHttpServletRequestBuilder withCsrf(MockHttpServletRequestBuilder request) throws Exception {
		Cookie xsrf = mockMvc.perform(get("/api/factions").with(login(Player.fresh())))
			.andExpect(status().isOk())
			.andReturn()
			.getResponse()
			.getCookie("XSRF-TOKEN");
		assertThat(xsrf).isNotNull();
		return request.cookie(xsrf).header("X-XSRF-TOKEN", xsrf.getValue()).contentType(MediaType.APPLICATION_JSON);
	}

	private DocumentContext list(Player player) throws Exception {
		return JsonPath.parse(mockMvc.perform(get("/api/decks").with(login(player))
				.header(HttpHeaders.ACCEPT_LANGUAGE, "en"))
			.andExpect(status().isOk())
			.andReturn().getResponse().getContentAsString());
	}

	private MockHttpServletRequestBuilder create(Player player, String name, String factionId, List<DeckEntry> cards)
			throws Exception {
		return withCsrf(post("/api/decks")).with(login(player)).content(body(name, factionId, cards));
	}

	private MockHttpServletRequestBuilder update(Player player, String id, String name, List<DeckEntry> cards)
			throws Exception {
		return withCsrf(put("/api/decks/" + id)).with(login(player)).content(body(name, null, cards));
	}

	private MockHttpServletRequestBuilder remove(Player player, String id) throws Exception {
		return withCsrf(delete("/api/decks/" + id)).with(login(player));
	}

	private String created(Player player, String name, List<DeckEntry> cards) throws Exception {
		String response = mockMvc.perform(create(player, name, "developers", cards))
			.andExpect(status().isCreated())
			.andReturn().getResponse().getContentAsString();
		return JsonPath.parse(response).read("$.id");
	}

	private String body(String name, String factionId, List<DeckEntry> cards) {
		Map<String, Object> body = new LinkedHashMap<>();
		body.put("name", name);
		if (factionId != null) {
			body.put("factionId", factionId);
		}
		body.put("cards", cards.stream().map(entry -> Map.of("cardId", entry.card(), "copies", entry.copies()))
			.toList());
		return json.writeValueAsString(body);
	}

	private List<DeckEntry> starter() {
		return catalog.deckEntries("developers");
	}

	// The starter deck with one card's entry replaced by another entry, or removed when the replacement is null.
	private List<DeckEntry> starterWith(String cardId, DeckEntry replacement) {
		List<DeckEntry> deck = new ArrayList<>();
		for (DeckEntry entry : starter()) {
			if (!entry.card().equals(cardId)) {
				deck.add(entry);
			}
			else if (replacement != null) {
				deck.add(replacement);
			}
		}
		return deck;
	}

	@Test
	void firstListSeedsTheStarterDecksOnce() throws Exception {
		Player a = Player.fresh();

		DocumentContext decks = list(a);
		assertThat(decks.<List<String>>read("$[*].name")).as("talie startowe nazwane jak frakcje")
			.containsExactly("Developers", "Testers");
		assertThat(decks.<List<String>>read("$[*].factionId")).containsExactly("developers", "testers");
		assertThat(decks.<List<Integer>>read("$[*].cardCount")).containsExactly(30, 30);
		assertThat(decks.<List<Boolean>>read("$[*].valid")).containsExactly(true, true);
		assertThat(list(a).<List<String>>read("$[*].id")).as("drugi odczyt nie dodaje talii")
			.isEqualTo(decks.<List<String>>read("$[*].id"));

		mockMvc.perform(remove(a, decks.read("$[0].id"))).andExpect(status().isNoContent());

		assertThat(list(a).<List<String>>read("$[*].name")).as("talie startowe nie wracają po usunięciu jednej")
			.containsExactly("Testers");
	}

	@Test
	void createReadUpdateDelete() throws Exception {
		Player a = Player.fresh();
		List<DeckEntry> cards = starterWith("neu-coffee", new DeckEntry("neu-daily-standup", 1));

		String response = mockMvc.perform(create(a, "  Moja talia  ", "developers", cards))
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.name").value("Moja talia"))
			.andExpect(jsonPath("$.factionId").value("developers"))
			.andExpect(jsonPath("$.valid").value(true))
			.andExpect(jsonPath("$.problems", empty()))
			.andExpect(jsonPath("$.cards", hasSize(20)))
			.andReturn().getResponse().getContentAsString();
		String id = JsonPath.parse(response).read("$.id");

		mockMvc.perform(get("/api/decks/" + id).with(login(a)))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.name").value("Moja talia"))
			.andExpect(jsonPath("$.cards[?(@.cardId == 'neu-daily-standup')].copies", contains(1)))
			.andExpect(jsonPath("$.cards[?(@.cardId == 'neu-coffee')]", empty()));
		DocumentContext decks = list(a);
		// The create seeded the starter decks, in the language of the create request (Polish by default).
		assertThat(decks.<List<String>>read("$[*].name")).as("nowa talia na liście obok startowych")
			.containsExactlyInAnyOrder("Moja talia", "Developerzy", "Testerzy");
		assertThat(decks.<String>read("$[0].id")).as("ostatnio zmieniona talia jest pierwsza").isEqualTo(id);

		mockMvc.perform(update(a, id, "Druga wersja", starter()))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.name").value("Druga wersja"))
			.andExpect(jsonPath("$.factionId").value("developers"));
		mockMvc.perform(get("/api/decks/" + id).with(login(a)))
			.andExpect(jsonPath("$.name").value("Druga wersja"))
			.andExpect(jsonPath("$.cards[?(@.cardId == 'neu-coffee')].copies", contains(1)))
			.andExpect(jsonPath("$.cards[?(@.cardId == 'neu-daily-standup')]", empty()));

		mockMvc.perform(remove(a, id)).andExpect(status().isNoContent());
		mockMvc.perform(get("/api/decks/" + id).with(login(a))).andExpect(status().isNotFound());
		assertThat(list(a).<List<String>>read("$[*].id")).as("usunięta talia znika z listy").doesNotContain(id);
	}

	@Test
	void anotherPlayersDeckDoesNotExist() throws Exception {
		Player a = Player.fresh();
		Player b = Player.fresh();
		String id = created(a, "Talia A", starter());
		list(b);

		mockMvc.perform(get("/api/decks/" + id).with(login(b)))
			.andExpect(status().isNotFound())
			.andExpect(jsonPath("$.code").value("DECK_NOT_FOUND"));
		mockMvc.perform(update(b, id, "Przejęta", starter()))
			.andExpect(status().isNotFound())
			.andExpect(jsonPath("$.code").value("DECK_NOT_FOUND"));
		mockMvc.perform(remove(b, id))
			.andExpect(status().isNotFound())
			.andExpect(jsonPath("$.code").value("DECK_NOT_FOUND"));
		mockMvc.perform(get("/api/decks/" + UUID.randomUUID()).with(login(a)))
			.andExpect(status().isNotFound())
			.andExpect(jsonPath("$.code").value("DECK_NOT_FOUND"));

		List<String> aIds = list(a).read("$[*].id");
		assertThat(list(b).<List<String>>read("$[*].id")).as("lista B nie zawiera talii A")
			.hasSize(2).doesNotContainAnyElementsOf(aIds);
		mockMvc.perform(get("/api/decks/" + id).with(login(a)))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.name").value("Talia A"));
	}

	@Test
	void contentBreakingTheRulesIsRejected() throws Exception {
		Player a = Player.fresh();
		expectRejected(a, starterWith("neu-coffee", null), "WRONG_SIZE", null);
		List<DeckEntry> thirtyOne = new ArrayList<>(starter());
		thirtyOne.add(new DeckEntry("neu-daily-standup", 1));
		expectRejected(a, thirtyOne, "WRONG_SIZE", null);
		List<DeckEntry> threeCopies = starterWith("neu-coffee", null);
		threeCopies.set(0, new DeckEntry(threeCopies.getFirst().card(), 3));
		expectRejected(a, threeCopies, "COPIES_OUT_OF_RANGE", threeCopies.getFirst().card());
		expectRejected(a, starterWith("neu-coffee", new DeckEntry("tst-intern", 1)), "FOREIGN_CARD", "tst-intern");
		expectRejected(a, starterWith("neu-coffee", new DeckEntry("ghost", 1)), "UNKNOWN_CARD", "ghost");

		mockMvc.perform(create(a, "Obca", "neutral", starter()))
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.problems[0].code").value("UNKNOWN_FACTION"));
		assertThat(list(a).<List<String>>read("$[*].name")).as("odrzucone talie nie zostały zapisane")
			.containsExactlyInAnyOrder("Developers", "Testers");
	}

	private void expectRejected(Player player, List<DeckEntry> cards, String problem, String cardId)
			throws Exception {
		mockMvc.perform(create(player, "Zła talia", "developers", cards))
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.code").value("DECK_REJECTED"))
			.andExpect(jsonPath("$.message").isNotEmpty())
			.andExpect(jsonPath("$.problems", hasSize(1)))
			.andExpect(jsonPath("$.problems[0].code").value(problem))
			.andExpect(jsonPath("$.problems[0].cardId").value(cardId));
	}

	@Test
	void blankTooLongOrInvisibleNameIsRejected() throws Exception {
		Player a = Player.fresh();
		// A zero-width space and a line break are invisible in a name.
		for (String name : List.of("   ", "x".repeat(DeckService.MAX_NAME_LENGTH + 1), Character.toString(0x200B),
				"Moja\ntalia")) {
			mockMvc.perform(create(a, name, "developers", starter()))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.code").value("DECK_NAME_INVALID"))
				.andExpect(jsonPath("$.problems", empty()));
		}
		String id = created(a, "x".repeat(DeckService.MAX_NAME_LENGTH), starter());
		mockMvc.perform(update(a, id, "", starter()))
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.code").value("DECK_NAME_INVALID"));
	}

	@Test
	void duplicateNameIsAConflictIgnoringCase() throws Exception {
		Player a = Player.fresh();
		created(a, "Moja talia", starter());

		mockMvc.perform(create(a, "MOJA TALIA", "developers", starter()))
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.code").value("DECK_NAME_TAKEN"));
		String seededId = list(a).read("$[?(@.name == 'Testerzy')].id", List.class).getFirst().toString();
		mockMvc.perform(update(a, seededId, "moja talia", catalog.deckEntries("testers")))
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.code").value("DECK_NAME_TAKEN"));
		mockMvc.perform(update(a, seededId, "TESTERZY", catalog.deckEntries("testers")))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.name").value("TESTERZY"));

		Player b = Player.fresh();
		created(b, "Moja talia", starter());
	}

	// The Kelvin sign upper-cases to itself but lower-cases to "k": the service's upper() pre-check lets the name
	// through, and the lower(name) unique index is what refuses it, still as a 409.
	@Test
	void nameOnlyTheUniqueIndexCatchesIsStillAConflict() throws Exception {
		Player a = Player.fresh();
		created(a, "k deck", starter());

		mockMvc.perform(create(a, Character.toString(0x212A) + " deck", "developers", starter()))
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.code").value("DECK_NAME_TAKEN"));
	}

	@Test
	void twentyFirstDeckIsAConflict() throws Exception {
		Player a = Player.fresh();
		for (int i = 3; i <= DeckService.MAX_DECKS; i++) {
			created(a, "Talia " + i, starter());
		}
		assertThat(list(a).<List<String>>read("$[*].id")).hasSize(DeckService.MAX_DECKS);

		mockMvc.perform(create(a, "Talia 21", "developers", starter()))
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.code").value("DECK_LIMIT"));
	}

	@Test
	void lastDeckCannotBeDeleted() throws Exception {
		Player a = Player.fresh();
		List<String> ids = list(a).read("$[*].id");
		mockMvc.perform(remove(a, ids.get(0))).andExpect(status().isNoContent());

		mockMvc.perform(remove(a, ids.get(1)))
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.code").value("LAST_DECK"));
		assertThat(list(a).<List<String>>read("$[*].id")).containsExactly(ids.get(1));
	}

	@Test
	void deckWithACardTheCatalogNoLongerHasIsInvalid() throws Exception {
		Player a = Player.fresh();
		String id = list(a).read("$[0].id");
		// As if the catalog had dropped a card after the deck was saved.
		jdbc.update("delete from deck_cards where deck_id = ?::uuid and card_id = 'neu-coffee'", id);
		jdbc.update("insert into deck_cards (deck_id, card_id, copies) values (?::uuid, 'neu-retired', 1)", id);

		DocumentContext decks = list(a);
		assertThat(decks.<List<Boolean>>read("$[?(@.id == '" + id + "')].valid")).as("talia z usuniętą kartą")
			.containsExactly(false);
		assertThat(decks.<List<Integer>>read("$[?(@.id == '" + id + "')].cardCount")).containsExactly(30);
		mockMvc.perform(get("/api/decks/" + id).with(login(a)))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.valid").value(false))
			.andExpect(jsonPath("$.problems", hasSize(1)))
			.andExpect(jsonPath("$.problems[0].code").value("UNKNOWN_CARD"))
			.andExpect(jsonPath("$.problems[0].cardId").value("neu-retired"))
			.andExpect(jsonPath("$.cards[-1].cardId").value("neu-retired"));

		mockMvc.perform(update(a, id, "Naprawiona", starter()))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.valid").value(true));
	}

	@Test
	void writesRequireCsrf() throws Exception {
		Player a = Player.fresh();
		String id = list(a).read("$[0].id");

		mockMvc.perform(post("/api/decks").with(login(a)).contentType(MediaType.APPLICATION_JSON)
				.content(body("Bez CSRF", "developers", starter())))
			.andExpect(status().isForbidden());
		mockMvc.perform(put("/api/decks/" + id).with(login(a)).contentType(MediaType.APPLICATION_JSON)
				.content(body("Bez CSRF", null, starter())))
			.andExpect(status().isForbidden());
		mockMvc.perform(delete("/api/decks/" + id).with(login(a)))
			.andExpect(status().isForbidden());
		assertThat(list(a).<List<String>>read("$[*].name")).containsExactlyInAnyOrder("Developers", "Testers");
	}

	@Test
	void signInIsRequired() throws Exception {
		mockMvc.perform(get("/api/decks")).andExpect(status().isUnauthorized());
	}

	@Test
	void poolIsTheFactionAndNeutralCardsLocalized() throws Exception {
		Player a = Player.fresh();
		mockMvc.perform(get("/api/decks/pool").param("factionId", "testers").with(login(a))
				.header(HttpHeaders.ACCEPT_LANGUAGE, "en"))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.factionId").value("testers"))
			.andExpect(jsonPath("$.maxCopies").value(2))
			.andExpect(jsonPath("$.deckSize").value(30))
			.andExpect(jsonPath("$.cards", hasSize(catalog.pool("testers").size())))
			.andExpect(jsonPath("$.cards[0].faction").value("testers"))
			.andExpect(jsonPath("$.cards[-1].faction").value("neutral"))
			.andExpect(jsonPath("$.cards[?(@.cardId == 'neu-coffee')].name",
					contains(catalog.card("neu-coffee").orElseThrow().name().en())));
		mockMvc.perform(get("/api/decks/pool").param("factionId", "neutral").with(login(a)))
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.problems[0].code").value("UNKNOWN_FACTION"));
	}

	@Test
	void parallelFirstListsSeedOnce() throws Exception {
		String playerKey = Player.fresh().key();
		CyclicBarrier start = new CyclicBarrier(2);
		ExecutorService executor = Executors.newFixedThreadPool(2);
		try {
			List<Future<List<DeckService.Summary>>> results = new ArrayList<>();
			for (int i = 0; i < 2; i++) {
				results.add(executor.submit(() -> {
					start.await(10, TimeUnit.SECONDS);
					return deckService.list(playerKey, Language.PL);
				}));
			}
			for (Future<List<DeckService.Summary>> result : results) {
				assertThat(result.get(30, TimeUnit.SECONDS)).as("każde wywołanie widzi dwie talie startowe")
					.extracting(DeckService.Summary::name).containsExactly("Developerzy", "Testerzy");
			}
		}
		finally {
			executor.shutdownNow();
		}
		assertThat(jdbc.queryForObject("select count(*) from decks where player_key = ?", Long.class, playerKey))
			.as("talie startowe zapisane raz").isEqualTo(2L);
	}

}
