package com.example.itcardbrawl.game;

import static com.example.itcardbrawl.game.MatchStates.ENGINE;
import static com.example.itcardbrawl.game.MatchStates.character;
import static com.example.itcardbrawl.game.MatchStates.filler;
import static com.example.itcardbrawl.game.MatchStates.finished;
import static com.example.itcardbrawl.game.MatchStates.instance;
import static com.example.itcardbrawl.game.MatchStates.match;
import static com.example.itcardbrawl.game.MatchStates.side;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Stream;

import com.example.itcardbrawl.game.ExpectedOutcome.Snapshot;
import com.example.itcardbrawl.game.Match.Side;
import com.example.itcardbrawl.game.Match.Status;
import com.example.itcardbrawl.game.MatchResult.EndReason;

import org.junit.jupiter.api.Named;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

/**
 * Every catalog card respects the limits wherever its data makes them apply: a killing hit ends the match for the right
 * side and stops the rest of the card, HP has no floor, healing stops at 30, DRAW burns on a full hand and loses on an
 * empty deck, budget effects stop at 10, a full board rejects a character, a finished match rejects every play, and a
 * character's owner starts the next turn by the PRD rules. Expected values come only from the card's data and the PRD
 * literals (30 HP, budget 10, hand 10, board 5), never from engine helpers or {@link MatchRules}.
 * <p>
 * PLAYER plays every card; the PRD numbers are literals here on purpose, so a rule change is a visible test edit.
 */
class CardLimitsTests {

	/** PRD Business Logic: the most HP a player can have. */
	private static final int MAX_HP = 30;

	/** PRD Business Logic: the budget grows to 10 at most. */
	private static final int BUDGET_CAP = 10;

	/** First-full-match decision: a hand holds 10 cards at most. */
	private static final int HAND_LIMIT = 10;

	/** First-full-match decision: a board holds 5 characters at most. */
	private static final int BOARD_LIMIT = 5;

	/** HP of a player the card does not touch in a case. */
	private static final int UNTOUCHED_HP = 20;

	/** The played card; fillers, decks and boards use other ids. */
	private static final int CARD_ID = 1;

	private static final int OWN_CHARACTER = 10;

	private static final int ENEMY_CHARACTER = 20;

	private static final int DECK = 5;

	// ---- Sources ----

	/** A card that hits a player: played at {@code target} (null without a TARGET effect), {@code victim} loses HP. */
	record Hit(Card card, Target target, Side victim, int amount) {
	}

	static Stream<Arguments> playerDamageHits() {
		return hits("karty zadające obrażenia graczowi", CardLimitsTests::damageTo);
	}

	static Stream<Arguments> playerHeals() {
		return hits("karty leczące gracza", CardLimitsTests::healTo);
	}

	static Stream<Arguments> drawCards() {
		return named(CatalogCards.nonEmpty("karty z DOBIERZ", CatalogCards.withEffect(EffectKind.DRAW)));
	}

	static Stream<Arguments> budgetGainCards() {
		return named(CatalogCards.nonEmpty("karty z BUDŻET", CatalogCards.withEffect(EffectKind.BUDGET_GAIN)));
	}

	static Stream<Arguments> budgetMaxCards() {
		return named(CatalogCards.nonEmpty("karty z BUDŻET MAKS", CatalogCards.withEffect(EffectKind.BUDGET_MAX)));
	}

	static Stream<Arguments> characters() {
		return named(CatalogCards.nonEmpty("postacie", CatalogCards.characters()));
	}

	static Stream<Arguments> allCards() {
		return named(CatalogCards.nonEmpty("wszystkie karty", CatalogCards.all()));
	}

	private static Stream<Arguments> named(List<Card> cards) {
		return cards.stream().map(card -> Arguments.of(Named.of(card.id(), card)));
	}

	@FunctionalInterface
	private interface PlayerAmount {

		/** How much the card changes {@code side}'s HP by when played by PLAYER at {@code target}. */
		int of(Card card, Target target, Side side);

	}

	private static Stream<Arguments> hits(String source, PlayerAmount amount) {
		List<Hit> hits = hitsOf(CatalogCards.all().toList(), amount);
		if (hits.isEmpty()) {
			throw new IllegalStateException("Źródło kart „%s” jest puste".formatted(source));
		}
		return hits.stream().map(hit -> Arguments.of(Named.of(nameOf(hit), hit)));
	}

	/** The hits on a player's HP among {@code cards} (may be empty). Shared with {@link GeneratedCardRulesTests}. */
	static List<Hit> playerDamageHitsOf(List<Card> cards) {
		return hitsOf(cards, CardLimitsTests::damageTo);
	}

	/** The heals of a player's HP among {@code cards} (may be empty). Shared with {@link GeneratedCardRulesTests}. */
	static List<Hit> playerHealsOf(List<Card> cards) {
		return hitsOf(cards, CardLimitsTests::healTo);
	}

	// One case per (card, player target, affected side) with a non-zero amount; a card with a TARGET effect that may
	// hit players (all TARGET effects are DAMAGE or HEAL, per the effect table) is played at each player. A card that
	// must be aimed at a character but still changes a player's HP fails loudly instead of leaving the source unseen.
	private static List<Hit> hitsOf(List<Card> cards, PlayerAmount amount) {
		List<Hit> hits = new ArrayList<>();
		for (Card card : cards) {
			List<Target> targets = playerTargets(card);
			for (Side side : Side.values()) {
				if (targets.isEmpty() && amount.of(card, null, side) > 0) {
					throw new IllegalStateException(
							"Karta %s zmienia HP gracza, ale trzeba ją zagrać na postać: dodaj postać do pozycji w CardLimitsTests"
								.formatted(card.id()));
				}
			}
			for (Target target : targets) {
				for (Side side : Side.values()) {
					int n = amount.of(card, target, side);
					if (n > 0) {
						hits.add(new Hit(card, target, side, n));
					}
				}
			}
		}
		return hits;
	}

	static String nameOf(Hit hit) {
		return "%s → %s".formatted(hit.card().id(), label(hit.victim()));
	}

	private static List<Target> playerTargets(Card card) {
		List<Effect> targeted = card.effects() == null ? List.of()
				: card.effects().stream().filter(e -> e.scope() == EffectScope.TARGET).toList();
		if (targeted.isEmpty()) {
			return Arrays.asList((Target) null);
		}
		if (targeted.stream().allMatch(e -> e.kind() == EffectKind.DAMAGE || e.kind() == EffectKind.HEAL)) {
			return List.of(new Target.Player(Side.OPPONENT), new Target.Player(Side.PLAYER));
		}
		return List.of();
	}

	// Damage to `side`'s HP from the card's data, played by PLAYER.
	private static int damageTo(Card card, Target target, Side side) {
		int total = 0;
		if (card.ability() != null && card.ability().keyword() == AbilityKeyword.ON_PLAY_DAMAGE
				&& side == Side.OPPONENT) {
			total += card.ability().amount();
		}
		if (card.effects() != null) {
			for (Effect effect : card.effects()) {
				if (damagesPlayer(effect, target, side)) {
					total += effect.amount();
				}
			}
		}
		return total;
	}

	// Healing of `side`'s HP from the card's data, played by PLAYER.
	private static int healTo(Card card, Target target, Side side) {
		int total = 0;
		if (card.ability() != null && card.ability().keyword() == AbilityKeyword.HEAL && side == Side.PLAYER) {
			total += card.ability().amount();
		}
		if (card.effects() != null) {
			for (Effect effect : card.effects()) {
				if (effect.kind() == EffectKind.HEAL && reachesPlayer(effect.scope(), target, side)) {
					total += effect.amount();
				}
			}
		}
		return total;
	}

	private static boolean damagesPlayer(Effect effect, Target target, Side side) {
		return effect.kind() == EffectKind.PLAYER_DAMAGE && side == Side.OPPONENT
				|| effect.kind() == EffectKind.DAMAGE && reachesPlayer(effect.scope(), target, side);
	}

	// Whether a DAMAGE/HEAL scope reaches `side`'s HP, relative to PLAYER as the card's owner.
	private static boolean reachesPlayer(EffectScope scope, Target target, Side side) {
		return switch (scope) {
			case TARGET -> target instanceof Target.Player player && player.side() == side;
			case ENEMY_ALL -> side == Side.OPPONENT;
			case OWN_ALL -> side == Side.PLAYER;
			default -> false;
		};
	}

	// ---- Killing hit ----

	@ParameterizedTest(name = "{0}")
	@MethodSource("playerDamageHits")
	void aKillingHitEndsTheMatchForTheHitSideAndStopsTheCard(Hit hit) {
		assertKillingHitEndsTheMatch(hit);
	}

	/**
	 * A hit for exactly the victim's HP ends the match for the victim and stops the rest of the card; one HP more and
	 * the match goes on at HP 1. Shared with {@link GeneratedCardRulesTests}.
	 */
	static void assertKillingHitEndsTheMatch(Hit hit) {
		Card card = hit.card();
		String what = nameOf(hit);
		assertThat(damageTo(card, hit.target(), hit.victim().opponent()))
			.as("%s: karta rani tylko jednego gracza", what)
			.isZero();

		Match start = position(card, hit.victim(), hit.amount());
		Match after = play(start, hit);

		MatchResult expected = new MatchResult(hit.victim().opponent(), EndReason.HP_DEPLETED);
		assertThat(after.status()).as("%s: cios za dokładnie %d HP kończy partię", what, hit.amount())
			.isEqualTo(Status.FINISHED);
		assertThat(after.result()).as("%s: przegrywa gracz, którego HP spadło do 0", what).isEqualTo(expected);
		assertThat(after.side(hit.victim()).hp()).as("%s: HP przegranego ≤ 0", what).isLessThanOrEqualTo(0);

		// The effects after the killing one change nothing: the numbers are those of the card cut after it.
		Card cut = cutAfterLastPlayerDamage(card, hit.target(), hit.victim());
		assertThat(Snapshot.of(after))
			.as("%s: efekty po zabójczym (%d z %d) nic nie zmieniają", what, effectCount(cut), effectCount(card))
			.isEqualTo(ExpectedOutcome.afterPlay(Snapshot.of(start), Side.PLAYER, instance(CARD_ID, cut),
					hit.target()));
		assertThat(after.log()).as("%s: dziennik kończy się wpisem o końcu partii", what)
			.last()
			.isEqualTo(new MatchEvent.MatchEnded(Side.PLAYER, expected));
		assertThat(after.log()).as("%s: partia kończy się dokładnie raz", what)
			.filteredOn(MatchEvent.MatchEnded.class::isInstance)
			.hasSize(1);

		// One HP more: the match goes on at HP 1.
		Match survived = play(position(card, hit.victim(), hit.amount() + 1), hit);
		assertThat(survived.status()).as("%s: z HP %d partia trwa dalej", what, hit.amount() + 1)
			.isEqualTo(Status.IN_PROGRESS);
		assertThat(survived.result()).as("%s: partia w toku nie ma wyniku", what).isNull();
		assertThat(survived.side(hit.victim()).hp()).as("%s: z HP %d zostaje 1 HP", what, hit.amount() + 1)
			.isEqualTo(1);
	}

	@ParameterizedTest(name = "{0}")
	@MethodSource("playerDamageHits")
	void hpFallsBelowZeroWithoutAFloor(Hit hit) {
		String what = nameOf(hit);

		Match after = play(position(hit.card(), hit.victim(), 1), hit);

		assertThat(after.side(hit.victim()).hp()).as("%s: z HP 1 obrażenia %d dają HP %d (bez podłogi na 0)", what,
				hit.amount(), 1 - hit.amount())
			.isEqualTo(1 - hit.amount());
		assertThat(after.result()).as("%s: przegrywa gracz z HP ≤ 0", what)
			.isEqualTo(new MatchResult(hit.victim().opponent(), EndReason.HP_DEPLETED));
	}

	// The card with its effects up to and including the last one that damages `victim`'s HP.
	private static Card cutAfterLastPlayerDamage(Card card, Target target, Side victim) {
		if (card.effects() == null) {
			return card;
		}
		int last = -1;
		for (int i = 0; i < card.effects().size(); i++) {
			if (damagesPlayer(card.effects().get(i), target, victim)) {
				last = i;
			}
		}
		if (last < 0) {
			return card;
		}
		return new Card(card.id(), card.faction(), card.name(), card.type(), card.cost(), card.text(), card.attack(),
				card.health(), card.ability(), card.duration(), List.copyOf(card.effects().subList(0, last + 1)));
	}

	private static int effectCount(Card card) {
		return card.effects() == null ? 0 : card.effects().size();
	}

	// ---- Heal cap ----

	@ParameterizedTest(name = "{0}")
	@MethodSource("playerHeals")
	void healingStopsAt30(Hit heal) {
		assertHealingStopsAt30(heal);
	}

	/** From 29 and from 30 HP the heal ends at 30. Shared with {@link GeneratedCardRulesTests}. */
	static void assertHealingStopsAt30(Hit heal) {
		String what = nameOf(heal);
		for (int hp : new int[] { MAX_HP - 1, MAX_HP }) {
			Match after = play(position(heal.card(), heal.victim(), hp), heal);

			assertThat(after.side(heal.victim()).hp()).as("%s: leczenie %d z HP %d kończy na %d", what, heal.amount(),
					hp, MAX_HP)
				.isEqualTo(MAX_HP);
			assertThat(after.status()).as("%s: partia trwa dalej", what).isEqualTo(Status.IN_PROGRESS);
		}
	}

	// ---- DRAW ----

	@ParameterizedTest(name = "{0}")
	@MethodSource("drawCards")
	void drawBurnsOnAFullHandAndLosesOnAnEmptyDeck(Card card) {
		int n = drawCount(card);

		// The hand is full (10) at the moment of drawing: every drawn card is burned. The start hand holds 11 (the card
		// plus 10), which real play can't reach; it passes only because a play doesn't check the hand size.
		Match full = ENGINE.apply(drawPosition(card, HAND_LIMIT, DECK), Side.PLAYER, new Move.PlayCard(CARD_ID));
		assertThat(full.player().hand()).as("%s: przy pełnej ręce (10) ręka zostaje 10", card.id())
			.hasSize(HAND_LIMIT);
		assertThat(full.player().graveyard()).as("%s: wszystkie %d dobrane karty i zagrana karta idą na cmentarz",
				card.id(), n)
			.hasSize(n + 1);
		assertThat(full.player().deck()).as("%s: talia maleje o %d", card.id(), n).hasSize(DECK - n);

		// A hand of 10 with the card in it: the first card drawn fills it back to 10, the rest are burned.
		Match tenWithCard = ENGINE.apply(drawPosition(card, HAND_LIMIT - 1, DECK), Side.PLAYER,
				new Move.PlayCard(CARD_ID));
		assertThat(tenWithCard.player().hand()).as("%s: z ręką 10 (z tą kartą) ręka kończy na 10", card.id())
			.hasSize(HAND_LIMIT);
		assertThat(tenWithCard.player().graveyard())
			.as("%s: z ręką 10 (z tą kartą) %d dobrane karty spalone plus zagrana karta", card.id(), n - 1)
			.hasSize(n);

		// A deck shorter than n: the drawing side loses.
		Match empty = ENGINE.apply(drawPosition(card, 2, n - 1), Side.PLAYER, new Move.PlayCard(CARD_ID));
		assertThat(empty.status()).as("%s: talia %d < %d kończy partię", card.id(), n - 1, n)
			.isEqualTo(Status.FINISHED);
		assertThat(empty.result()).as("%s: przegrywa gracz, który dobiera z pustej talii", card.id())
			.isEqualTo(new MatchResult(Side.OPPONENT, EndReason.EMPTY_DECK));
		assertThat(empty.player().deck()).as("%s: talia jest pusta", card.id()).isEmpty();

		// A deck of exactly n: the match goes on with an empty deck.
		Match exact = ENGINE.apply(drawPosition(card, 2, n), Side.PLAYER, new Move.PlayCard(CARD_ID));
		assertThat(exact.status()).as("%s: talia dokładnie %d — partia trwa dalej", card.id(), n)
			.isEqualTo(Status.IN_PROGRESS);
		assertThat(exact.player().deck()).as("%s: talia dokładnie %d — po zagraniu talia jest pusta", card.id(), n)
			.isEmpty();
		assertThat(exact.player().hand()).as("%s: talia dokładnie %d — ręka rośnie o %d", card.id(), n, n)
			.hasSize(2 + n);
	}

	private static int drawCount(Card card) {
		return card.effects()
			.stream()
			.filter(effect -> effect.kind() == EffectKind.DRAW)
			.mapToInt(Effect::amount)
			.sum();
	}

	// PLAYER to move with the card plus `otherCards` fillers in hand and `deck` fillers in the deck; empty boards.
	private static Match drawPosition(Card card, int otherCards, int deck) {
		return match(
				side().hp(UNTOUCHED_HP)
					.budget(card.cost())
					.hand(instance(CARD_ID, card))
					.hand(filler(100, otherCards))
					.deck(filler(200, deck)),
				side().hp(UNTOUCHED_HP).hand(filler(300, 2)).deck(filler(400, DECK)));
	}

	// ---- Budget effects ----

	@ParameterizedTest(name = "{0}")
	@MethodSource("budgetGainCards")
	void budgetGainStopsAt10(Card card) {
		// Near the cap: after paying the cost the current budget is 9 (or less for a card costing more than 1).
		int startCurrent = Math.min(9 + card.cost(), BUDGET_CAP);
		int gain = card.effects().stream().filter(effect -> effect.kind() == EffectKind.BUDGET_GAIN)
			.mapToInt(Effect::amount).sum();
		int expected = Math.min(startCurrent - card.cost() + gain, BUDGET_CAP);
		Match start = budgetPosition(card, startCurrent, BUDGET_CAP);

		Match after = ENGINE.apply(start, Side.PLAYER, new Move.PlayCard(CARD_ID));

		assertThat(after.player().budgetCurrent())
			.as("%s: BUDŻET z bieżącego %d (+%d) kończy na %d", card.id(), startCurrent - card.cost(), gain, expected)
			.isEqualTo(expected);
		assertThat(after.player().budgetMax()).as("%s: BUDŻET nie zmienia maksimum", card.id())
			.isEqualTo(BUDGET_CAP);
	}

	@ParameterizedTest(name = "{0}")
	@MethodSource("budgetMaxCards")
	void budgetMaxStopsAt10(Card card) {
		Match start = budgetPosition(card, BUDGET_CAP, BUDGET_CAP);

		Match after = ENGINE.apply(start, Side.PLAYER, new Move.PlayCard(CARD_ID));

		assertThat(after.player().budgetMax()).as("%s: BUDŻET MAKS z maksimum %d zostaje %d", card.id(), BUDGET_CAP,
				BUDGET_CAP)
			.isEqualTo(BUDGET_CAP);
		assertThat(after.player().budgetCurrent()).as("%s: BUDŻET MAKS nie zmienia bieżącego (%d − koszt %d)",
				card.id(), BUDGET_CAP, card.cost())
			.isEqualTo(BUDGET_CAP - card.cost());
	}

	private static Match budgetPosition(Card card, int current, int max) {
		return match(
				side().hp(UNTOUCHED_HP)
					.budget(current, max)
					.hand(instance(CARD_ID, card))
					.deck(filler(200, DECK))
					.board(ready(OWN_CHARACTER)),
				side().hp(UNTOUCHED_HP).deck(filler(400, DECK)).board(ready(ENEMY_CHARACTER)));
	}

	// ---- Full board ----

	@ParameterizedTest(name = "{0}")
	@MethodSource("characters")
	void aFullBoardRejectsTheCharacter(Card card) {
		BoardCharacter[] full = new BoardCharacter[BOARD_LIMIT];
		for (int i = 0; i < BOARD_LIMIT; i++) {
			full[i] = ready(OWN_CHARACTER + i);
		}
		Match start = match(
				side().hp(UNTOUCHED_HP).budget(card.cost()).hand(instance(CARD_ID, card)).deck(filler(200, DECK))
					.board(full),
				side().hp(UNTOUCHED_HP).deck(filler(400, DECK)));

		assertThatThrownBy(() -> ENGINE.apply(start, Side.PLAYER, new Move.PlayCard(CARD_ID)))
			.as("%s: przy %d własnych postaciach zagranie jest odrzucone", card.id(), BOARD_LIMIT)
			.isInstanceOf(IllegalMoveException.class);
		assertThat(ENGINE.legalMoves(start, Side.PLAYER))
			.as("%s: przy pełnym stole karty nie ma wśród dozwolonych ruchów", card.id())
			.noneMatch(move -> move instanceof Move.PlayCard play && play.instanceId() == CARD_ID);
	}

	// ---- Finished match ----

	@ParameterizedTest(name = "{0}")
	@MethodSource("allCards")
	void aFinishedMatchRejectsThePlay(Card card) {
		Match live = budgetPosition(card, card.cost(), card.cost());
		// Every play of the card that is legal while the match is in progress.
		List<Move> plays = ENGINE.legalMoves(live, Side.PLAYER)
			.stream()
			.filter(move -> move instanceof Move.PlayCard play && play.instanceId() == CARD_ID)
			.toList();
		assertThat(plays).as("%s: w trwającej partii kartę można zagrać", card.id()).isNotEmpty();

		Match finished = finished(live, new MatchResult(Side.OPPONENT, EndReason.HP_DEPLETED));
		for (Move play : plays) {
			assertThatThrownBy(() -> ENGINE.apply(finished, Side.PLAYER, play))
				.as("%s: w zakończonej partii zagranie %s jest odrzucone", card.id(), play)
				.isInstanceOf(IllegalMoveException.class);
		}
		assertThat(ENGINE.legalMoves(finished, Side.PLAYER)).as("%s: zakończona partia nie ma dozwolonych ruchów",
				card.id())
			.isEmpty();
	}

	// ---- Turn start ----

	@ParameterizedTest(name = "{0}")
	@MethodSource("characters")
	void theOwnersNextTurnStartsByThePrdRules(Card card) {
		// Below the cap the maximum grows by 1; at the cap it stays 10. The current budget refills to the maximum.
		for (int max : new int[] { 3, BUDGET_CAP }) {
			int grown = Math.min(max + 1, BUDGET_CAP);
			Match start = opponentTurn(card, max);
			int damage = boardCharacter(start, CARD_ID).damage();

			Match turn = ENGINE.apply(start, Side.OPPONENT, new Move.EndTurn());

			assertThat(turn.activeSide()).as("%s: tura właściciela się zaczęła", card.id()).isEqualTo(Side.PLAYER);
			assertThat(boardCharacter(turn, CARD_ID).damage())
				.as("%s: obrażenia postaci (%d) są wyczyszczone", card.id(), damage)
				.isZero();
			assertThatCode(() -> ENGINE.apply(turn, Side.PLAYER, new Move.Attack(CARD_ID, null)))
				.as("%s: postać, która już atakowała, znów może atakować", card.id())
				.doesNotThrowAnyException();
			assertThat(ENGINE.apply(turn, Side.PLAYER, new Move.Attack(CARD_ID, null)).opponent().hp())
				.as("%s: atak zadaje przeciwnikowi atak postaci (%d)", card.id(), card.attack())
				.isEqualTo(UNTOUCHED_HP - card.attack());
			assertThat(turn.player().hand()).as("%s: właściciel dobiera 1 kartę", card.id()).hasSize(2 + 1);
			assertThat(turn.player().deck()).as("%s: talia maleje o 1", card.id()).hasSize(DECK - 1);
			assertThat(turn.player().budgetMax()).as("%s: maksymalny budżet %d rośnie do %d", card.id(), max, grown)
				.isEqualTo(grown);
			assertThat(turn.player().budgetCurrent()).as("%s: bieżący budżet odnawia się do %d", card.id(), grown)
				.isEqualTo(grown);
		}
	}

	/**
	 * Turn 2, OPPONENT to move with nothing on its board. PLAYER's board holds the card as a character that entered
	 * last turn, has attacked and was wounded down to 1 health (a 1-health character can carry no damage). PLAYER
	 * spent its budget (0/{@code max}), holds 2 fillers and has a deck of 5.
	 */
	private static Match opponentTurn(Card card, int max) {
		BoardCharacter played = new BoardCharacter(instance(CARD_ID, card), card.health() - 1, true, true);
		return match(2, Side.OPPONENT,
				side().hp(UNTOUCHED_HP).budget(0, max).hand(filler(100, 2)).deck(filler(200, DECK)).board(played),
				side().hp(UNTOUCHED_HP).budget(1, 1).hand(filler(300, 2)).deck(filler(400, DECK)));
	}

	// ---- Positions ----

	/**
	 * PLAYER to move at turn 1 with the card in hand and exactly its cost in budget; {@code side} starts at {@code hp},
	 * the other player at 20. Two fillers in each hand, decks of five, empty boards (no character affects the HP).
	 */
	private static Match position(Card card, Side side, int hp) {
		return match(
				side().hp(side == Side.PLAYER ? hp : UNTOUCHED_HP)
					.budget(card.cost())
					.hand(instance(CARD_ID, card))
					.hand(filler(100, 2))
					.deck(filler(200, DECK)),
				side().hp(side == Side.OPPONENT ? hp : UNTOUCHED_HP).hand(filler(300, 2)).deck(filler(400, DECK)));
	}

	private static Match play(Match start, Hit hit) {
		return ENGINE.apply(start, Side.PLAYER, new Move.PlayCard(CARD_ID, hit.target()));
	}

	private static BoardCharacter ready(int id) {
		return new BoardCharacter(character(id, 1, 1, 9, null), 0, false, false);
	}

	private static BoardCharacter boardCharacter(Match match, int id) {
		return match.player()
			.board()
			.stream()
			.filter(c -> c.instance().instanceId() == id)
			.findFirst()
			.orElseThrow(() -> new AssertionError("Postaci %d nie ma na stole gracza".formatted(id)));
	}

	private static String label(Side side) {
		return side == Side.PLAYER ? "własny gracz" : "przeciwnik";
	}

}
