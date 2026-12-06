package com.example.itcardbrawl.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oauth2Login;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

import jakarta.servlet.http.Cookie;

import com.example.itcardbrawl.game.CardCatalog;
import com.example.itcardbrawl.game.ChosenDeck;
import com.example.itcardbrawl.game.DeckEntry;
import com.example.itcardbrawl.game.DeckService;
import com.example.itcardbrawl.game.InviteService;
import com.example.itcardbrawl.game.Language;
import com.example.itcardbrawl.game.MatchStore;
import com.example.itcardbrawl.game.MutableClock;
import com.example.itcardbrawl.game.TurnDeadlineSweeper;

import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/** The invite lifecycle over REST with two players; the host's push is captured instead of going to the broker. */
@SpringBootTest
@AutoConfigureMockMvc
class InviteControllerTests {

	@Autowired
	private MockMvc mockMvc;

	@Autowired
	private ClientRegistrationRepository clientRegistrations;

	@Autowired
	private MutableClock clock;

	@Autowired
	private com.example.itcardbrawl.game.MatchService matches;

	@Autowired
	private TurnDeadlineSweeper sweeper;

	@Autowired
	private RecordingPublisher publisher;

	@Autowired
	private CardCatalog catalog;

	@Autowired
	private DeckService decks;

	@Autowired
	private MatchStore store;

	@Autowired
	private JdbcTemplate jdbc;

	@TestConfiguration
	static class Config {

		// A fixed clock moved forward by hand; it only ever advances, so the tests sharing the context stay independent.
		@Bean
		@Primary
		MutableClock testClock() {
			return new MutableClock(Instant.parse("2026-01-01T12:00:00Z"));
		}

		@Bean
		@Primary
		RecordingPublisher recordingPublisher() {
			return new RecordingPublisher();
		}

	}

	/** Keeps every push and error instead of sending it. */
	static class RecordingPublisher implements MatchPublisher {

		final List<Pushed> pushes = Collections.synchronizedList(new ArrayList<>());

		@Override
		public void publish(String playerKey, MatchPush push) {
			pushes.add(new Pushed(playerKey, push));
		}

		@Override
		public void error(String playerKey, MatchError error) {
		}

		List<MatchPush> to(String playerKey) {
			synchronized (pushes) {
				return pushes.stream().filter(pushed -> pushed.playerKey().equals(playerKey)).map(Pushed::push)
					.toList();
			}
		}

	}

	record Pushed(String playerKey, MatchPush push) {
	}

	/** A signed-in GitHub player with a display name and an avatar. */
	private record Player(String name, String displayName) {

		static Player fresh(String displayName) {
			return new Player("player-" + UUID.randomUUID(), displayName);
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
				a.put("name", player.displayName());
				a.put("avatar_url", "https://example.com/" + player.name() + ".png");
			});
	}

	// CSRF token as in the SPA (XSRF-TOKEN cookie -> X-XSRF-TOKEN header), as in MatchControllerTests.
	private MockHttpServletRequestBuilder withCsrf(MockHttpServletRequestBuilder request) throws Exception {
		Cookie xsrf = mockMvc.perform(get("/api/factions").with(login(Player.fresh("csrf"))))
			.andExpect(status().isOk())
			.andReturn()
			.getResponse()
			.getCookie("XSRF-TOKEN");
		assertThat(xsrf).isNotNull();
		return request.cookie(xsrf).header("X-XSRF-TOKEN", xsrf.getValue()).contentType(MediaType.APPLICATION_JSON);
	}

	private MockHttpServletRequestBuilder createInvite(Player host, String factionId) throws Exception {
		return createInviteWith(host, starterDeck(host, factionId));
	}

	private MockHttpServletRequestBuilder createInviteWith(Player host, Object deckId) throws Exception {
		return withCsrf(post("/api/invites")).content(deckBody(deckId)).with(login(host));
	}

	private MockHttpServletRequestBuilder join(Player guest, String code, String factionId) throws Exception {
		return joinWith(guest, code, starterDeck(guest, factionId));
	}

	private MockHttpServletRequestBuilder joinWith(Player guest, String code, Object deckId) throws Exception {
		return withCsrf(post("/api/invites/" + code + "/join")).content(deckBody(deckId)).with(login(guest));
	}

	private String invite(Player host, String factionId) throws Exception {
		String json = mockMvc.perform(createInvite(host, factionId))
			.andExpect(status().isCreated())
			.andReturn().getResponse().getContentAsString();
		return JsonPath.parse(json).read("$.code");
	}

	private static String deckBody(Object deckId) {
		return "{\"deckId\":\"" + deckId + "\"}";
	}

	// The player's seeded starter deck of the faction (the first list seeds it, with Polish names).
	private UUID starterDeck(Player player, String factionId) {
		return decks.list(player.key(), Language.PL).stream()
			.filter(deck -> deck.factionId().equals(factionId))
			.findFirst().orElseThrow().id();
	}

	// A new deck of the player: the faction's starter with one card swapped (MatchDecks.edited).
	private UUID editedDeck(Player player, String factionId, String name) {
		return decks.create(player.key(), Language.PL, name, factionId, MatchDecks.edited(catalog, factionId)).id();
	}

	// The player's developers starter deck, changed in the database so the deck rules no longer allow it.
	private UUID invalidDeck(Player player) {
		UUID id = starterDeck(player, "developers");
		jdbc.update("delete from deck_cards where deck_id = ? and card_id = 'neu-coffee'", id);
		jdbc.update("insert into deck_cards (deck_id, card_id, copies) values (?, 'neu-retired', 1)", id);
		return id;
	}

	private String table(Player host, Player guest, boolean finish) throws Exception {
		String joined = mockMvc.perform(join(guest, invite(host, "developers"), "testers"))
			.andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
		String id = JsonPath.parse(joined).read("$.matchId");
		if (finish) {
			matches.resign(host.key(), UUID.fromString(id)).orElseThrow();
		}
		return "/api/matches/" + id + "/rematch";
	}

	private MockHttpServletRequestBuilder offer(String path, Player caller, String factionId) throws Exception {
		return offerWith(path, caller, starterDeck(caller, factionId));
	}

	private MockHttpServletRequestBuilder offerWith(String path, Player caller, Object deckId) throws Exception {
		return withCsrf(post(path)).with(login(caller)).content(deckBody(deckId));
	}

	@Test
	void rematchDealsFromTheDecksBothPlayersChose() throws Exception {
		Player a = Player.fresh("Ala");
		Player b = Player.fresh("Bartek");
		String path = table(a, b, true);
		UUID aDeck = editedDeck(a, "developers", "Talia Ali");
		UUID bDeck = editedDeck(b, "testers", "Talia Bartka");

		mockMvc.perform(offerWith(path, a, aDeck)).andExpect(status().isCreated());
		DocumentContext waiting = current(b);
		assertThat(waiting.<String>read("$.rematch.factionId")).isEqualTo("developers");
		assertThat(waiting.<String>read("$.rematch.deckName")).isEqualTo("Talia Ali");
		mockMvc.perform(offerWith(path + "/accept", b, bDeck)).andExpect(status().isCreated());

		assertThat(MatchDecks.heldCardIds(store, a.key())).as("rewanż: talia Ali")
			.isEqualTo(MatchDecks.cardIds(MatchDecks.edited(catalog, "developers")));
		assertThat(MatchDecks.heldCardIds(store, b.key())).as("rewanż: talia Bartka")
			.isEqualTo(MatchDecks.cardIds(MatchDecks.edited(catalog, "testers")));
	}

	@Test
	void rematchRejectsAForeignOrInvalidDeck() throws Exception {
		Player a = Player.fresh("Ala");
		Player b = Player.fresh("Bartek");
		String path = table(a, b, true);
		UUID invalid = invalidDeck(a);

		mockMvc.perform(offerWith(path, a, starterDeck(b, "developers")))
			.andExpect(status().isNotFound())
			.andExpect(jsonPath("$.code").value("DECK_NOT_FOUND"));
		mockMvc.perform(offerWith(path, a, invalid))
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.code").value("DECK_INVALID"));
		assertThat((Object) current(b).read("$.rematch")).as("odrzucona oferta nie powstaje").isNull();

		mockMvc.perform(offer(path, b, "testers")).andExpect(status().isCreated());
		mockMvc.perform(offerWith(path + "/accept", a, UUID.randomUUID()))
			.andExpect(status().isNotFound())
			.andExpect(jsonPath("$.code").value("DECK_NOT_FOUND"));
		mockMvc.perform(offerWith(path + "/accept", a, invalid))
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.code").value("DECK_INVALID"));
		assertThat(current(a).<Boolean>read("$.rematch.byMe")).as("oferta Bartka czeka dalej").isFalse();
	}

	@org.junit.jupiter.params.ParameterizedTest
	@org.junit.jupiter.params.provider.ValueSource(strings = { "", "/accept" })
	void secondPlayerStartsOneRematchForBoth(String acceptPath) throws Exception {
		Player a = Player.fresh("Ala");
		Player b = Player.fresh("Bartek");
		String path = table(a, b, true);
		mockMvc.perform(offer(path, b, "testers")).andExpect(status().isCreated())
			.andExpect(jsonPath("$.rematch.byMe").value(true));
		assertThat(current(a).<Boolean>read("$.rematch.byMe")).isFalse();
		mockMvc.perform(offer(path + "/accept", b, "developers")).andExpect(status().isNotFound());
		String response = mockMvc.perform(offer(path + acceptPath, a, "developers"))
			.andExpect(status().isCreated()).andExpect(jsonPath("$.player.faction.id").value("developers"))
			.andReturn().getResponse().getContentAsString();
		String next = JsonPath.parse(response).read("$.matchId");
		assertThat(path).doesNotContain(next);
		assertThat(current(a).<String>read("$.matchId")).isEqualTo(next);
		assertThat(current(b).<String>read("$.matchId")).isEqualTo(next);
		MatchPush push = publisher.to(b.key()).getLast();
		assertThat(push.requestId()).isNull();
		assertThat(push.view().matchId().toString()).isEqualTo(next);
		assertThat(push.view().player().faction().id()).isEqualTo("testers");
	}

	@org.junit.jupiter.params.ParameterizedTest
	@org.junit.jupiter.params.provider.ValueSource(booleans = { true, false })
	void eitherPlayerCanEndOffer(boolean withdraw) throws Exception {
		Player a = Player.fresh("Ala");
		Player b = Player.fresh("Bartek");
		String path = table(a, b, true);
		mockMvc.perform(offer(path, a, "developers")).andExpect(status().isCreated());
		mockMvc.perform(withCsrf(delete(path)).with(login(withdraw ? a : b))).andExpect(status().isNoContent());
		MatchPush push = publisher.to((withdraw ? b : a).key()).getLast();
		assertThat(push.view().rematch().reason().name()).isEqualTo(withdraw ? "WITHDRAWN" : "LEFT");
		assertThat(push.requestId()).isNull();
	}

	@Test
	void leavingBeforeAnOfferClosesRematchesForBothMembers() throws Exception {
		Player a = Player.fresh("Ala");
		Player b = Player.fresh("Bartek");
		String path = table(a, b, true);
		mockMvc.perform(withCsrf(delete(path).param("leaving", "true")).with(login(b)))
				.andExpect(status().isNoContent());
		assertThat(publisher.to(a.key()).getLast().view().rematch().reason().name()).isEqualTo("LEFT");
		assertThat(current(a).<Boolean>read("$.rematch.byMe")).isTrue();
		mockMvc.perform(offer(path, a, "developers")).andExpect(status().isConflict());
		mockMvc.perform(offer(path + "/accept", b, "testers")).andExpect(status().isConflict());
	}

	@Test
	void expiryAndDepartureReachTheWaitingPlayer() throws Exception {
		Player a = Player.fresh("Ala");
		Player b = Player.fresh("Bartek");
		String path = table(a, b, true);
		mockMvc.perform(offer(path, a, "developers")).andExpect(status().isCreated());
		clock.advance(Duration.ofMinutes(15));
		sweeper.sweep();
		assertThat(publisher.to(a.key()).getLast().view().rematch().state().name()).isEqualTo("EXPIRED");
		assertThat(publisher.to(b.key()).getLast().view().rematch().reason().name()).isEqualTo("EXPIRED");
		mockMvc.perform(offer(path + "/accept", b, "testers")).andExpect(status().isNotFound());
		mockMvc.perform(offer(path, a, "developers")).andExpect(status().isCreated());
		matches.start(b.key(), ChosenDeck.starter(catalog, "testers"));
		assertThat(publisher.to(a.key()).getLast().view().rematch().reason().name()).isEqualTo("LEFT");
	}

	@Test
	void rematchRequiresMembershipAndFinishedTable() throws Exception {
		Player a = Player.fresh("Ala");
		String path = table(a, Player.fresh("Bartek"), false);
		mockMvc.perform(offer(path, Player.fresh("Celina"), "testers")).andExpect(status().isNotFound());
		mockMvc.perform(offer(path, a, "testers")).andExpect(status().isConflict());
	}

	@Test
	void concurrentOffersRendezvousInOneNewMatch() throws Exception {
		Player a = Player.fresh("Ala");
		Player b = Player.fresh("Bartek");
		String path = table(a, b, true);
		var first = offer(path, a, "developers");
		var second = offer(path, b, "testers");
		var ready = new java.util.concurrent.CyclicBarrier(2);
		try (var pool = java.util.concurrent.Executors.newFixedThreadPool(2)) {
			var responses = java.util.stream.Stream.of(first, second).map(request -> pool.submit(() -> {
				ready.await(5, java.util.concurrent.TimeUnit.SECONDS);
				return mockMvc.perform(request).andExpect(status().isCreated())
					.andReturn().getResponse().getContentAsString();
			})).toList();
			List<String> ids = new ArrayList<>();
			for (var response : responses) {
				ids.add(JsonPath.parse(response.get(10, java.util.concurrent.TimeUnit.SECONDS)).read("$.matchId"));
			}
			String next = current(a).read("$.matchId");
			assertThat(current(b).<String>read("$.matchId")).isEqualTo(next);
			assertThat(ids).containsExactlyInAnyOrder(path.split("/")[3], next);
			assertThat(path).doesNotContain(next);
		}
	}

	private DocumentContext current(Player player) throws Exception {
		return JsonPath.parse(mockMvc.perform(get("/api/matches/current").with(login(player)))
			.andExpect(status().isOk())
			.andReturn().getResponse().getContentAsString());
	}

	@Test
	void createLookUpAndJoinStartOneMatchForBothPlayers() throws Exception {
		Player host = Player.fresh("Ala");
		Player guest = Player.fresh("Bartek");

		String created = mockMvc.perform(createInvite(host, "developers").header(HttpHeaders.ACCEPT_LANGUAGE, "en"))
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.expiresAt").value(clock.instant().plus(Duration.ofMinutes(15)).toString()))
			.andExpect(jsonPath("$.factionId").value("developers"))
			.andReturn().getResponse().getContentAsString();
		String code = JsonPath.parse(created).read("$.code");
		assertThat(code).as("kod z jednoznacznego alfabetu").hasSize(InviteService.CODE_LENGTH)
			.matches("[A-HJ-NP-Z2-9]+");
		mockMvc.perform(get("/api/invites/current").with(login(host)))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.code").value(code))
			.andExpect(jsonPath("$.factionId").value("developers"));
		mockMvc.perform(get("/api/invites/" + code.toLowerCase()).with(login(guest)))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.hostName").value("Ala"))
			.andExpect(jsonPath("$.hostAvatarUrl").value("https://example.com/" + host.name() + ".png"))
			.andExpect(jsonPath("$.hostFactionId").value("developers"));

		String joined = mockMvc.perform(join(guest, code, "testers"))
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.mode").value("PVP"))
			.andExpect(jsonPath("$.player.faction.id").value("testers"))
			.andExpect(jsonPath("$.player.faction.name").value("Testerzy"))
			.andExpect(jsonPath("$.opponent.faction.id").value("developers"))
			.andExpect(jsonPath("$.opponent.profile.displayName").value("Ala"))
			.andReturn().getResponse().getContentAsString();
		String matchId = JsonPath.parse(joined).read("$.matchId");

		// The host is told with a push that answers no move of theirs, in the language of their last request.
		List<MatchPush> hostPushes = publisher.to(host.key());
		assertThat(hostPushes).hasSize(1);
		MatchPush hostPush = hostPushes.getFirst();
		assertThat(hostPush.requestId()).isNull();
		assertThat(hostPush.view().matchId().toString()).isEqualTo(matchId);
		assertThat(hostPush.view().player().faction().id()).isEqualTo("developers");
		assertThat(hostPush.view().player().faction().name()).as("ostatni jezyk gospodarza (en)")
			.isEqualTo("Developers");
		assertThat(hostPush.view().opponent().profile().displayName()).isEqualTo("Bartek");
		assertThat(publisher.to(guest.key())).as("gosc dostaje widok w odpowiedzi, bez pusha").isEmpty();

		DocumentContext hostView = current(host);
		DocumentContext guestView = current(guest);
		assertThat((String) hostView.read("$.matchId")).isEqualTo(matchId);
		assertThat((String) guestView.read("$.matchId")).isEqualTo(matchId);
		assertThat((String) hostView.read("$.player.faction.id")).isEqualTo("developers");
		assertThat((String) guestView.read("$.player.faction.id")).isEqualTo("testers");
		List<Integer> hostHand = hostView.read("$.player.hand[*].instanceId");
		List<Integer> guestHand = guestView.read("$.player.hand[*].instanceId");
		assertThat(hostHand).isNotEmpty().doesNotContainAnyElementsOf(guestHand);
		assertThat((Integer) hostView.read("$.opponent.handCount")).isEqualTo(guestHand.size());

		// The code is single-use.
		mockMvc.perform(get("/api/invites/" + code).with(login(guest))).andExpect(status().isNotFound());
		mockMvc.perform(get("/api/invites/current").with(login(host))).andExpect(status().isNotFound());
	}

	@Test
	void joiningYourOwnCodeIsRejected() throws Exception {
		Player host = Player.fresh("Ala");
		String code = invite(host, "developers");

		// 422: the SPA tells "your own code" apart from the other errors.
		mockMvc.perform(join(host, code, "testers")).andExpect(status().is(422));
		mockMvc.perform(get("/api/invites/" + code).with(login(host))).andExpect(status().isOk());
	}

	@Test
	void bothPlayersDrawFromTheDecksTheyChose() throws Exception {
		Player host = Player.fresh("Ala");
		Player guest = Player.fresh("Bartek");
		UUID hostDeck = editedDeck(host, "developers", "Talia Ali");
		UUID guestDeck = editedDeck(guest, "testers", "Talia Bartka");

		String created = mockMvc.perform(createInviteWith(host, hostDeck))
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.factionId").value("developers"))
			.andExpect(jsonPath("$.deckName").value("Talia Ali"))
			.andReturn().getResponse().getContentAsString();
		String code = JsonPath.parse(created).read("$.code");
		mockMvc.perform(get("/api/invites/" + code).with(login(guest)))
			.andExpect(jsonPath("$.hostFactionId").value("developers"))
			.andExpect(jsonPath("$.hostDeckName").value("Talia Ali"));
		mockMvc.perform(joinWith(guest, code, guestDeck)).andExpect(status().isCreated());

		assertThat(MatchDecks.heldCardIds(store, host.key())).as("talia gospodarza")
			.isEqualTo(MatchDecks.cardIds(MatchDecks.edited(catalog, "developers")));
		assertThat(MatchDecks.heldCardIds(store, guest.key())).as("talia gościa")
			.isEqualTo(MatchDecks.cardIds(MatchDecks.edited(catalog, "testers")));
	}

	@Test
	void inviteKeepsTheHostsDeckAsItWasWhenCreated() throws Exception {
		Player host = Player.fresh("Ala");
		UUID hostDeck = editedDeck(host, "developers", "Talia Ali");
		String code = JsonPath.parse(mockMvc.perform(createInviteWith(host, hostDeck))
			.andExpect(status().isCreated())
			.andReturn().getResponse().getContentAsString()).read("$.code");

		List<DeckEntry> starter = catalog.deckEntries("developers");
		decks.update(host.key(), hostDeck, "Zmieniona", starter);
		mockMvc.perform(get("/api/invites/current").with(login(host)))
			.andExpect(jsonPath("$.deckName").value("Talia Ali"));
		decks.delete(host.key(), hostDeck);
		mockMvc.perform(join(Player.fresh("Bartek"), code, "testers")).andExpect(status().isCreated());

		assertThat(MatchDecks.heldCardIds(store, host.key())).as("migawka talii z chwili zaproszenia")
			.isEqualTo(MatchDecks.cardIds(MatchDecks.edited(catalog, "developers")))
			.isNotEqualTo(MatchDecks.cardIds(starter));
	}

	@Test
	void foreignOrInvalidDeckIsRejected() throws Exception {
		Player host = Player.fresh("Ala");
		Player other = Player.fresh("Obcy");

		mockMvc.perform(createInviteWith(host, starterDeck(other, "developers")))
			.andExpect(status().isNotFound())
			.andExpect(jsonPath("$.code").value("DECK_NOT_FOUND"));
		mockMvc.perform(createInviteWith(host, invalidDeck(host)))
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.code").value("DECK_INVALID"));
		mockMvc.perform(get("/api/invites/current").with(login(host))).andExpect(status().isNotFound());

		String code = invite(host, "testers");
		Player guest = Player.fresh("Bartek");
		mockMvc.perform(joinWith(guest, code, starterDeck(other, "testers")))
			.andExpect(status().isNotFound())
			.andExpect(jsonPath("$.code").value("DECK_NOT_FOUND"));
		mockMvc.perform(joinWith(guest, code, invalidDeck(guest)))
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.code").value("DECK_INVALID"));
		mockMvc.perform(get("/api/invites/" + code).with(login(host))).andExpect(status().isOk());
	}

	@Test
	void inviteExpiresAfterFifteenMinutes() throws Exception {
		Player host = Player.fresh("Ala");
		String code = invite(host, "developers");

		clock.advance(Duration.ofMinutes(15));
		sweeper.sweep();

		mockMvc.perform(get("/api/invites/" + code).with(login(host))).andExpect(status().isNotFound());
		mockMvc.perform(join(Player.fresh("Bartek"), code, "testers")).andExpect(status().isNotFound());
		mockMvc.perform(get("/api/invites/current").with(login(host))).andExpect(status().isNotFound());
	}

	@Test
	void cancelledInviteCannotBeJoined() throws Exception {
		Player host = Player.fresh("Ala");
		String code = invite(host, "developers");

		mockMvc.perform(withCsrf(delete("/api/invites/" + code)).with(login(Player.fresh("Obcy"))))
			.andExpect(status().isNotFound());
		mockMvc.perform(withCsrf(delete("/api/invites/" + code)).with(login(host)))
			.andExpect(status().isNoContent());

		mockMvc.perform(join(Player.fresh("Bartek"), code, "testers")).andExpect(status().isNotFound());
	}

	@Test
	void secondInviteReturnsTheLiveOneUnchanged() throws Exception {
		Player host = Player.fresh("Ala");
		String code = invite(host, "developers");

		mockMvc.perform(createInvite(host, "testers"))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.code").value(code))
			.andExpect(jsonPath("$.factionId").value("developers"));
		mockMvc.perform(get("/api/invites/current").with(login(host)))
			.andExpect(jsonPath("$.factionId").value("developers"));
		mockMvc.perform(get("/api/invites/" + code).with(login(host)))
			.andExpect(jsonPath("$.hostFactionId").value("developers"));
	}

	@Test
	void playersInAPvpMatchInProgressCannotStartAnotherMatch() throws Exception {
		Player host = Player.fresh("Ala");
		Player guest = Player.fresh("Bartek");
		mockMvc.perform(join(guest, invite(host, "developers"), "testers")).andExpect(status().isCreated());

		Player third = Player.fresh("Celina");
		mockMvc.perform(join(guest, invite(third, "testers"), "developers"))
			.andExpect(status().isConflict());
		mockMvc.perform(createInvite(host, "developers")).andExpect(status().isConflict());
		mockMvc.perform(withCsrf(post("/api/matches")).content(deckBody(starterDeck(host, "developers")))
				.with(login(host)))
			.andExpect(status().isConflict());
		// The third player's invite still works for someone free.
		mockMvc.perform(get("/api/invites/current").with(login(third))).andExpect(status().isOk());
	}

	@Test
	void guestMayJoinWithTheHostsFaction() throws Exception {
		Player host = Player.fresh("Ala");
		Player guest = Player.fresh("Bartek");

		mockMvc.perform(join(guest, invite(host, "developers"), "developers"))
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.player.faction.id").value("developers"))
			.andExpect(jsonPath("$.opponent.faction.id").value("developers"));

		assertThat((String) current(host).read("$.player.faction.id")).as("gospodarz gra swoja frakcja")
			.isEqualTo("developers");
	}

	@Test
	void joiningReplacesAComputerMatch() throws Exception {
		Player host = Player.fresh("Ala");
		Player guest = Player.fresh("Bartek");
		mockMvc.perform(withCsrf(post("/api/matches")).content(deckBody(starterDeck(guest, "testers")))
				.with(login(guest)))
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.mode").value("COMPUTER"))
			.andExpect(jsonPath("$.opponent.profile").value(nullValue()));

		mockMvc.perform(join(guest, invite(host, "developers"), "testers")).andExpect(status().isCreated());

		assertThat((String) current(guest).read("$.mode")).isEqualTo("PVP");
	}

}
