package com.example.itcardbrawl.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.ArrayList;
import java.util.EnumMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.random.RandomGenerator;
import java.util.stream.Stream;

import com.example.itcardbrawl.game.Match.Side;
import com.example.itcardbrawl.game.Match.Status;
import com.example.itcardbrawl.game.MatchResult.EndReason;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;

import tools.jackson.databind.json.JsonMapper;

/**
 * Seeded whole games with the real decks: both sides play random legal moves ({@link RandomPlayer}), in every
 * (PLAYER faction, OPPONENT faction, starting side) cell. Between every two consecutive states the universal rules are
 * checked with literals (PRD Business Logic, first-full-match decisions) and zone counts, never with engine helpers or
 * {@link MatchRules} constants. Across the whole run every deck card must be played at least once.
 *
 * <p>The seed of a game fixes the deal and both players' moves; the cell fixes the factions and the starting side. A
 * failure names both, so it reproduces from them alone.
 */
class CatalogGamesTests {

	private static final CardCatalog CATALOG = CardCatalogLoader.load(JsonMapper.builder().build(),
			new ClassPathResource(CardCatalogLoader.CATALOG_LOCATION));

	private static final MatchEngine ENGINE = new MatchEngine();

	private static final List<String> FACTIONS = List.of("developers", "testers");

	private static final List<Side> STARTING_SIDES = List.of(Side.PLAYER, Side.OPPONENT);

	private static final int SEEDS_PER_CELL = 25;

	/** Turn bound of one game, as in {@code BalanceSimulationTests}. */
	private static final int MAX_TURNS = 200;

	// Seed offsets of the two random players, so the deal and both players draw from different streams.
	private static final long PLAYER_SEED_OFFSET = 1_000_000;

	private static final long OPPONENT_SEED_OFFSET = 2_000_000;

	// PRD Business Logic (prd.md:116-124) and the first-full-match decisions: the literals the rules are checked with.
	private static final int MAX_HP = 30;

	private static final int BUDGET_CAP = 10;

	private static final int HAND_LIMIT = 10;

	private static final int BOARD_LIMIT = 5;

	private static final int DECK_SIZE = 30;

	private static final int STARTING_HAND = 5;

	/** One cell of the run: the two factions and the side that starts. */
	private record Cell(String playerFaction, String opponentFaction, Side starting) {

		@Override
		public String toString() {
			return "%s vs %s, zaczyna %s".formatted(playerFaction, opponentFaction, starting);
		}

	}

	@Test
	void seededGamesKeepTheRulesAfterEveryMove() {
		Set<String> played = new TreeSet<>();
		long seed = 0;
		int games = 0;
		for (String playerFaction : FACTIONS) {
			for (String opponentFaction : FACTIONS) {
				for (Side starting : STARTING_SIDES) {
					Cell cell = new Cell(playerFaction, opponentFaction, starting);
					for (int i = 0; i < SEEDS_PER_CELL; i++, seed++) {
						play(cell, seed, played);
						games++;
					}
				}
			}
		}
		assertThat(games).as("liczba rozegranych partii").isEqualTo(200);

		Set<String> deckCards = new TreeSet<>();
		FACTIONS.forEach(faction -> CATALOG.deck(faction).forEach(card -> deckCards.add(card.id())));
		assertThat(deckCards).as("karty talii (z danych)").isNotEmpty();
		assertThat(played).as("karty talii zagrane co najmniej raz w partiach z ziarnami 0-%d", seed - 1)
			.containsAll(deckCards);
	}

	private static void play(Cell cell, long seed, Set<String> played) {
		Match match = new MatchFactory(CATALOG, factoryRandom(seed, cell.starting())).create(cell.playerFaction(),
				cell.opponentFaction());
		String game = "ziarno %d, komórka %s".formatted(seed, cell);
		Side starting = cell.starting();
		Side second = starting.opponent();
		Map<Side, Integer> expectedCards = new EnumMap<>(Side.class);
		expectedCards.put(starting, DECK_SIZE);
		// The non-starting side gets the second player bonus card on top of its starting hand.
		expectedCards.put(second, DECK_SIZE + (CATALOG.secondPlayerBonus().isPresent() ? 1 : 0));

		// Turn 1: the starting side has 1/1 and has not drawn; the second side starts at 0/0.
		assertThat(match.activeSide()).as("%s: strona zaczynająca", game).isEqualTo(starting);
		assertThat(match.turnNumber()).as("%s: numer pierwszej tury", game).isEqualTo(1);
		MatchSide first = match.side(starting);
		assertThat(List.of(first.budgetCurrent(), first.budgetMax())).as("%s: budżet zaczynającego w turze 1", game)
			.containsExactly(1, 1);
		assertThat(List.of(first.hand().size(), first.deck().size()))
			.as("%s: zaczynający nie dobiera w turze 1 (ręka, talia)", game)
			.containsExactly(STARTING_HAND, DECK_SIZE - STARTING_HAND);
		MatchSide other = match.side(second);
		assertThat(List.of(other.budgetCurrent(), other.budgetMax())).as("%s: budżet drugiej strony przed jej turą", game)
			.containsExactly(0, 0);
		assertNoViolations(game, "stan początkowy", checkState(match, expectedCards));

		Map<Side, RandomPlayer> players = new EnumMap<>(Side.class);
		players.put(Side.PLAYER, new RandomPlayer(ENGINE, new SeededRandom(seed + PLAYER_SEED_OFFSET), Side.PLAYER));
		players.put(Side.OPPONENT,
				new RandomPlayer(ENGINE, new SeededRandom(seed + OPPONENT_SEED_OFFSET), Side.OPPONENT));
		// The max budget each side had at the end of its previous turn; the second side's is its starting 0.
		Map<Side, Integer> maxAtTurnEnd = new EnumMap<>(Side.class);
		maxAtTurnEnd.put(second, 0);
		Map<Side, Integer> turnsStarted = new EnumMap<>(Map.of(starting, 1, second, 0));

		int movesThisTurn = 0;
		int moveNumber = 0;
		while (match.status() == Status.IN_PROGRESS && match.turnNumber() < MAX_TURNS) {
			Side active = match.activeSide();
			Move move = players.get(active).nextMove(match, movesThisTurn);
			Match next = ENGINE.apply(match, active, move);
			moveNumber++;
			String where = "ruch %d (tura %d, %s: %s)".formatted(moveNumber, match.turnNumber(), active, move);

			List<String> violations = checkState(next, expectedCards);
			checkPlays(match, next, active, played, violations);
			checkEnding(match, next, move, violations);
			if (move instanceof Move.EndTurn) {
				maxAtTurnEnd.put(active, match.side(active).budgetMax());
				if (next.activeSide() != active) {
					Side newSide = next.activeSide();
					turnsStarted.merge(newSide, 1, Integer::sum);
					checkTurnStart(match, next, newSide, maxAtTurnEnd.get(newSide), turnsStarted.get(newSide) == 1,
							violations);
				}
				movesThisTurn = 0;
			}
			else {
				movesThisTurn++;
			}
			assertNoViolations(game, where, violations);
			match = next;
		}

		assertThat(match.status()).as("%s: partia skończona przed turą %d", game, MAX_TURNS).isEqualTo(Status.FINISHED);
		assertThat(match.turnNumber()).as("%s: tura końcowa poniżej limitu", game).isLessThan(MAX_TURNS);
		Match finished = match;
		for (Side side : Side.values()) {
			assertThatThrownBy(() -> ENGINE.apply(finished, side, new Move.EndTurn()))
				.as("%s: koniec tury strony %s po zakończeniu partii jest odrzucony", game, side)
				.isInstanceOf(IllegalMoveException.class);
		}
	}

	/** Limits, card conservation and unique instance ids, on one state, from literals and zone counts. */
	private static List<String> checkState(Match match, Map<Side, Integer> expectedCards) {
		List<String> violations = new ArrayList<>();
		Set<Integer> ids = new HashSet<>();
		int instances = 0;
		for (Side side : Side.values()) {
			MatchSide s = match.side(side);
			if (s.hp() > MAX_HP) {
				violations.add("%s: HP %d > %d".formatted(side, s.hp(), MAX_HP));
			}
			if (s.budgetCurrent() > BUDGET_CAP || s.budgetMax() > BUDGET_CAP) {
				violations.add("%s: budżet %d/%d ponad %d".formatted(side, s.budgetCurrent(), s.budgetMax(), BUDGET_CAP));
			}
			if (s.hand().size() > HAND_LIMIT) {
				violations.add("%s: ręka %d > %d".formatted(side, s.hand().size(), HAND_LIMIT));
			}
			if (s.board().size() > BOARD_LIMIT) {
				violations.add("%s: stół %d > %d".formatted(side, s.board().size(), BOARD_LIMIT));
			}
			int cards = s.deck().size() + s.hand().size() + s.board().size() + s.graveyard().size()
					+ s.activeEvents().size();
			if (cards != expectedCards.get(side)) {
				violations.add("%s: talia %d + ręka %d + stół %d + cmentarz %d + aktywne %d = %d, oczekiwano %d".formatted(
						side, s.deck().size(), s.hand().size(), s.board().size(), s.graveyard().size(),
						s.activeEvents().size(), cards, expectedCards.get(side)));
			}
			List<Integer> sideIds = instanceIds(s).toList();
			instances += sideIds.size();
			ids.addAll(sideIds);
		}
		if (ids.size() != instances) {
			violations.add("powtórzone instanceId: %d instancji, %d różnych".formatted(instances, ids.size()));
		}
		return violations;
	}

	/**
	 * Cards that left the active side's hand: each must now be on its board, among its active events or in its
	 * graveyard (a play); its card id counts as played.
	 */
	private static void checkPlays(Match before, Match after, Side active, Set<String> played, List<String> violations) {
		MatchSide was = before.side(active);
		MatchSide now = after.side(active);
		Set<Integer> stillInHand = new HashSet<>();
		now.hand().forEach(card -> stillInHand.add(card.instanceId()));
		Set<Integer> landed = new HashSet<>();
		now.board().forEach(character -> landed.add(character.instance().instanceId()));
		now.activeEvents().forEach(event -> landed.add(event.instance().instanceId()));
		now.graveyard().forEach(card -> landed.add(card.instanceId()));
		for (CardInstance card : was.hand()) {
			if (stillInHand.contains(card.instanceId())) {
				continue;
			}
			if (landed.contains(card.instanceId())) {
				played.add(card.card().id());
			}
			else {
				violations.add("%s: karta %s (#%d) zniknęła z ręki poza stół, aktywne i cmentarz".formatted(active,
						card.card().id(), card.instanceId()));
			}
		}
	}

	/**
	 * The ending rules: HP_DEPLETED exactly when the loser's HP is at most 0; EMPTY_DECK only for the side that had to
	 * draw from its empty deck (the side starting its turn, or the actor of a DRAW card); in progress, both HP above 0.
	 */
	private static void checkEnding(Match before, Match after, Move move, List<String> violations) {
		if (after.status() == Status.IN_PROGRESS) {
			if (after.result() != null) {
				violations.add("partia w toku ma wynik " + after.result());
			}
			for (Side side : Side.values()) {
				if (after.side(side).hp() <= 0) {
					violations.add("%s: HP %d <= 0, a partia trwa".formatted(side, after.side(side).hp()));
				}
			}
			return;
		}
		MatchResult result = after.result();
		if (result == null) {
			violations.add("partia skończona bez wyniku");
			return;
		}
		Side loser = result.winner().opponent();
		for (Side side : Side.values()) {
			boolean depleted = after.side(side).hp() <= 0;
			boolean lostByHp = result.reason() == EndReason.HP_DEPLETED && side == loser;
			if (depleted != lostByHp) {
				violations.add("%s: HP %d, a wynik %s".formatted(side, after.side(side).hp(), result));
			}
		}
		switch (result.reason()) {
			case HP_DEPLETED -> {
				// Covered by the equivalence above.
			}
			case EMPTY_DECK -> {
				if (!after.side(loser).deck().isEmpty()) {
					violations.add("%s: przegrana EMPTY_DECK z talią %d".formatted(loser, after.side(loser).deck().size()));
				}
				if (loser != after.activeSide()) {
					violations.add("%s: przegrana EMPTY_DECK, a aktywna jest strona %s".formatted(loser, after.activeSide()));
				}
				boolean turnStart = move instanceof Move.EndTurn && before.activeSide() != loser;
				boolean drawCard = move instanceof Move.PlayCard play && before.activeSide() == loser
						&& before.side(loser).hand().stream()
							.anyMatch(card -> card.instanceId() == play.instanceId() && card.card().hasEffect(EffectKind.DRAW));
				if (!turnStart && !drawCard) {
					violations.add("%s: przegrana EMPTY_DECK nie przy dobraniu (ruch %s)".formatted(loser, move));
				}
			}
			default -> violations.add("nieoczekiwany powód końca w losowej grze: " + result);
		}
	}

	/**
	 * The turn-start rules for {@code side}, whose turn just began: max = min(max at the end of its previous turn + 1,
	 * 10), current = max (1/1 on its first turn), deck down by exactly 1, hand up by 1 unless it was already 10 (burn).
	 */
	private static void checkTurnStart(Match before, Match after, Side side, int previousMax, boolean firstTurn,
			List<String> violations) {
		MatchSide was = before.side(side);
		MatchSide now = after.side(side);
		if (after.status() != Status.IN_PROGRESS) {
			// The only way a turn start ends the match is the draw from an empty deck (checkEnding).
			if (!was.deck().isEmpty()) {
				violations.add("%s: partia skończona na początku tury przy talii %d".formatted(side, was.deck().size()));
			}
			return;
		}
		int expectedMax = Math.min(previousMax + 1, BUDGET_CAP);
		if (now.budgetMax() != expectedMax || now.budgetCurrent() != expectedMax) {
			violations.add("%s: budżet na początku tury %d/%d, oczekiwano %d/%d (max na końcu poprzedniej tury %d)"
				.formatted(side, now.budgetCurrent(), now.budgetMax(), expectedMax, expectedMax, previousMax));
		}
		if (firstTurn && (now.budgetCurrent() != 1 || now.budgetMax() != 1)) {
			violations.add("%s: pierwsza tura z budżetem %d/%d zamiast 1/1".formatted(side, now.budgetCurrent(),
					now.budgetMax()));
		}
		if (now.deck().size() != was.deck().size() - 1) {
			violations.add("%s: talia %d -> %d na początku tury, oczekiwano -1".formatted(side, was.deck().size(),
					now.deck().size()));
		}
		int expectedHand = was.hand().size() < HAND_LIMIT ? was.hand().size() + 1 : HAND_LIMIT;
		if (now.hand().size() != expectedHand) {
			violations.add("%s: ręka %d -> %d na początku tury, oczekiwano %d".formatted(side, was.hand().size(),
					now.hand().size(), expectedHand));
		}
	}

	private static void assertNoViolations(String game, String where, List<String> violations) {
		assertThat(violations).as("%s, %s: naruszone reguły", game, where).isEmpty();
	}

	private static Stream<Integer> instanceIds(MatchSide side) {
		return Stream.of(side.deck().stream().map(CardInstance::instanceId),
				side.hand().stream().map(CardInstance::instanceId),
				side.board().stream().map(character -> character.instance().instanceId()),
				side.graveyard().stream().map(CardInstance::instanceId),
				side.activeEvents().stream().map(event -> event.instance().instanceId()))
			.flatMap(ids -> ids);
	}

	/**
	 * The deal comes from {@link SeededRandom} with the game's seed, while the starting side (the factory's single
	 * {@code nextBoolean}) is fixed by the cell.
	 */
	private static RandomGenerator factoryRandom(long seed, Side starting) {
		SeededRandom delegate = new SeededRandom(seed);
		return new RandomGenerator() {
			@Override
			public long nextLong() {
				return delegate.nextLong();
			}

			@Override
			public int nextInt(int bound) {
				return delegate.nextInt(bound);
			}

			@Override
			public boolean nextBoolean() {
				return starting == Side.PLAYER;
			}
		};
	}

}
