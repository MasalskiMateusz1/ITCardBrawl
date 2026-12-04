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

import com.example.itcardbrawl.game.InviteService;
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
		return withCsrf(post("/api/invites")).content(faction(factionId)).with(login(host));
	}

	private MockHttpServletRequestBuilder join(Player guest, String code, String factionId) throws Exception {
		return withCsrf(post("/api/invites/" + code + "/join")).content(faction(factionId)).with(login(guest));
	}

	private String invite(Player host, String factionId) throws Exception {
		String json = mockMvc.perform(createInvite(host, factionId))
			.andExpect(status().isCreated())
			.andReturn().getResponse().getContentAsString();
		return JsonPath.parse(json).read("$.code");
	}

	private static String faction(String factionId) {
		return "{\"factionId\":\"" + factionId + "\"}";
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
		return withCsrf(post(path)).with(login(caller)).content(faction(factionId));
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
		matches.start(b.key(), "testers");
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

		// 422, not 400: the SPA tells "your own code" apart from a bad faction (400).
		mockMvc.perform(join(host, code, "testers")).andExpect(status().is(422));
		mockMvc.perform(get("/api/invites/" + code).with(login(host))).andExpect(status().isOk());
	}

	@Test
	void unplayableFactionIsRejected() throws Exception {
		Player host = Player.fresh("Ala");
		mockMvc.perform(createInvite(host, "neutral")).andExpect(status().isBadRequest());

		String code = invite(host, "developers");
		mockMvc.perform(join(Player.fresh("Bartek"), code, "nope")).andExpect(status().isBadRequest());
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
		mockMvc.perform(withCsrf(post("/api/matches")).content(faction("developers")).with(login(host)))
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
		mockMvc.perform(withCsrf(post("/api/matches")).content(faction("testers")).with(login(guest)))
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.mode").value("COMPUTER"))
			.andExpect(jsonPath("$.opponent.profile").value(nullValue()));

		mockMvc.perform(join(guest, invite(host, "developers"), "testers")).andExpect(status().isCreated());

		assertThat((String) current(guest).read("$.mode")).isEqualTo("PVP");
	}

}
