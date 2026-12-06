package com.example.itcardbrawl.api;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.SplittableRandom;
import java.util.UUID;
import java.util.function.Predicate;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import com.example.itcardbrawl.game.BoardCharacter;
import com.example.itcardbrawl.game.CardCatalog;
import com.example.itcardbrawl.game.CardInstance;
import com.example.itcardbrawl.game.CardType;
import com.example.itcardbrawl.game.ChosenDeck;
import com.example.itcardbrawl.game.FxTimings;
import com.example.itcardbrawl.game.Match;
import com.example.itcardbrawl.game.Match.Side;
import com.example.itcardbrawl.game.MatchEngine;
import com.example.itcardbrawl.game.MatchOutcome;
import com.example.itcardbrawl.game.MatchRules;
import com.example.itcardbrawl.game.MatchService;
import com.example.itcardbrawl.game.MatchSide;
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
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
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

/**
 * The PvP sync contract over STOMP at the channel level: after every push pair both players' views agree with each
 * other and with the stored {@link Match} side by side, and neither view holds a hand or deck instance id of the other
 * side. A rejected move gets its error code, leaves the stored entry equal and pushes nothing to anyone (a valid
 * sentinel move's push comes first). {@link MatchStore} is the only oracle; nothing here renders a view to compute an expected value. Decks come from
 * a {@link SeededRandom}, so every failure names the seed that reproduces its deal.
 */
@SpringBootTest
class PvpSyncContractTests {

	private static final String MATCH = "/user/queue/match";

	private static final String ERRORS = "/user/queue/errors";

	/**
	 * A deal in which, within {@link #SCRIPTED_TURNS}, both sides play cards and hit the hero, and an event and a
	 * character attack happen.
	 */
	private static final long SCRIPTED_SEED = 20261204L;

	private static final int SCRIPTED_TURNS = 12;

	private static final long SWEEP_SEED = 7L;

	private static final long TWO_TABS_SEED = 11L;

	private static final long REJECTION_SEED = 5L;

	private static final long FOREIGN_SEED = 13L;

	/** The walk stops here when the match has not ended yet: a full walk would only add seconds to the build. */
	private static final int WALK_MOVE_CAP = 300;

	/** A side ends its turn after this many plays and attacks even when it has more. */
	private static final int WALK_MOVES_PER_TURN = 10;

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

	private final List<ChannelStompClient> clients = new ArrayList<>();

	@TestConfiguration
	static class SyncContractConfig {

		// A fixed clock moved forward by hand; it only ever advances, so the tests sharing the context stay independent.
		@Bean
		@Primary
		MutableClock testClock() {
			return new MutableClock(Instant.parse("2026-01-01T12:00:00Z"));
		}

		// Every test reseeds it right before its match is dealt.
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
	void scriptedTurnsKeepBothViewsInAgreementWithoutLeaksUntilResign() throws Exception {
		Duel duel = duel(SCRIPTED_SEED);
		Set<String> done = new LinkedHashSet<>();

		for (int turn = 0; turn < SCRIPTED_TURNS && inProgress(duel); turn++) {
			Side side = stored(duel).match().activeSide();
			playFirst(duel, move -> playOf(duel, move, CardType.CHARACTER))
				.ifPresent(move -> done.add(side + ": karta"));
			playFirst(duel, move -> playOf(duel, move, CardType.EVENT)).ifPresent(move -> {
				done.add(side + ": karta");
				done.add("wydarzenie");
			});
			playFirst(duel, move -> move instanceof Move.Attack attack && attack.targetId() != null)
				.ifPresent(move -> done.add("atak na postać"));
			playFirst(duel, move -> move instanceof Move.Attack attack && attack.targetId() == null)
				.ifPresent(move -> done.add(side + ": atak na bohatera"));
			if (inProgress(duel)) {
				play(duel, new Move.EndTurn());
			}
		}

		assertThat(done).as("rozdanie seed %d obejmuje cały scenariusz", duel.seed)
			.contains("PLAYER: karta", "OPPONENT: karta", "wydarzenie", "atak na postać", "PLAYER: atak na bohatera",
					"OPPONENT: atak na bohatera");
		assertThat(inProgress(duel)).as("partia trwa przed poddaniem (seed %d)", duel.seed).isTrue();

		duel.host.send("/app/match.resign", "{\"matchId\":\"" + duel.matchId + "\",\"requestId\":\"give-up\"}", "pl");
		Pushes resigned = pushPair(duel, "poddanie gospodarza");

		for (DocumentContext push : List.of(resigned.host(), resigned.guest())) {
			assertThat((String) push.read("$.view.status")).as("partia zakończona u obu (seed %d)", duel.seed)
				.isEqualTo("FINISHED");
			assertThat((String) push.read("$.view.result.reason")).as("powód końca (seed %d)", duel.seed)
				.isEqualTo("RESIGNED");
		}
		assertThat((String) resigned.host().read("$.view.result.winner"))
			.as("gospodarz poddał: wygrywa jego przeciwnik (seed %d)", duel.seed).isEqualTo("OPPONENT");
		assertThat((String) resigned.guest().read("$.view.result.winner"))
			.as("gospodarz poddał: wygrywa gość (seed %d)", duel.seed).isEqualTo("PLAYER");
	}

	@ParameterizedTest(name = "seed {0}")
	@ValueSource(longs = { 1L, 42L, 20261204L })
	void seededRandomWalkKeepsBothViewsInAgreementWithoutLeaks(long seed) throws Exception {
		Duel duel = duel(seed);
		SplittableRandom walk = new SplittableRandom(seed);
		int movesThisTurn = 0;

		for (int moves = 0; moves < WALK_MOVE_CAP && inProgress(duel); moves++) {
			Match match = stored(duel).match();
			List<Move> legal = engine.legalMoves(match, match.activeSide());
			Move move = legal.isEmpty() || movesThisTurn >= WALK_MOVES_PER_TURN ? new Move.EndTurn()
					: legal.get(walk.nextInt(legal.size()));
			play(duel, move);
			movesThisTurn = move instanceof Move.EndTurn ? 0 : movesThisTurn + 1;
		}
	}

	@Test
	void sweptTimeoutReachesBothPlayersInAgreement() throws Exception {
		Duel duel = duel(SWEEP_SEED);
		int turn = stored(duel).match().turnNumber();

		clock.advance(MatchRules.TURN_LIMIT.plus(MatchRules.TURN_GRACE).plusSeconds(1));
		sweeper.sweep();

		pushPair(duel, "koniec tury po limicie czasu (sweep)");
		assertThat(stored(duel).match().turnNumber()).as("sweep kończy turę (seed %d)", duel.seed)
			.isEqualTo(turn + 1);
	}

	@Test
	void bothTabsOfTheWaitingPlayerGetTheSamePushInAgreement() throws Exception {
		Duel duel = duel(TWO_TABS_SEED);
		Match match = stored(duel).match();
		Side waiting = match.activeSide().opponent();
		ChannelStompClient secondTab = connected(duel.principal(waiting));
		Move move = engine.legalMoves(match, match.activeSide()).stream().filter(Move.PlayCard.class::isInstance)
			.findFirst().orElse(new Move.EndTurn());

		send(duel, move);

		String step = "ruch " + move + " przy dwóch kartach gracza " + waiting;
		DocumentContext host = next(duel, duel.host, step);
		DocumentContext guest = next(duel, duel.guest, step);
		DocumentContext second = next(duel, secondTab, step + " (druga karta)");
		DocumentContext first = waiting == Side.PLAYER ? host : guest;
		assertThat(second.jsonString()).as("obie karty czekającego gracza dostają ten sam push (seed %d)", duel.seed)
			.isEqualTo(first.jsonString());
		Entry entry = stored(duel);
		check(duel, host, guest, entry, step);
		check(duel, waiting == Side.PLAYER ? second : host, waiting == Side.PLAYER ? guest : second, entry,
				step + " (druga karta)");
		duel.logSize = entry.match().log().size();
	}

	// The rejection cases keep the clock inside the turn deadline: a move into an expired turn stores the automatic end
	// of the turn before the match and turn checks, so it would not leave the entry unchanged.

	@Test
	void endTurnByTheWaitingPlayerIsRejectedAndChangesNothing() throws Exception {
		Duel duel = duel(REJECTION_SEED);
		Entry snapshot = stored(duel);
		Match match = snapshot.match();
		Side waiting = match.activeSide().opponent();

		sendFrame(duel.client(waiting), "end-turn", match.id(), "off-turn", match.turnNumber(), "");

		String step = "koniec tury strony czekającej " + waiting;
		assertRejected(duel, duel.client(waiting), "off-turn", MatchError.REJECTED, snapshot, step);
		sentinel(duel, step);
	}

	@Test
	void cardIdsOfTheOtherSideAreRejectedAndChangeNothing() throws Exception {
		Duel duel = duel(REJECTION_SEED);
		Side mover = stored(duel).match().activeSide();
		Side other = mover.opponent();
		placeCharacterFromDeck(duel, other);
		Entry snapshot = stored(duel);
		Match match = snapshot.match();
		ChannelStompClient client = duel.client(mover);
		int handCard = match.side(other).hand().getFirst().instanceId();
		int boardCharacter = match.side(other).board().getFirst().instance().instanceId();

		sendFrame(client, "play", match.id(), "foreign-card", match.turnNumber(), ",\"instanceId\":" + handCard);
		String playStep = "zagranie karty " + handCard + " z ręki strony " + other + " przez stronę " + mover;
		assertRejected(duel, client, "foreign-card", MatchError.REJECTED, snapshot, playStep);

		sendFrame(client, "attack", match.id(), "foreign-attacker", match.turnNumber(),
				",\"attackerId\":" + boardCharacter + ",\"targetId\":null");
		String attackStep = "atak postacią " + boardCharacter + " ze stołu strony " + other + " przez stronę " + mover;
		assertRejected(duel, client, "foreign-attacker", MatchError.REJECTED, snapshot, attackStep);

		sentinel(duel, playStep + "; " + attackStep);
	}

	@Test
	void moveWithTheIdOfAnotherPlayersMatchIsStaleAndChangesNeitherMatch() throws Exception {
		Duel duel = duel(FOREIGN_SEED);
		Duel foreign = duel(FOREIGN_SEED);
		Entry snapshot = stored(duel);
		Entry foreignSnapshot = stored(foreign);
		Side mover = snapshot.match().activeSide();
		Match target = foreignSnapshot.match();

		sendFrame(duel.client(mover), "end-turn", target.id(), "foreign-match", target.turnNumber(), "");

		String step = "koniec tury strony " + mover + " z identyfikatorem cudzej partii " + target.id();
		assertRejected(duel, duel.client(mover), "foreign-match", MatchError.STALE, snapshot, step);
		assertUnchanged(foreign, foreignSnapshot, step + " (cudza partia)");
		sentinel(duel, step);
		sentinel(foreign, step + " (cudza partia)");
	}

	@Test
	void moveWithThePreviousTurnNumberIsStaleAndChangesNothing() throws Exception {
		Duel duel = duel(REJECTION_SEED);
		int previous = stored(duel).match().turnNumber();
		play(duel, new Move.EndTurn());
		Entry snapshot = stored(duel);
		Match match = snapshot.match();
		Side mover = match.activeSide();

		sendFrame(duel.client(mover), "end-turn", match.id(), "stale-turn", previous, "");

		String step = "koniec tury strony " + mover + " z numerem poprzedniej tury " + previous;
		assertRejected(duel, duel.client(mover), "stale-turn", MatchError.STALE, snapshot, step);
		sentinel(duel, step);
	}

	/** Two connected players in a new PvP match dealt from {@code seed}: the host controls {@link Side#PLAYER}. */
	private Duel duel(long seed) throws Exception {
		String hostName = "player-" + UUID.randomUUID();
		String guestName = "player-" + UUID.randomUUID();
		ChannelStompClient host = connected(hostName);
		ChannelStompClient guest = connected(guestName);
		random.reseed(seed);
		MatchOutcome started = matchService.startPvp(new Participant.Human(host.playerKey(), "Ala", null),
				starter("developers"), new Participant.Human(guest.playerKey(), "Bartek", null), starter("testers"));
		Duel duel = new Duel(seed, host, hostName, guest, guestName, started.match().id());
		Entry entry = stored(duel);
		duel.turn = entry.match().turnNumber();
		duel.turnStartDeadline = clock.instant().plus(MatchRules.TURN_LIMIT).plus(MatchRules.TURN_GRACE);
		duel.logSize = entry.match().log().size();
		assertThat(entry.turnDeadline()).as("termin pierwszej tury (seed %d)", seed).isEqualTo(duel.turnStartDeadline);
		return duel;
	}

	/** A player's STOMP session (a new tab when the principal already has one), subscribed to match and errors. */
	private ChannelStompClient connected(String principalName) throws Exception {
		ChannelStompClient client = new ChannelStompClient(inbound, outbound, events);
		clients.add(client);
		client.connect("github", principalName, "Gracz");
		client.subscribe(MATCH);
		client.subscribe(ERRORS);
		return client;
	}

	private Entry stored(Duel duel) {
		return store.find(duel.matchId).orElseThrow();
	}

	private boolean inProgress(Duel duel) {
		return stored(duel).match().status() == Match.Status.IN_PROGRESS;
	}

	private boolean playOf(Duel duel, Move move, CardType type) {
		if (!(move instanceof Move.PlayCard play)) {
			return false;
		}
		Match match = stored(duel).match();
		return match.side(match.activeSide()).hand().stream().filter(card -> card.instanceId() == play.instanceId())
			.anyMatch(card -> card.card().type() == type);
	}

	/** Plays the active side's first legal move that matches, when there is one. */
	private Optional<Move> playFirst(Duel duel, Predicate<Move> wanted) throws Exception {
		Match match = stored(duel).match();
		Optional<Move> move = engine.legalMoves(match, match.activeSide()).stream().filter(wanted).findFirst();
		if (move.isPresent()) {
			play(duel, move.get());
		}
		return move;
	}

	/** The active side makes {@code move} over STOMP; then both checks run on the push pair. */
	private Pushes play(Duel duel, Move move) throws Exception {
		Side mover = send(duel, move);
		return pushPair(duel, "ruch " + move + " strony " + mover);
	}

	/** Sends {@code move} (absolute sides) as the active side's SEND frame; returns the mover's side. */
	private Side send(Duel duel, Move move) {
		Match match = stored(duel).match();
		Side mover = match.activeSide();
		String head = "{\"matchId\":\"" + match.id() + "\",\"requestId\":\"r" + duel.requests++ + "\",\"turn\":"
				+ match.turnNumber();
		ChannelStompClient client = duel.client(mover);
		switch (move) {
			case Move.PlayCard play -> client.send("/app/match.play",
					head + ",\"instanceId\":" + play.instanceId() + target(play.target(), mover) + "}", "pl");
			case Move.Attack attack -> client.send("/app/match.attack",
					head + ",\"attackerId\":" + attack.attackerId() + ",\"targetId\":" + attack.targetId() + "}", "pl");
			case Move.EndTurn endTurn -> client.send("/app/match.end-turn", head + "}", "pl");
		}
		return mover;
	}

	/** A move frame with the given match id, request id and turn, whatever is stored; {@code fields} follow them. */
	private static void sendFrame(ChannelStompClient client, String action, UUID matchId, String requestId, int turn,
			String fields) {
		client.send("/app/match." + action, "{\"matchId\":\"" + matchId + "\",\"requestId\":\"" + requestId
				+ "\",\"turn\":" + turn + fields + "}", "pl");
	}

	/** The sender gets the error {@code code} with its {@code requestId}, and the stored entry stays as it was. */
	private void assertRejected(Duel duel, ChannelStompClient sender, String requestId, String code, Entry snapshot,
			String step) throws Exception {
		Message<?> message = sender.next(SimpMessageType.MESSAGE, ERRORS);
		assertThat(message).as("błąd dla nadawcy po kroku '%s' (seed %d)", step, duel.seed).isNotNull();
		DocumentContext error = json(message);
		assertThat((String) error.read("$.code")).as("kod błędu po kroku '%s' (seed %d)", step, duel.seed)
			.isEqualTo(code);
		assertThat((String) error.read("$.requestId")).as("requestId w błędzie po kroku '%s' (seed %d)", step,
				duel.seed).isEqualTo(requestId);
		assertUnchanged(duel, snapshot, step);
	}

	private void assertUnchanged(Duel duel, Entry snapshot, String step) {
		assertThat(stored(duel)).as("wpis w magazynie bez zmian po kroku '%s' (seed %d)", step, duel.seed)
			.isEqualTo(snapshot);
	}

	/**
	 * A valid end of turn by the active side after a rejection: each member's next push must be its push (the
	 * mover's carries its requestId, both show the next turn), so no stray push came before it.
	 */
	private void sentinel(Duel duel, String step) throws Exception {
		Match match = stored(duel).match();
		Side mover = match.activeSide();
		String requestId = "r" + duel.requests;
		send(duel, new Move.EndTurn());
		Pushes pushes = pushPair(duel, "wartownik po kroku '" + step + "'");

		DocumentContext moverPush = mover == Side.PLAYER ? pushes.host() : pushes.guest();
		DocumentContext otherPush = mover == Side.PLAYER ? pushes.guest() : pushes.host();
		assertThat((String) moverPush.read("$.requestId"))
			.as("pierwszy push strony %s to push wartownika po kroku '%s' (seed %d)", mover, step, duel.seed)
			.isEqualTo(requestId);
		assertThat((Object) otherPush.read("$.requestId"))
			.as("pierwszy push strony %s to push wartownika po kroku '%s' (seed %d)", mover.opponent(), step,
					duel.seed)
			.isNull();
		for (DocumentContext push : List.of(moverPush, otherPush)) {
			assertThat((Integer) push.read("$.view.turn.number"))
				.as("push wartownika pokazuje następną turę po kroku '%s' (seed %d)", step, duel.seed)
				.isEqualTo(match.turnNumber() + 1);
		}
	}

	/** Moves {@code side}'s first character from its deck onto its board, ready, without a push. */
	private void placeCharacterFromDeck(Duel duel, Side side) {
		store.update(duel.matchId, entry -> {
			Match match = entry.match();
			MatchSide owner = match.side(side);
			CardInstance character = owner.deck().stream().filter(card -> card.card().type() == CardType.CHARACTER)
				.findFirst()
				.orElseThrow(() -> new AssertionError("brak postaci w talii strony " + side + " (seed " + duel.seed
						+ ")"));
			List<CardInstance> deck = new ArrayList<>(owner.deck());
			deck.remove(character);
			List<BoardCharacter> board = new ArrayList<>(owner.board());
			board.add(new BoardCharacter(character, 0, false, false));
			MatchSide placed = new MatchSide(owner.faction(), deck, owner.hand(), owner.hp(), owner.budgetCurrent(),
					owner.budgetMax(), board, owner.graveyard(), owner.activeEvents());
			return entry.withMatch(new Match(match.id(), match.turnNumber(), match.activeSide(),
					side == Side.PLAYER ? placed : match.player(), side == Side.OPPONENT ? placed : match.opponent(),
					match.status(), match.result(), match.log()));
		});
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

	/** Receives the host's and the guest's next push and runs the agreement and leak checks on them. */
	private Pushes pushPair(Duel duel, String step) throws Exception {
		DocumentContext host = next(duel, duel.host, step);
		DocumentContext guest = next(duel, duel.guest, step);
		Entry entry = stored(duel);
		check(duel, host, guest, entry, step);
		duel.logSize = entry.match().log().size();
		return new Pushes(host, guest);
	}

	private DocumentContext next(Duel duel, ChannelStompClient client, String step) throws Exception {
		Message<?> message = client.next(SimpMessageType.MESSAGE, MATCH);
		if (message == null) {
			Message<?> error = client.next(SimpMessageType.MESSAGE, ERRORS, Duration.ZERO);
			assertThat(message).as("push po kroku '%s' (seed %d); błąd: %s", step, duel.seed,
					error == null ? "brak" : json(error).jsonString()).isNotNull();
		}
		return json(message);
	}

	private static DocumentContext json(Message<?> message) {
		return JsonPath.parse(new String((byte[]) message.getPayload(), StandardCharsets.UTF_8));
	}

	private void check(Duel duel, DocumentContext host, DocumentContext guest, Entry entry, String step) {
		assertInAgreement(duel, host, guest, entry, step);
		assertNoLeaks(duel, host, guest, entry, step);
	}

	/**
	 * Both views against the stored entry, per absolute side: the host's {@code player} is {@link Side#PLAYER}, the
	 * guest's {@code player} is {@link Side#OPPONENT}; each side is read from its owner's {@code player} part and the
	 * other view's {@code opponent} part.
	 */
	private void assertInAgreement(Duel duel, DocumentContext host, DocumentContext guest, Entry entry, String step) {
		Match match = entry.match();
		Map<Side, DocumentContext> views = Map.of(Side.PLAYER, host, Side.OPPONENT, guest);
		for (Side side : Side.values()) {
			MatchSide stored = match.side(side);
			DocumentContext owner = views.get(side);
			DocumentContext other = views.get(side.opponent());
			String field = "strona " + side + ": ";
			agree(duel, step, field + "hp", stored.hp(), owner.read("$.view.player.hp"),
					other.read("$.view.opponent.hp"));
			agree(duel, step, field + "budget.current", stored.budgetCurrent(),
					owner.read("$.view.player.budget.current"), other.read("$.view.opponent.budget.current"));
			agree(duel, step, field + "budget.max", stored.budgetMax(), owner.read("$.view.player.budget.max"),
					other.read("$.view.opponent.budget.max"));
			agree(duel, step, field + "liczba kart w ręce", stored.hand().size(),
					owner.read("$.view.player.hand.length()"), other.read("$.view.opponent.handCount"));
			agree(duel, step, field + "deckCount", stored.deck().size(), owner.read("$.view.player.deckCount"),
					other.read("$.view.opponent.deckCount"));
			agree(duel, step, field + "graveyardCount", stored.graveyard().size(),
					owner.read("$.view.player.graveyardCount"), other.read("$.view.opponent.graveyardCount"));
			agree(duel, step, field + "plansza (instanceId/damage)",
					stored.board().stream().map(character -> character.instance().instanceId() + "/" + character.damage())
						.toList(),
					board(owner, "player"), board(other, "opponent"));
		}

		boolean inProgress = match.status() == Match.Status.IN_PROGRESS;
		agree(duel, step, "status", match.status().name(), host.read("$.view.status"), guest.read("$.view.status"));
		agree(duel, step, "turn.number", match.turnNumber(), host.read("$.view.turn.number"),
				guest.read("$.view.turn.number"));
		// turn.active is relative: mirrored between the two views.
		agree(duel, step, "turn.active", match.activeSide().name(), host.read("$.view.turn.active"),
				Side.valueOf(guest.read("$.view.turn.active")).opponent().name());
		agree(duel, step, "turn.timeLimitSeconds", inProgress ? (int) MatchRules.TURN_LIMIT.toSeconds() : null,
				host.read("$.view.turn.timeLimitSeconds"), guest.read("$.view.turn.timeLimitSeconds"));
		agree(duel, step, "turn.bonusSeconds", inProgress ? entry.bonusSeconds() : 0,
				host.read("$.view.turn.bonusSeconds"), guest.read("$.view.turn.bonusSeconds"));
		assertDeadline(duel, entry, step);
	}

	/**
	 * The stored deadline: the turn's start on the clock (which does not move during a walk) + the start-of-turn
	 * playback the server allows for + {@link MatchRules#TURN_LIMIT} + {@link MatchRules#TURN_GRACE}, plus the card-play
	 * bonus granted so far. The playback is the end-of-turn log fragment since the previous push pair, timed for the new
	 * active side.
	 */
	private void assertDeadline(Duel duel, Entry entry, String step) {
		Match match = entry.match();
		if (match.status() != Match.Status.IN_PROGRESS) {
			assertThat(entry.turnDeadline()).as("turnDeadline zakończonej partii po kroku '%s' (seed %d)", step,
					duel.seed).isNull();
			return;
		}
		if (match.turnNumber() != duel.turn) {
			duel.turn = match.turnNumber();
			duel.turnStartDeadline = clock.instant()
				.plusMillis(FxTimings.fragmentMs(match.log(), duel.logSize, match.activeSide()))
				.plus(MatchRules.TURN_LIMIT)
				.plus(MatchRules.TURN_GRACE);
		}
		Instant expected = duel.turnStartDeadline.plusSeconds(entry.bonusSeconds());
		assertThat(entry.turnDeadline())
			.as("turnDeadline po kroku '%s': magazyn=%s, oczekiwany=%s (bonus %d s, seed %d)", step,
					entry.turnDeadline(), expected, entry.bonusSeconds(), duel.seed)
			.isEqualTo(expected);
	}

	private static List<String> board(DocumentContext view, String part) {
		List<Integer> ids = view.read("$.view." + part + ".board[*].instanceId");
		List<Integer> damage = view.read("$.view." + part + ".board[*].damage");
		List<String> board = new ArrayList<>();
		for (int i = 0; i < ids.size(); i++) {
			board.add(ids.get(i) + "/" + damage.get(i));
		}
		return board;
	}

	private static void agree(Duel duel, String step, String field, Object stored, Object first, Object second) {
		String description = String.format("%s po kroku '%s': widok właściciela/gospodarza=%s, drugi widok=%s, "
				+ "magazyn=%s (seed %d)", field, step, first, second, stored, duel.seed);
		assertThat(first).as(description).isEqualTo(stored);
		assertThat(second).as(description).isEqualTo(stored);
	}

	/** No view holds an instance id from the other side's hand or deck, as stored after the push pair. */
	private static void assertNoLeaks(Duel duel, DocumentContext host, DocumentContext guest, Entry entry, String step) {
		assertNoLeak(duel, "gospodarza", host, hidden(entry.match().side(Side.OPPONENT)), step);
		assertNoLeak(duel, "goscia", guest, hidden(entry.match().side(Side.PLAYER)), step);
	}

	private static void assertNoLeak(Duel duel, String viewer, DocumentContext view, Set<Integer> hidden, String step) {
		List<Object> all = view.read("$.view..instanceId");
		List<Integer> seen = all.stream().filter(Integer.class::isInstance).map(Integer.class::cast).toList();
		assertThat(seen).as("widok %s po kroku '%s' bez kart z ręki i talii przeciwnika (seed %d)", viewer, step,
				duel.seed).doesNotContainAnyElementsOf(hidden);
	}

	private static Set<Integer> hidden(MatchSide side) {
		return Stream.concat(side.hand().stream(), side.deck().stream()).map(CardInstance::instanceId)
			.collect(Collectors.toSet());
	}

	private record Pushes(DocumentContext host, DocumentContext guest) {
	}

	/** One test's match: its seed, both players and what the deadline check carries from one push pair to the next. */
	private static final class Duel {

		final long seed;

		final ChannelStompClient host;

		final String hostName;

		final ChannelStompClient guest;

		final String guestName;

		final UUID matchId;

		int requests;

		/** The turn number the deadline base below belongs to. */
		int turn;

		/** The stored deadline at that turn's start, before any card-play bonus. */
		Instant turnStartDeadline;

		/** The stored log size at the previous push pair: where the next end-of-turn fragment starts. */
		int logSize;

		Duel(long seed, ChannelStompClient host, String hostName, ChannelStompClient guest, String guestName,
				UUID matchId) {
			this.seed = seed;
			this.host = host;
			this.hostName = hostName;
			this.guest = guest;
			this.guestName = guestName;
			this.matchId = matchId;
		}

		ChannelStompClient client(Side side) {
			return side == Side.PLAYER ? host : guest;
		}

		String principal(Side side) {
			return side == Side.PLAYER ? hostName : guestName;
		}

	}

	// The catalog starter deck of the faction.
	private ChosenDeck starter(String factionId) {
		return ChosenDeck.starter(catalog, factionId);
	}

}
