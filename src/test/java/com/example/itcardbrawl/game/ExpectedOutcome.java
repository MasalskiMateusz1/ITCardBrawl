package com.example.itcardbrawl.game;

import java.util.Collections;
import java.util.List;
import java.util.SortedMap;
import java.util.TreeMap;

import com.example.itcardbrawl.game.Match.Side;

/**
 * The expected numbers after a card is played, worked out from the card's data and the PRD rules alone (PRD Business
 * Logic and the event-cards effect table), never from engine code. Plain arithmetic on a snapshot: per player HP,
 * budget current/max and zone sizes, per character its remaining health.
 * <p>
 * Not in the model: modifiers (they are seen through the move that reveals them), character deaths and match endings
 * (the limits). Pick a starting position in which none of them happens.
 */
final class ExpectedOutcome {

	/** PRD Business Logic: healing raises HP to 30 at most. */
	static final int MAX_HP = 30;

	/** PRD Business Logic: the budget grows to 10 at most. */
	static final int BUDGET_CAP = 10;

	private ExpectedOutcome() {
	}

	/** A character's printed health and what is left of it after damage. */
	record Health(int max, int remaining) {
	}

	record SideSnapshot(int hp, int budgetCurrent, int budgetMax, int hand, int deck, int graveyard, int activeEvents,
			SortedMap<Integer, Health> characters) {

		SideSnapshot {
			characters = Collections.unmodifiableSortedMap(new TreeMap<>(characters));
		}

		static SideSnapshot of(MatchSide side) {
			SortedMap<Integer, Health> characters = new TreeMap<>();
			for (BoardCharacter character : side.board()) {
				int health = character.instance().card().health();
				characters.put(character.instance().instanceId(), new Health(health, health - character.damage()));
			}
			return new SideSnapshot(side.hp(), side.budgetCurrent(), side.budgetMax(), side.hand().size(),
					side.deck().size(), side.graveyard().size(), side.activeEvents().size(), characters);
		}

	}

	record Snapshot(SideSnapshot player, SideSnapshot opponent) {

		static Snapshot of(Match match) {
			return new Snapshot(SideSnapshot.of(match.player()), SideSnapshot.of(match.opponent()));
		}

	}

	/** The snapshot after {@code actor} plays {@code played} from its hand at {@code target} (null without a target). */
	static Snapshot afterPlay(Snapshot start, Side actor, CardInstance played, Target target) {
		Working player = new Working(start.player());
		Working opponent = new Working(start.opponent());
		Working own = actor == Side.PLAYER ? player : opponent;
		Working enemy = actor == Side.PLAYER ? opponent : player;
		Card card = played.card();

		own.budgetCurrent -= card.cost();
		own.hand -= 1;

		if (card.type() == CardType.CHARACTER) {
			own.characters.put(played.instanceId(), new Health(card.health(), card.health()));
			Ability ability = card.ability();
			if (ability != null) {
				switch (ability.keyword()) {
					case ON_PLAY_DAMAGE -> enemy.changeHp(-ability.amount());
					case HEAL -> own.changeHp(ability.amount());
					case GUARD, RUSH, OVERTIME -> {
						// Keywords act on attack or at end of turn: not in the model.
					}
				}
			}
		}
		else {
			for (Effect effect : card.effects()) {
				int n = effect.amount();
				switch (effect.kind()) {
					case PLAYER_DAMAGE -> enemy.changeHp(-n);
					case DAMAGE -> hit(effect.scope(), -n, target, own, enemy, player, opponent);
					case HEAL -> hit(effect.scope(), n, target, own, enemy, player, opponent);
					case DRAW -> {
						own.hand += n;
						own.deck -= n;
					}
					case BUDGET_GAIN -> own.budgetCurrent = Math.min(own.budgetCurrent + n, BUDGET_CAP);
					case BUDGET_MAX -> own.budgetMax = Math.min(own.budgetMax + n, BUDGET_CAP);
					case ATTACK, HEALTH, GUARD, RUSH, TRAP -> {
						// Modifiers change nothing at the moment of play: not in the model.
					}
				}
			}
			if (card.duration() == 0) {
				own.graveyard += 1;
			}
			else {
				own.activeEvents += 1;
			}
		}
		return new Snapshot(player.toSnapshot(), opponent.toSnapshot());
	}

	// DAMAGE (delta < 0) or HEAL (delta > 0) by scope, relative to the card's owner.
	private static void hit(EffectScope scope, int delta, Target target, Working own, Working enemy, Working player,
			Working opponent) {
		switch (scope) {
			case TARGET -> {
				switch (target) {
					case Target.Player chosen -> (chosen.side() == Side.PLAYER ? player : opponent).changeHp(delta);
					case Target.Character chosen -> {
						Working owner = player.characters.containsKey(chosen.instanceId()) ? player : opponent;
						owner.changeCharacter(chosen.instanceId(), delta);
					}
					case null -> throw new IllegalArgumentException("A TARGET effect needs a target");
				}
			}
			case ENEMY_ALL -> {
				enemy.changeHp(delta);
				enemy.changeBoard(delta);
			}
			case OWN_ALL -> {
				own.changeHp(delta);
				own.changeBoard(delta);
			}
			case ENEMY_BOARD -> enemy.changeBoard(delta);
			case OWN_BOARD -> own.changeBoard(delta);
			case ALL_BOARDS -> {
				enemy.changeBoard(delta);
				own.changeBoard(delta);
			}
			case OPPONENT, SELF -> throw new IllegalArgumentException("DAMAGE/HEAL do not use scope " + scope);
		}
	}

	private static final class Working {

		private int hp;

		private int budgetCurrent;

		private int budgetMax;

		private int hand;

		private int deck;

		private int graveyard;

		private int activeEvents;

		private final SortedMap<Integer, Health> characters;

		Working(SideSnapshot side) {
			this.hp = side.hp();
			this.budgetCurrent = side.budgetCurrent();
			this.budgetMax = side.budgetMax();
			this.hand = side.hand();
			this.deck = side.deck();
			this.graveyard = side.graveyard();
			this.activeEvents = side.activeEvents();
			this.characters = new TreeMap<>(side.characters());
		}

		// Healing stops at 30 HP; damage has no floor.
		void changeHp(int delta) {
			hp = delta > 0 ? Math.min(hp + delta, MAX_HP) : hp + delta;
		}

		void changeBoard(int delta) {
			for (Integer id : List.copyOf(characters.keySet())) {
				changeCharacter(id, delta);
			}
		}

		// Healing stops at the character's printed health.
		void changeCharacter(int id, int delta) {
			Health health = characters.get(id);
			int remaining = delta > 0 ? Math.min(health.remaining() + delta, health.max()) : health.remaining() + delta;
			characters.put(id, new Health(health.max(), remaining));
		}

		SideSnapshot toSnapshot() {
			return new SideSnapshot(hp, budgetCurrent, budgetMax, hand, deck, graveyard, activeEvents, characters);
		}

	}

}
