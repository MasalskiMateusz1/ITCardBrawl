package com.example.itcardbrawl.game;

import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;

import com.example.itcardbrawl.game.Match.Side;
import com.example.itcardbrawl.game.Match.Status;
import com.example.itcardbrawl.game.MatchEvent.TurnStarted;

/**
 * Shared builders of match states for the rule tests: a match on the player's turn 1 (or any turn and side to move),
 * sides built field by field, a board or result swapped into an existing match, and test cards (made up or real
 * catalog cards wrapped in an instance).
 */
final class MatchStates {

	static final MatchEngine ENGINE = new MatchEngine();

	static final Faction FACTION = new Faction("test", text("Test"), text("Test"), true);

	private MatchStates() {
	}

	static void assertIllegal(Match match, Side side, Move move) {
		assertThatThrownBy(() -> ENGINE.apply(match, side, move)).isInstanceOf(IllegalMoveException.class);
	}

	static Match endTurns(Match match, int count) {
		Match current = match;
		for (int i = 0; i < count; i++) {
			current = ENGINE.apply(current, current.activeSide(), new Move.EndTurn());
		}
		return current;
	}

	// A match on the player's turn 1, with a log as produced by the factory.
	static Match match(SideBuilder player, SideBuilder opponent) {
		return match(1, Side.PLAYER, player, opponent);
	}

	// A match on the given turn with the given side to move; the log holds only that turn's start.
	static Match match(int turn, Side active, SideBuilder player, SideBuilder opponent) {
		return new Match(UUID.randomUUID(), turn, active, player.build(), opponent.build(), Status.IN_PROGRESS, null,
				List.of(new TurnStarted(active, turn)));
	}

	// The same match with one side's board replaced.
	static Match withBoard(Match match, Side side, List<BoardCharacter> board) {
		MatchSide current = match.side(side);
		MatchSide changed = new MatchSide(current.faction(), current.deck(), current.hand(), current.hp(),
				current.budgetCurrent(), current.budgetMax(), board, current.graveyard(), current.activeEvents());
		return new Match(match.id(), match.turnNumber(), match.activeSide(),
				side == Side.PLAYER ? changed : match.player(), side == Side.OPPONENT ? changed : match.opponent(),
				match.status(), match.result(), match.log());
	}

	// The same match with one more character at the end of one side's board.
	static Match withCharacter(Match match, Side side, BoardCharacter character) {
		List<BoardCharacter> board = new ArrayList<>(match.side(side).board());
		board.add(character);
		return withBoard(match, side, board);
	}

	// The same position, finished with the given result.
	static Match finished(Match match, MatchResult result) {
		return new Match(match.id(), match.turnNumber(), match.activeSide(), match.player(), match.opponent(),
				Status.FINISHED, result, match.log());
	}

	static SideBuilder side() {
		return new SideBuilder();
	}

	static CardInstance instance(int instanceId, Card card) {
		return new CardInstance(instanceId, card);
	}

	static CardInstance character(int instanceId, int cost, int attack, int health, Ability ability) {
		return new CardInstance(instanceId, new Card("char-" + instanceId, FACTION.id(), text("Postać"),
				CardType.CHARACTER, cost, text("Opis"), attack, health, ability, null, null));
	}

	static CardInstance event(int instanceId, int cost, int duration) {
		Effect effect = duration == 0 ? new Effect(EffectKind.HEAL, EffectScope.OWN_BOARD, 1)
				: new Effect(EffectKind.ATTACK, EffectScope.OWN_BOARD, 1);
		return event(instanceId, cost, duration, effect);
	}

	static CardInstance event(int instanceId, int cost, int duration, Effect... effects) {
		return new CardInstance(instanceId, new Card("event-" + instanceId, FACTION.id(), text("Wydarzenie"),
				CardType.EVENT, cost, text("Opis"), null, null, null, duration, List.of(effects)));
	}

	static CardInstance[] filler(int firstId, int count) {
		return IntStream.range(0, count).mapToObj(i -> character(firstId + i, 1, 1, 1, null)).toArray(CardInstance[]::new);
	}

	static BoardCharacter onBoard(CardInstance instance, boolean canAttack) {
		return new BoardCharacter(instance, 0, !canAttack, false);
	}

	static Ability ability(AbilityKeyword keyword) {
		return new Ability(keyword, 0);
	}

	static Ability ability(AbilityKeyword keyword, int amount) {
		return new Ability(keyword, amount);
	}

	static LocalizedText text(String value) {
		return new LocalizedText(value, value);
	}

	static final class SideBuilder {

		private final List<CardInstance> deck = new ArrayList<>();

		private final List<CardInstance> hand = new ArrayList<>();

		private final List<BoardCharacter> board = new ArrayList<>();

		private final List<CardInstance> graveyard = new ArrayList<>();

		private final List<ActiveEvent> activeEvents = new ArrayList<>();

		private int hp = MatchRules.MAX_HP;

		private int budgetCurrent;

		private int budgetMax;

		SideBuilder deck(CardInstance... cards) {
			deck.addAll(List.of(cards));
			return this;
		}

		SideBuilder hand(CardInstance... cards) {
			hand.addAll(List.of(cards));
			return this;
		}

		SideBuilder board(BoardCharacter... characters) {
			board.addAll(List.of(characters));
			return this;
		}

		SideBuilder graveyard(CardInstance... cards) {
			graveyard.addAll(List.of(cards));
			return this;
		}

		SideBuilder activeEvents(ActiveEvent... events) {
			activeEvents.addAll(List.of(events));
			return this;
		}

		SideBuilder hp(int hp) {
			this.hp = hp;
			return this;
		}

		SideBuilder budget(int budget) {
			return budget(budget, budget);
		}

		SideBuilder budget(int current, int max) {
			this.budgetCurrent = current;
			this.budgetMax = max;
			return this;
		}

		SideBuilder spent() {
			this.budgetCurrent = 0;
			return this;
		}

		MatchSide build() {
			return new MatchSide(FACTION, deck, hand, hp, budgetCurrent, budgetMax, board, graveyard, activeEvents);
		}

	}

}
