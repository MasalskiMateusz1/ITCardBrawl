package com.example.itcardbrawl.game;

import static com.example.itcardbrawl.game.MatchStates.ENGINE;
import static com.example.itcardbrawl.game.MatchStates.character;
import static com.example.itcardbrawl.game.MatchStates.endTurns;
import static com.example.itcardbrawl.game.MatchStates.filler;
import static com.example.itcardbrawl.game.MatchStates.instance;
import static com.example.itcardbrawl.game.MatchStates.match;
import static com.example.itcardbrawl.game.MatchStates.side;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.fail;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Stream;

import com.example.itcardbrawl.game.ExpectedOutcome.Snapshot;
import com.example.itcardbrawl.game.Match.Side;
import com.example.itcardbrawl.game.Match.Status;

import org.junit.jupiter.api.Named;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

/**
 * Every catalog card does what its data says. From the reference position the card is played and the resulting
 * numbers are compared with {@link ExpectedOutcome}; modifiers and keywords are checked by the move that reveals them.
 * Expected values come only from the card's data and literals, never from engine helpers ({@code legalMoves} only
 * picks targets and attacks).
 */
class CardRulesTests {

	private static final int START_HP = 20;

	/** The played card; hand fillers, decks and boards use other ids. */
	private static final int CARD_ID = 1;

	private static final int OWN_CHARACTER = 10;

	private static final int ENEMY_CHARACTER = 20;

	/** An attacker added to a board for a reveal, and a character added as just entered. */
	private static final int ATTACKER_ID = 50;

	private static final int FRESH_ID = 60;

	/** Characters added to a board to be defeated, or not, at once by a negative HEALTH. */
	private static final int FRAGILE_ID = 70;

	private static final int ATTACKER_HEALTH = 99;

	/** Attack of the reference board characters. */
	private static final int BOARD_ATTACK = 3;

	/** Damage on every reference board character, so a heal on a character shows. */
	private static final int WOUND = 1;

	/** Health of the reference board characters: above the catalog's largest damage plus 1, so nobody dies. */
	private static final int BOARD_HEALTH = largestDamage() + 2;

	// ---- Source ----

	@Test
	void sourceHoldsEveryCatalogCardIncludingOffDeck() {
		List<String> ids = CatalogCards.all().map(Card::id).toList();

		assertThat(ids).as("źródło kart: cały katalog, także karty spoza talii").hasSizeGreaterThanOrEqualTo(31)
			.doesNotHaveDuplicates()
			.contains("neu-daily-standup");
	}

	static Stream<Arguments> allCards() {
		return named(CatalogCards.nonEmpty("wszystkie karty", CatalogCards.all()));
	}

	static Stream<Arguments> modifierAndKeywordCards() {
		return named(CatalogCards.nonEmpty("karty z modyfikatorem lub słowem kluczowym",
				CatalogCards.withModifierOrKeyword()));
	}

	private static Stream<Arguments> named(List<Card> cards) {
		return cards.stream().map(card -> Arguments.of(Named.of(card.id(), card)));
	}

	// ---- Cost and immediate effects ----

	@ParameterizedTest(name = "{0}")
	@MethodSource("allCards")
	void eachCardDoesExactlyWhatItsDataSays(Card card) {
		assertDoesExactlyWhatItsDataSays(card);
	}

	/**
	 * From the reference position the card costs exactly its cost and changes the numbers exactly as
	 * {@link ExpectedOutcome} says, once per kind of legal target; with one budget short of the cost it is rejected and
	 * nothing changes. Shared with {@link GeneratedCardRulesTests}.
	 */
	static void assertDoesExactlyWhatItsDataSays(Card card) {
		Match start = reference(card, card.cost());
		Snapshot before = Snapshot.of(start);
		List<Target> targets = targetsByKind(start, card);

		for (Target target : targets) {
			String where = describe(start, target);
			Match after = ENGINE.apply(start, Side.PLAYER, new Move.PlayCard(CARD_ID, target));

			assertThat(Snapshot.of(after))
				.as("%s (cel: %s): koszt i efekty zmieniają liczby dokładnie tak, jak mówią dane karty", card.id(),
						where)
				.isEqualTo(ExpectedOutcome.afterPlay(before, Side.PLAYER, instance(CARD_ID, card), target));
			assertThat(after.status()).as("%s (cel: %s): partia trwa dalej", card.id(), where)
				.isEqualTo(Status.IN_PROGRESS);
			assertCardsConserved(card, start, after, where);
		}

		// Unaffordable: one short of the cost, the play is rejected and nothing changes.
		Match poor = reference(card, card.cost() - 1);
		Match untouched = new Match(poor.id(), poor.turnNumber(), poor.activeSide(), poor.player(), poor.opponent(),
				poor.status(), poor.result(), poor.log());
		Target target = targets.getFirst();
		assertThatThrownBy(() -> ENGINE.apply(poor, Side.PLAYER, new Move.PlayCard(CARD_ID, target)))
			.as("%s: przy budżecie o 1 mniejszym niż koszt zagranie jest odrzucone", card.id())
			.isInstanceOf(IllegalMoveException.class);
		assertThat(poor).as("%s: odrzucone zagranie nie zmienia partii", card.id()).isEqualTo(untouched);
		assertThat(ENGINE.legalMoves(poor, Side.PLAYER))
			.as("%s: karty bez wystarczającego budżetu nie ma wśród dozwolonych ruchów", card.id())
			.noneMatch(move -> move instanceof Move.PlayCard play && play.instanceId() == CARD_ID);
	}

	// ---- Modifiers and keywords ----

	@ParameterizedTest(name = "{0}")
	@MethodSource("modifierAndKeywordCards")
	void eachModifierAndKeywordShowsInTheMoveThatRevealsIt(Card card) {
		assertModifiersAndKeywordsShow(card);
	}

	/**
	 * Every modifier effect or keyword ability of the card shows in the move that reveals it, for every character it
	 * reaches, and an event lasts exactly its duration. Shared with {@link GeneratedCardRulesTests}.
	 */
	static void assertModifiersAndKeywordsShow(Card card) {
		if (card.type() == CardType.CHARACTER) {
			switch (card.ability().keyword()) {
				case GUARD -> guardKeyword(card);
				case RUSH -> rushKeyword(card);
				case OVERTIME -> overtimeKeyword(card);
				default -> fail("%s: %s nie jest słowem kluczowym", card.id(), card.ability().keyword());
			}
			return;
		}
		List<Effect> modifiers = card.effects().stream().filter(effect -> effect.kind().modifier()).toList();
		assertThat(modifiers).as("%s: karta ma modyfikator", card.id()).isNotEmpty();
		for (Effect effect : modifiers) {
			for (Affected affected : affected(card, effect)) {
				Match afterPlay = ENGINE.apply(reference(card, card.cost()), Side.PLAYER,
						new Move.PlayCard(CARD_ID, affected.playTarget()));
				switch (effect.kind()) {
					case ATTACK -> attackModifier(card, effect, affected, afterPlay);
					case HEALTH -> healthModifier(card, effect, affected, afterPlay);
					case GUARD -> guardAura(card, affected, afterPlay);
					case RUSH -> rushAura(card, affected, afterPlay);
					case TRAP -> trap(card, affected, afterPlay);
					default -> fail("%s: %s nie jest modyfikatorem", card.id(), effect.kind());
				}
				assertLastsExactlyItsDuration(card, afterPlay);
			}
		}
	}

	// ATTACK n: an affected ready character's attack deals max(0, base + n); after expiry the same move deals base.
	private static void attackModifier(Card card, Effect effect, Affected affected, Match afterPlay) {
		Side side = affected.side();
		Match active = turnOf(afterPlay, side);
		Move.Attack move = chooseAttack(active, side, affected.characterId());
		String what = move.targetId() == null ? "graczowi" : "postaci";

		assertThat(damageDealt(active, side, move))
			.as("%s: ATAK %+d — atak zadaje %s max(0, %d %+d) obrażeń", card.id(), effect.amount(), what,
					BOARD_ATTACK, effect.amount())
			.isEqualTo(Math.max(0, BOARD_ATTACK + effect.amount()));

		Match expired = turnOf(expired(card, afterPlay), side);
		assertThat(damageDealt(expired, side, move))
			.as("%s: po wygaśnięciu ten sam atak zadaje %s bazowe %d obrażeń", card.id(), what, BOARD_ATTACK)
			.isEqualTo(BOARD_ATTACK);
	}

	// HEALTH n > 0: the affected character survives exactly health - 1 + n damage and falls to health + n; after expiry
	// the same health - 1 + n damage defeats it.
	private static void healthModifier(Card card, Effect effect, Affected affected, Match afterPlay) {
		int n = effect.amount();
		if (n < 0) {
			negativeHealthModifier(card, effect, affected, afterPlay);
			return;
		}
		Side side = affected.side();
		int id = affected.characterId();
		Match active = turnOf(afterPlay, side.opponent());
		int lethal = BOARD_HEALTH + n - boardCharacter(active, side, id).damage();

		assertThat(survives(active, side, id, lethal - 1))
			.as("%s: ZDROWIE %+d — postać przeżywa %d obrażeń", card.id(), n, BOARD_HEALTH - 1 + n)
			.isTrue();
		assertThat(survives(active, side, id, lethal))
			.as("%s: ZDROWIE %+d — postać pada od %d obrażeń", card.id(), n, BOARD_HEALTH + n)
			.isFalse();

		Match expired = turnOf(expired(card, afterPlay), side.opponent());
		int baseHit = BOARD_HEALTH + n - 1 - boardCharacter(expired, side, id).damage();
		assertThat(survives(expired, side, id, baseHit))
			.as("%s: po wygaśnięciu postać pada od %d obrażeń (bazowe zdrowie %d)", card.id(), BOARD_HEALTH - 1 + n,
					BOARD_HEALTH)
			.isFalse();
	}

	// HEALTH n < 0: a character with health <= |n| is defeated at once, one with |n| + 1 is not; a reference character
	// survives exactly health - 1 + n damage and falls to health + n; after expiry it survives that hit again.
	private static void negativeHealthModifier(Card card, Effect effect, Affected affected, Match afterPlay) {
		int n = effect.amount();
		Side side = affected.side();
		for (int health : new int[] { -n, -n + 1 }) {
			int id = health == -n ? FRAGILE_ID : FRAGILE_ID + 1;
			Match start = withCharacter(reference(card, card.cost()), side,
					new BoardCharacter(character(id, 1, BOARD_ATTACK, health, null), 0, false, false));
			Target target = affected.playTarget() == null ? null : new Target.Character(id);
			Match after = ENGINE.apply(start, Side.PLAYER, new Move.PlayCard(CARD_ID, target));
			boolean onBoard = after.side(side).board().stream().anyMatch(c -> c.instance().instanceId() == id);
			if (health <= -n) {
				assertThat(onBoard).as("%s: ZDROWIE %d — postać o zdrowiu %d pada od razu", card.id(), n, health)
					.isFalse();
				assertThat(after.side(side).graveyard()).as("%s: pokonana postać trafia na cmentarz", card.id())
					.anyMatch(instance -> instance.instanceId() == id);
			}
			else {
				assertThat(onBoard).as("%s: ZDROWIE %d — postać o zdrowiu %d zostaje na stole", card.id(), n, health)
					.isTrue();
			}
			assertThat(after.status()).as("%s: partia trwa dalej", card.id()).isEqualTo(Status.IN_PROGRESS);
		}

		int id = affected.characterId();
		Match active = turnOf(afterPlay, side.opponent());
		int lethal = BOARD_HEALTH + n - boardCharacter(active, side, id).damage();
		assertThat(survives(active, side, id, lethal - 1))
			.as("%s: ZDROWIE %d — postać przeżywa %d obrażeń", card.id(), n, BOARD_HEALTH - 1 + n)
			.isTrue();
		assertThat(survives(active, side, id, lethal))
			.as("%s: ZDROWIE %d — postać pada od %d obrażeń", card.id(), n, BOARD_HEALTH + n)
			.isFalse();

		Match expired = turnOf(expired(card, afterPlay), side.opponent());
		int damage = boardCharacter(expired, side, id).damage();
		assertThat(survives(expired, side, id, BOARD_HEALTH + n - damage))
			.as("%s: po wygaśnięciu postać przeżywa %d obrażeń (bazowe zdrowie %d)", card.id(), BOARD_HEALTH + n,
					BOARD_HEALTH)
			.isTrue();
		assertThat(survives(expired, side, id, BOARD_HEALTH - damage))
			.as("%s: po wygaśnięciu postać pada od %d obrażeń", card.id(), BOARD_HEALTH)
			.isFalse();
	}

	// GUARD aura: the other side can't attack the player, but can attack the guarded character; after expiry the
	// player is open again.
	private static void guardAura(Card card, Affected affected, Match afterPlay) {
		Side attacking = affected.side().opponent();
		Match active = turnOf(afterPlay, attacking);
		int attacker = firstCharacter(attacking);

		assertRejected(active, attacking, new Move.Attack(attacker, null),
				"%s: OCHRONA — atak na gracza jest odrzucony".formatted(card.id()));
		assertAccepted(active, attacking, new Move.Attack(attacker, affected.characterId()),
				"%s: OCHRONA — atak na postać z Ochroną jest dozwolony".formatted(card.id()));

		Match expired = turnOf(expired(card, afterPlay), attacking);
		assertAccepted(expired, attacking, new Move.Attack(attacker, null),
				"%s: po wygaśnięciu atak na gracza jest dozwolony".formatted(card.id()));
	}

	// RUSH aura: a character that entered this turn may attack; without the card, and after expiry, it may not.
	private static void rushAura(Card card, Affected affected, Match afterPlay) {
		Side side = affected.side();
		Match active = withFresh(turnOf(afterPlay, side), affected);
		Move.Attack move = chooseAttack(active, side, freshId(affected));
		assertAccepted(active, side, move,
				"%s: SZARŻA — postać zagrana w tej turze może atakować".formatted(card.id()));

		Match control = withFresh(turnOf(reference(card, card.cost()), side), affected);
		assertRejected(control, side, move,
				"%s: bez karty postać zagrana w tej turze nie może atakować".formatted(card.id()));

		Match expired = withFresh(turnOf(expired(card, afterPlay), side), affected);
		assertRejected(expired, side, move,
				"%s: po wygaśnięciu postać zagrana w tej turze nie może atakować".formatted(card.id()));
	}

	// TRAP: the trapped character can't attack and is no attack target for the enemy; after expiry it attacks again.
	private static void trap(Card card, Affected affected, Match afterPlay) {
		Side side = affected.side();
		int trapped = affected.characterId();
		Move.Attack ownAttack = new Move.Attack(trapped, null);

		assertRejected(turnOf(afterPlay, side), side, ownAttack,
				"%s: PUŁAPKA — uwięziona postać %d nie może atakować".formatted(card.id(), trapped));
		Match enemyTurn = turnOf(afterPlay, side.opponent());
		assertThat(ENGINE.legalMoves(enemyTurn, side.opponent()))
			.as("%s: PUŁAPKA — uwięziona postać %d nie jest dozwolonym celem ataku", card.id(), trapped)
			.noneMatch(move -> move instanceof Move.Attack attack && attack.targetId() != null
					&& attack.targetId() == trapped);
		assertRejected(enemyTurn, side.opponent(), new Move.Attack(firstCharacter(side.opponent()), trapped),
				"%s: PUŁAPKA — atak na uwięzioną postać %d jest odrzucony".formatted(card.id(), trapped));

		assertAccepted(turnOf(reference(card, card.cost()), side), side, ownAttack,
				"%s: bez karty postać %d może atakować".formatted(card.id(), trapped));
		assertAccepted(turnOf(expired(card, afterPlay), side), side, ownAttack,
				"%s: po wygaśnięciu postać %d znów może atakować".formatted(card.id(), trapped));
	}

	// GUARD keyword: the enemy can't attack the player or another character, but can attack the guard.
	private static void guardKeyword(Card card) {
		Match afterPlay = ENGINE.apply(reference(card, card.cost()), Side.PLAYER, new Move.PlayCard(CARD_ID));
		Match enemyTurn = turnOf(afterPlay, Side.OPPONENT);
		int attacker = firstCharacter(Side.OPPONENT);

		assertRejected(enemyTurn, Side.OPPONENT, new Move.Attack(attacker, null),
				"%s: OCHRONA — atak na gracza jest odrzucony".formatted(card.id()));
		assertRejected(enemyTurn, Side.OPPONENT, new Move.Attack(attacker, OWN_CHARACTER),
				"%s: OCHRONA — atak na postać bez Ochrony jest odrzucony".formatted(card.id()));
		assertAccepted(enemyTurn, Side.OPPONENT, new Move.Attack(attacker, CARD_ID),
				"%s: OCHRONA — atak na postać z Ochroną jest dozwolony".formatted(card.id()));
	}

	// RUSH keyword: the card attacks the turn it is played; the same character without the ability can't.
	private static void rushKeyword(Card card) {
		Match afterPlay = ENGINE.apply(reference(card, card.cost()), Side.PLAYER, new Move.PlayCard(CARD_ID));
		Move.Attack move = new Move.Attack(CARD_ID, null);

		assertThat(damageDealt(afterPlay, Side.PLAYER, move))
			.as("%s: SZARŻA — postać atakuje w turze zagrania i zadaje swój atak", card.id())
			.isEqualTo(card.attack());

		Card withoutAbility = new Card(card.id(), card.faction(), card.name(), card.type(), card.cost(), card.text(),
				card.attack(), card.health(), null, card.duration(), card.effects());
		Match control = withCharacter(reference(card, card.cost()), Side.PLAYER,
				fresh(instance(FRESH_ID, withoutAbility)));
		assertRejected(control, Side.PLAYER, new Move.Attack(FRESH_ID, null),
				"%s: bez Szarży ta sama postać nie atakuje w turze zagrania".formatted(card.id()));
	}

	// OVERTIME: after the owner's end of turn the opponent loses 1 HP per OVERTIME character.
	private static void overtimeKeyword(Card card) {
		Match afterPlay = ENGINE.apply(reference(card, card.cost()), Side.PLAYER, new Move.PlayCard(CARD_ID));
		int hpBefore = afterPlay.opponent().hp();

		assertThat(endTurns(afterPlay, 1).opponent().hp())
			.as("%s: NADGODZINY — po końcu tury właściciela przeciwnik traci 1 HP", card.id())
			.isEqualTo(hpBefore - 1);
		assertThat(endTurns(reference(card, card.cost()), 1).opponent().hp())
			.as("%s: bez postaci z Nadgodzinami koniec tury nie zmienia HP przeciwnika", card.id())
			.isEqualTo(START_HP);
	}

	// The event is still active on the turn before its owner's duration-th next turn, and gone from that turn on.
	private static void assertLastsExactlyItsDuration(Card card, Match afterPlay) {
		Match lastTurn = endTurns(afterPlay, 2 * card.duration() - 1);
		assertThat(lastTurn.player().activeEvents()).as("%s: wydarzenie trwa przed %d. kolejną turą właściciela",
				card.id(), card.duration())
			.anyMatch(event -> event.instance().instanceId() == CARD_ID);
		Match expired = expired(card, afterPlay);
		assertThat(expired.player().activeEvents()).as("%s: wydarzenie wygasa po %d turach właściciela", card.id(),
				card.duration())
			.noneMatch(event -> event.instance().instanceId() == CARD_ID);
		assertThat(expired.player().graveyard()).as("%s: wygasłe wydarzenie trafia na cmentarz", card.id())
			.anyMatch(instance -> instance.instanceId() == CARD_ID);
	}

	// ---- Reference position ----

	/**
	 * PLAYER to move at turn 1: both players at 20 HP; PLAYER's budget {@code budget}/{@code budget}; the card plus two
	 * fillers in hand; decks of five fillers; two ready characters without ability on each board, wounded by 1; no
	 * active events.
	 */
	private static Match reference(Card card, int budget) {
		return match(
				side().hp(START_HP)
					.budget(budget)
					.hand(instance(CARD_ID, card))
					.hand(filler(2, 2))
					.deck(filler(100, 5))
					.board(wounded(OWN_CHARACTER), wounded(OWN_CHARACTER + 1)),
				side().hp(START_HP)
					.hand(filler(200, 2))
					.deck(filler(300, 5))
					.board(wounded(ENEMY_CHARACTER), wounded(ENEMY_CHARACTER + 1)));
	}

	private static BoardCharacter wounded(int id) {
		return new BoardCharacter(plainCharacter(id), WOUND, false, false);
	}

	private static CardInstance plainCharacter(int id) {
		return character(id, 1, BOARD_ATTACK, BOARD_HEALTH, null);
	}

	private static BoardCharacter fresh(CardInstance instance) {
		return new BoardCharacter(instance, 0, true, false);
	}

	private static int firstCharacter(Side side) {
		return side == Side.PLAYER ? OWN_CHARACTER : ENEMY_CHARACTER;
	}

	// The largest total DAMAGE one catalog card deals to a character.
	private static int largestDamage() {
		return CatalogCards.all()
			.filter(card -> card.effects() != null)
			.mapToInt(card -> card.effects()
				.stream()
				.filter(effect -> effect.kind() == EffectKind.DAMAGE)
				.mapToInt(Effect::amount)
				.sum())
			.max()
			.orElseThrow();
	}

	// ---- Targets ----

	private enum TargetKind {

		OWN_PLAYER("własny gracz"),
		ENEMY_PLAYER("przeciwnik"),
		OWN_CHARACTER("własna postać"),
		ENEMY_CHARACTER("postać przeciwnika");

		private final String label;

		TargetKind(String label) {
			this.label = label;
		}

	}

	/**
	 * Without a TARGET effect: one run with no target. With one: one target per kind, picked from {@code legalMoves}.
	 * The kinds come from the effect table: characters of both sides always, players only when every TARGET effect is
	 * DAMAGE or HEAL.
	 */
	private static List<Target> targetsByKind(Match start, Card card) {
		if (card.effects() == null || card.effects().stream().noneMatch(e -> e.scope() == EffectScope.TARGET)) {
			return Arrays.asList((Target) null);
		}
		Map<TargetKind, Target> byKind = new LinkedHashMap<>();
		for (Move move : ENGINE.legalMoves(start, Side.PLAYER)) {
			if (move instanceof Move.PlayCard play && play.instanceId() == CARD_ID) {
				byKind.putIfAbsent(kindOf(start, play.target()), play.target());
			}
		}
		Set<TargetKind> expected = EnumSet.of(TargetKind.OWN_CHARACTER, TargetKind.ENEMY_CHARACTER);
		boolean hitsPlayers = card.effects()
			.stream()
			.filter(e -> e.scope() == EffectScope.TARGET)
			.allMatch(e -> e.kind() == EffectKind.DAMAGE || e.kind() == EffectKind.HEAL);
		if (hitsPlayers) {
			expected.addAll(EnumSet.of(TargetKind.OWN_PLAYER, TargetKind.ENEMY_PLAYER));
		}
		assertThat(byKind.keySet()).as("%s: dozwolone rodzaje celów zgodne z tabelą efektów", card.id())
			.containsExactlyInAnyOrderElementsOf(expected);
		return List.copyOf(byKind.values());
	}

	private static TargetKind kindOf(Match match, Target target) {
		return switch (target) {
			case Target.Player player -> player.side() == Side.PLAYER ? TargetKind.OWN_PLAYER : TargetKind.ENEMY_PLAYER;
			case Target.Character character -> match.player()
				.board()
				.stream()
				.anyMatch(c -> c.instance().instanceId() == character.instanceId()) ? TargetKind.OWN_CHARACTER
						: TargetKind.ENEMY_CHARACTER;
		};
	}

	private static String describe(Match match, Target target) {
		return target == null ? "brak" : kindOf(match, target).label;
	}

	/** A character the modifier reaches, and the target to play the card at (null without a TARGET effect). */
	private record Affected(Side side, int characterId, Target playTarget) {
	}

	private static List<Affected> affected(Card card, Effect effect) {
		return switch (effect.scope()) {
			case OWN_BOARD -> List.of(new Affected(Side.PLAYER, OWN_CHARACTER, null));
			case ENEMY_BOARD -> List.of(new Affected(Side.OPPONENT, ENEMY_CHARACTER, null));
			case ALL_BOARDS -> List.of(new Affected(Side.PLAYER, OWN_CHARACTER, null),
					new Affected(Side.OPPONENT, ENEMY_CHARACTER, null));
			case TARGET -> {
				// One character of each side, chosen from the legal plays.
				Match start = reference(card, card.cost());
				List<Affected> result = new ArrayList<>();
				for (Side side : Side.values()) {
					ENGINE.legalMoves(start, Side.PLAYER)
						.stream()
						.filter(move -> move instanceof Move.PlayCard play && play.instanceId() == CARD_ID
								&& play.target() instanceof Target.Character)
						.map(move -> (Target.Character) ((Move.PlayCard) move).target())
						.filter(target -> start.side(side)
							.board()
							.stream()
							.anyMatch(c -> c.instance().instanceId() == target.instanceId()))
						.findFirst()
						.ifPresent(target -> result.add(new Affected(side, target.instanceId(), target)));
				}
				assertThat(result).as("%s: postać każdej strony jest dozwolonym celem", card.id()).hasSize(2);
				yield result;
			}
			default -> throw new IllegalArgumentException("A modifier does not use scope " + effect.scope());
		};
	}

	// ---- Moves ----

	private static Match turnOf(Match match, Side side) {
		return match.activeSide() == side ? match : endTurns(match, 1);
	}

	// The owner's events tick at the start of the owner's turns: after `duration` of them the event is gone.
	private static Match expired(Card card, Match afterPlay) {
		return endTurns(afterPlay, 2 * card.duration());
	}

	// An attack by `attackerId`: on the player when that is legal, otherwise on the first legal character target.
	private static Move.Attack chooseAttack(Match match, Side side, int attackerId) {
		List<Move.Attack> attacks = ENGINE.legalMoves(match, side)
			.stream()
			.filter(move -> move instanceof Move.Attack attack && attack.attackerId() == attackerId)
			.map(Move.Attack.class::cast)
			.toList();
		assertThat(attacks).as("postać %d może zaatakować", attackerId).isNotEmpty();
		return attacks.stream().filter(attack -> attack.targetId() == null).findFirst().orElse(attacks.getFirst());
	}

	// HP the defending player lost, or damage the attacked character took.
	private static int damageDealt(Match before, Side attacking, Move.Attack move) {
		Match after = ENGINE.apply(before, attacking, move);
		Side defending = attacking.opponent();
		if (move.targetId() == null) {
			return before.side(defending).hp() - after.side(defending).hp();
		}
		return boardCharacter(after, defending, move.targetId()).damage()
				- boardCharacter(before, defending, move.targetId()).damage();
	}

	// Whether character `id` of `side` is still on the board after an added attacker with `attack` hits it.
	private static boolean survives(Match match, Side side, int id, int attack) {
		Side attacking = side.opponent();
		BoardCharacter attacker = new BoardCharacter(character(ATTACKER_ID, 1, attack, ATTACKER_HEALTH, null), 0,
				false, false);
		Match after = ENGINE.apply(withCharacter(match, attacking, attacker), attacking,
				new Move.Attack(ATTACKER_ID, id));
		return after.side(side).board().stream().anyMatch(c -> c.instance().instanceId() == id);
	}

	private static BoardCharacter boardCharacter(Match match, Side side, int id) {
		return match.side(side)
			.board()
			.stream()
			.filter(c -> c.instance().instanceId() == id)
			.findFirst()
			.orElseThrow(() -> new AssertionError("Postaci %d nie ma na stole strony %s".formatted(id, side)));
	}

	/**
	 * A character of the affected side that entered this turn: a new one for a board-wide aura; for a TARGET aura, which
	 * reaches only the chosen character, that character itself, marked as just entered.
	 */
	private static Match withFresh(Match match, Affected affected) {
		if (affected.playTarget() == null) {
			return withCharacter(match, affected.side(), fresh(plainCharacter(FRESH_ID)));
		}
		List<BoardCharacter> board = new ArrayList<>(match.side(affected.side()).board());
		board.replaceAll(c -> c.instance().instanceId() == affected.characterId()
				? new BoardCharacter(c.instance(), c.damage(), true, false) : c);
		return withBoard(match, affected.side(), board);
	}

	private static int freshId(Affected affected) {
		return affected.playTarget() == null ? FRESH_ID : affected.characterId();
	}

	private static Match withCharacter(Match match, Side side, BoardCharacter character) {
		List<BoardCharacter> board = new ArrayList<>(match.side(side).board());
		board.add(character);
		return withBoard(match, side, board);
	}

	private static Match withBoard(Match match, Side side, List<BoardCharacter> board) {
		MatchSide current = match.side(side);
		MatchSide changed = new MatchSide(current.faction(), current.deck(), current.hand(), current.hp(),
				current.budgetCurrent(), current.budgetMax(), board, current.graveyard(), current.activeEvents());
		return new Match(match.id(), match.turnNumber(), match.activeSide(),
				side == Side.PLAYER ? changed : match.player(), side == Side.OPPONENT ? changed : match.opponent(),
				match.status(), match.result(), match.log());
	}

	private static void assertRejected(Match match, Side side, Move move, String description) {
		assertThatThrownBy(() -> ENGINE.apply(match, side, move)).as(description)
			.isInstanceOf(IllegalMoveException.class);
	}

	private static void assertAccepted(Match match, Side side, Move move, String description) {
		assertThatCode(() -> ENGINE.apply(match, side, move)).as(description).doesNotThrowAnyException();
	}

	// ---- Conservation ----

	private static void assertCardsConserved(Card card, Match before, Match after, String where) {
		for (Side side : Side.values()) {
			assertThat(instanceIds(after.side(side)))
				.as("%s (cel: %s): karty strony %s są zachowane między strefami", card.id(), where, side)
				.containsExactlyInAnyOrderElementsOf(instanceIds(before.side(side)));
		}
	}

	private static List<Integer> instanceIds(MatchSide side) {
		List<Integer> ids = new ArrayList<>();
		side.deck().forEach(c -> ids.add(c.instanceId()));
		side.hand().forEach(c -> ids.add(c.instanceId()));
		side.board().forEach(c -> ids.add(c.instance().instanceId()));
		side.graveyard().forEach(c -> ids.add(c.instanceId()));
		side.activeEvents().forEach(e -> ids.add(e.instance().instanceId()));
		return ids;
	}

}
