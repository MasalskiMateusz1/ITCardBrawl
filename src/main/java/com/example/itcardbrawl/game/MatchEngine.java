package com.example.itcardbrawl.game;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import com.example.itcardbrawl.game.Match.Side;
import com.example.itcardbrawl.game.Match.Status;
import com.example.itcardbrawl.game.MatchResult.EndReason;

import org.springframework.stereotype.Component;

/**
 * The match rules engine: the only place that changes {@link Match} state. Both the player and the computer go through
 * {@link #apply}; every step is logged as a {@link MatchEvent}. The engine is stateless and has no dependencies.
 */
@Component
public class MatchEngine {

	/**
	 * Applies a side's move and returns the new match state.
	 *
	 * @throws IllegalMoveException when the move breaks the rules (match finished, wrong turn, invalid card or target)
	 */
	public Match apply(Match match, Side side, Move move) {
		if (match.status() != Status.IN_PROGRESS) {
			throw new IllegalMoveException("Partia jest zakończona");
		}
		if (side != match.activeSide()) {
			throw new IllegalMoveException("To nie jest tura tej strony");
		}
		State state = new State(match);
		switch (move) {
			case Move.PlayCard play -> playCard(state, play.instanceId(), play.target());
			case Move.Attack attack -> attack(state, attack.attackerId(), attack.targetId());
			case Move.EndTurn endTurn -> endTurn(state);
			case null -> throw new IllegalMoveException("Brak ruchu");
		}
		return state.toMatch();
	}

	/**
	 * {@code side} gives up: the match finishes with the other side as the winner ({@link EndReason#RESIGNED}). Allowed
	 * on either side's turn.
	 *
	 * @throws IllegalMoveException when the match is already finished
	 */
	public Match resign(Match match, Side side) {
		return forfeit(match, side, EndReason.RESIGNED);
	}

	/**
	 * {@code side} abandoned the match (its turns kept ending by the deadline): the match finishes with the other side
	 * as the winner ({@link EndReason#ABANDONED}).
	 *
	 * @throws IllegalMoveException when the match is already finished
	 */
	public Match abandon(Match match, Side side) {
		return forfeit(match, side, EndReason.ABANDONED);
	}

	private static Match forfeit(Match match, Side side, EndReason reason) {
		if (match.status() != Status.IN_PROGRESS) {
			throw new IllegalMoveException("Partia jest zakończona");
		}
		if (side == null) {
			throw new IllegalMoveException("Brak strony");
		}
		State state = new State(match);
		state.finish(side.opponent(), reason, side);
		return state.toMatch();
	}

	/**
	 * A side's legal plays and attacks: card plays from the hand first, then attacks. The list does not contain
	 * {@link Move.EndTurn}, although it is always legal for the active side in a match in progress.
	 */
	public List<Move> legalMoves(Match match, Side side) {
		if (match.status() != Status.IN_PROGRESS || side != match.activeSide()) {
			return List.of();
		}
		// The same helper functions as apply, on a copy of the state - legalMoves and apply must not diverge.
		State state = new State(match);
		SideState own = state.side(side);
		List<Move> moves = new ArrayList<>();
		for (CardInstance card : own.hand) {
			if (canPlay(own, card)) {
				if (!hasTargetEffect(card.card())) {
					moves.add(new Move.PlayCard(card.instanceId(), null));
				}
				else {
					List<Target> targets = eventTargets(state, card.card());
					for (Target target : targets) {
						moves.add(new Move.PlayCard(card.instanceId(), target));
					}
				}
			}
		}
		List<BoardCharacter> targets = allowedTargets(state, side.opponent());
		boolean playerAttackAllowed = !isGuarded(state, side.opponent());
		for (BoardCharacter attacker : own.board) {
			if (!canAttack(state, side, attacker)) {
				continue;
			}
			for (BoardCharacter target : targets) {
				moves.add(new Move.Attack(attacker.instance().instanceId(), target.instance().instanceId()));
			}
			if (playerAttackAllowed) {
				moves.add(new Move.Attack(attacker.instance().instanceId(), null));
			}
		}
		return List.copyOf(moves);
	}

	private static boolean canPlay(SideState side, CardInstance card) {
		return card.card().cost() <= side.budgetCurrent
				&& (card.card().type() != CardType.CHARACTER || side.board.size() < MatchRules.BOARD_LIMIT);
	}

	private static boolean hasTargetEffect(Card card) {
		return card.type() == CardType.EVENT && card.effects().stream().anyMatch(e -> e.scope() == EffectScope.TARGET);
	}

	private static List<Target> eventTargets(State state, Card card) {
		List<Effect> targeted = card.effects().stream().filter(e -> e.scope() == EffectScope.TARGET).toList();
		if (targeted.isEmpty()) {
			return List.of();
		}
		List<Target> result = new ArrayList<>();
		for (Side side : Side.values()) {
			for (BoardCharacter character : state.side(side).board) {
				if (!stats(state, side, character).trapped()
						&& targeted.stream().allMatch(effect -> supportsCharacter(effect.kind()))) {
					result.add(new Target.Character(character.instance().instanceId()));
				}
			}
		}
		for (Side side : Side.values()) {
			if (targeted.stream().allMatch(effect -> supportsPlayer(effect.kind()))) {
				result.add(new Target.Player(side));
			}
		}
		return List.copyOf(result);
	}

	private static boolean supportsCharacter(EffectKind kind) {
		return kind != EffectKind.BUDGET_GAIN && kind != EffectKind.BUDGET_MAX && kind != EffectKind.DRAW
				&& kind != EffectKind.PLAYER_DAMAGE;
	}

	private static boolean supportsPlayer(EffectKind kind) {
		return kind == EffectKind.DAMAGE || kind == EffectKind.HEAL;
	}

	private static void applyEffect(State state, CardInstance card, Effect effect, Target target) {
		Side actor = state.activeSide;
		CardInstance targetCharacter = target instanceof Target.Character character
				? findCharacter(state, character.instanceId()) : null;
		Side targetPlayer = target instanceof Target.Player player ? player.side() : null;
		state.log(new MatchEvent.EffectApplied(actor, card, effect, targetCharacter, targetPlayer));
		int amount = effect.amount();
		switch (effect.kind()) {
			case PLAYER_DAMAGE -> state.changeHp(actor.opponent(), -amount);
			case DAMAGE -> applyDamage(state, actor, effect.scope(), amount, target);
			case HEAL -> applyHeal(state, actor, effect.scope(), amount, target);
			case DRAW -> {
				for (int i = 0; i < amount && !state.finished(); i++) {
					drawOne(state, actor);
				}
			}
			case BUDGET_GAIN -> {
				SideState own = state.side(actor);
				int previous = own.budgetCurrent;
				own.budgetCurrent = Math.min(own.budgetCurrent + amount, MatchRules.BUDGET_CAP);
				state.logBudget(actor, previous);
			}
			case BUDGET_MAX -> {
				SideState own = state.side(actor);
				own.budgetMax = Math.min(own.budgetMax + amount, MatchRules.BUDGET_CAP);
				state.logBudget(actor, own.budgetCurrent);
			}
			case ATTACK, HEALTH, GUARD, RUSH, TRAP -> {
				// Modifiers take effect in the ongoing-effects phase.
			}
		}
	}

	private static CardInstance findCharacter(State state, int instanceId) {
		for (Side side : Side.values()) {
			Optional<Integer> index = indexOf(state.side(side).board, instanceId);
			if (index.isPresent()) {
				return state.side(side).board.get(index.get()).instance();
			}
		}
		return null;
	}

	private static void applyDamage(State state, Side actor, EffectScope scope, int amount, Target target) {
		if (scope == EffectScope.TARGET) {
			if (target instanceof Target.Player player) {
				state.changeHp(player.side(), -amount);
			}
			else if (target instanceof Target.Character character) {
				addCharacterDamage(state, character.instanceId(), amount);
			}
			return;
		}
		if (scope == EffectScope.ENEMY_ALL) {
			state.changeHp(actor.opponent(), -amount);
			if (state.finished()) {
				return;
			}
		}
		List<Side> affected = switch (scope) {
			case ENEMY_BOARD, ENEMY_ALL -> List.of(actor.opponent());
			case ALL_BOARDS -> List.of(actor.opponent(), actor);
			default -> List.of();
		};
		for (Side side : affected) {
			for (BoardCharacter character : List.copyOf(state.side(side).board)) {
				addCharacterDamage(state, character.instance().instanceId(), amount);
			}
		}
	}

	private static void addCharacterDamage(State state, int instanceId, int amount) {
		for (Side side : Side.values()) {
			SideState player = state.side(side);
			Optional<Integer> index = indexOf(player.board, instanceId);
			if (index.isPresent()) {
				BoardCharacter character = player.board.get(index.get());
				player.board.set(index.get(), character.withDamage(character.damage() + amount));
				state.log(new MatchEvent.CharacterHealthChanged(state.activeSide, side, character.instance(), -amount));
				return;
			}
		}
	}

	private static void applyHeal(State state, Side actor, EffectScope scope, int amount, Target target) {
		if (scope == EffectScope.TARGET) {
			if (target instanceof Target.Player player) {
				state.changeHp(player.side(), amount);
			}
			else if (target instanceof Target.Character character) {
				healCharacter(state, character.instanceId(), amount);
			}
			return;
		}
		if (scope == EffectScope.OWN_ALL) {
			state.changeHp(actor, amount);
		}
		List<Side> affected = switch (scope) {
			case OWN_BOARD, OWN_ALL -> List.of(actor);
			case ALL_BOARDS -> List.of(actor.opponent(), actor);
			default -> List.of();
		};
		for (Side side : affected) {
			for (BoardCharacter character : List.copyOf(state.side(side).board)) {
				healCharacter(state, character.instance().instanceId(), amount);
			}
		}
	}

	private static void healCharacter(State state, int instanceId, int amount) {
		for (Side side : Side.values()) {
			SideState player = state.side(side);
			Optional<Integer> index = indexOf(player.board, instanceId);
			if (index.isPresent()) {
				BoardCharacter character = player.board.get(index.get());
				int damage = Math.max(0, character.damage() - amount);
				player.board.set(index.get(), character.withDamage(damage));
				state.log(new MatchEvent.CharacterHealthChanged(state.activeSide, side, character.instance(),
						character.damage() - damage));
				return;
			}
		}
	}

	private static void defeatCharacters(State state, Side actor) {
		// Once the match is over, the log ends with MatchEnded - no further entries.
		if (state.finished()) {
			return;
		}
		for (Side side : List.of(actor.opponent(), actor)) {
			SideState owner = state.side(side);
			for (BoardCharacter character : List.copyOf(owner.board)) {
				if (stats(state, side, character).remainingHealth(character.damage()) <= 0) {
					owner.board.remove(character);
					owner.graveyard.add(character.instance());
					state.log(new MatchEvent.CharacterDefeated(side, character.instance()));
				}
			}
		}
	}

	private static CharacterStats stats(State state, Side owner, BoardCharacter character) {
		return CharacterStats.of(character, owner, state.player.activeEvents, state.opponent.activeEvents);
	}

	private static boolean canAttack(State state, Side owner, BoardCharacter character) {
		CharacterStats stats = stats(state, owner, character);
		return !character.attacked() && (!character.enteredThisTurn() || stats.has(AbilityKeyword.RUSH)) && !stats.trapped();
	}

	private static boolean isGuarded(State state, Side owner) {
		return state.side(owner).board.stream().anyMatch(c -> !stats(state, owner, c).trapped()
				&& stats(state, owner, c).has(AbilityKeyword.GUARD));
	}

	// If the opponent has characters with Guard, only they are valid targets (attacking the player is ruled out too).
	private static List<BoardCharacter> allowedTargets(State state, Side owner) {
		List<BoardCharacter> board = state.side(owner).board;
		return isGuarded(state, owner) ? board.stream().filter(c -> !stats(state, owner, c).trapped()
				&& stats(state, owner, c).has(AbilityKeyword.GUARD)).toList()
				: board.stream().filter(c -> !stats(state, owner, c).trapped()).toList();
	}

	private static void playCard(State state, int instanceId, Target target) {
		Side actor = state.activeSide;
		SideState own = state.active();
		CardInstance card = own.hand.stream()
			.filter(c -> c.instanceId() == instanceId)
			.findFirst()
			.orElseThrow(() -> new IllegalMoveException("Karty nie ma na ręce"));
		Card definition = card.card();
		if (definition.cost() > own.budgetCurrent) {
			throw new IllegalMoveException("Za mało budżetu na zagranie karty");
		}
		boolean character = definition.type() == CardType.CHARACTER;
		if (character && target != null) {
			throw new IllegalMoveException("Postać nie przyjmuje celu");
		}
		if (character && own.board.size() >= MatchRules.BOARD_LIMIT) {
			throw new IllegalMoveException("Stół jest pełny");
		}
		if (!character) {
			List<Target> allowed = eventTargets(state, definition);
			if (hasTargetEffect(definition) != (target != null) || target != null && !allowed.contains(target)) {
				throw new IllegalMoveException("Brak lub nieprawidłowy cel wydarzenia");
			}
		}

		own.hand.remove(card);
		own.budgetCurrent -= definition.cost();
		state.log(new MatchEvent.CardPlayed(actor, card));

		if (!character) {
			for (Effect effect : definition.effects()) {
				if (effect.scope() == EffectScope.TARGET && target instanceof Target.Character targeted
						&& findCharacter(state, targeted.instanceId()) == null) {
					continue;
				}
				applyEffect(state, card, effect, effect.scope() == EffectScope.TARGET ? target : null);
				defeatCharacters(state, actor);
				if (state.finished()) {
					break;
				}
			}
			if (definition.duration() == 0) {
				own.graveyard.add(card);
			}
			else {
				Integer targetId = target instanceof Target.Character characterTarget ? characterTarget.instanceId() : null;
				own.activeEvents.add(new ActiveEvent(card, definition.duration(), targetId));
				defeatCharacters(state, actor);
			}
			return;
		}

		BoardCharacter played = new BoardCharacter(card, 0, true, false);
		own.board.add(played);
		Ability ability = definition.ability();
		if (ability != null) switch (ability.keyword()) {
			case ON_PLAY_DAMAGE -> {
				state.log(new MatchEvent.AbilityTriggered(actor, card, ability.keyword(), ability.amount()));
				state.changeHp(actor.opponent(), -ability.amount());
			}
			case HEAL -> {
				state.log(new MatchEvent.AbilityTriggered(actor, card, ability.keyword(), ability.amount()));
				state.changeHp(actor, ability.amount());
			}
			case GUARD, RUSH, OVERTIME -> {
				// Static abilities: they act on attack or at end of turn, not on play.
			}
		}
		defeatCharacters(state, actor);
	}

	private static void attack(State state, int attackerId, Integer targetId) {
		Side actor = state.activeSide;
		SideState own = state.active();
		SideState enemy = state.side(actor.opponent());
		int attackerIndex = indexOf(own.board, attackerId)
			.orElseThrow(() -> new IllegalMoveException("Atakującej postaci nie ma na stole"));
		BoardCharacter attacker = own.board.get(attackerIndex);
		CharacterStats attackerStats = stats(state, actor, attacker);
		if (attackerStats.trapped() || !canAttack(state, actor, attacker)) {
			throw new IllegalMoveException("Postać nie może teraz atakować");
		}

		if (targetId == null) {
			if (isGuarded(state, actor.opponent())) {
				throw new IllegalMoveException("Najpierw trzeba zaatakować postać z Ochroną");
			}
			own.board.set(attackerIndex, attacker.markAttacked());
			state.log(new MatchEvent.Attacked(actor, attacker.instance(), null, attackerStats.attack(), 0));
			state.changeHp(actor.opponent(), -attackerStats.attack());
			return;
		}

		int targetIndex = indexOf(enemy.board, targetId)
			.orElseThrow(() -> new IllegalMoveException("Celu nie ma na stole przeciwnika"));
		BoardCharacter target = enemy.board.get(targetIndex);
		CharacterStats targetStats = stats(state, actor.opponent(), target);
		if (targetStats.trapped()) {
			throw new IllegalMoveException("Uwięziona postać nie może być celem ataku");
		}
		if (isGuarded(state, actor.opponent()) && !targetStats.has(AbilityKeyword.GUARD)) {
			throw new IllegalMoveException("Najpierw trzeba zaatakować postać z Ochroną");
		}

		// Both characters deal damage to each other simultaneously.
		BoardCharacter hitAttacker = attacker.withDamage(attacker.damage() + targetStats.attack()).markAttacked();
		BoardCharacter hitTarget = target.withDamage(target.damage() + attackerStats.attack());
		own.board.set(attackerIndex, hitAttacker);
		enemy.board.set(targetIndex, hitTarget);
		state.log(new MatchEvent.Attacked(actor, attacker.instance(), target.instance(), attackerStats.attack(),
				targetStats.attack()));

		defeatCharacters(state, actor);
	}

	private static void endTurn(State state) {
		Side ending = state.activeSide;
		SideState own = state.active();

		// (1) Overtime: every character with OVERTIME deals 1 damage to the opponent; the match ending stops the rest.
		for (BoardCharacter character : List.copyOf(own.board)) {
			if (stats(state, ending, character).has(AbilityKeyword.OVERTIME)) {
				state.log(new MatchEvent.AbilityTriggered(ending, character.instance(), AbilityKeyword.OVERTIME, 1));
				state.changeHp(ending.opponent(), -1);
				if (state.finished()) {
					return;
				}
			}
		}

		// (2) Damage clears at the end of the turn on both sides.
		state.player.board.replaceAll(c -> c.withDamage(0));
		state.opponent.board.replaceAll(c -> c.withDamage(0));
		state.log(new MatchEvent.TurnEnded(ending));

		// (3) Switch the active side, (4) start its turn.
		state.activeSide = ending.opponent();
		state.turnNumber++;
		startTurn(state);
	}

	private static void startTurn(State state) {
		Side starting = state.activeSide;
		SideState own = state.active();
		state.log(new MatchEvent.TurnStarted(starting, state.turnNumber));

		// Tick the owner's active events; once expired they go to the graveyard.
		List<ActiveEvent> remaining = new ArrayList<>();
		for (ActiveEvent event : own.activeEvents) {
			int turnsLeft = event.turnsLeft() - 1;
			if (turnsLeft <= 0) {
				own.graveyard.add(event.instance());
				state.log(new MatchEvent.EventExpired(starting, event.instance()));
			}
			else {
				remaining.add(new ActiveEvent(event.instance(), turnsLeft, event.targetId()));
			}
		}
		own.activeEvents.clear();
		own.activeEvents.addAll(remaining);
		defeatCharacters(state, starting);

		// Draw: an empty deck loses the match, a full hand burns the card.
		drawOne(state, starting);
		if (state.finished()) {
			return;
		}

		int previous = own.budgetCurrent;
		own.budgetMax = Math.min(own.budgetMax + MatchRules.BUDGET_PER_TURN, MatchRules.BUDGET_CAP);
		own.budgetCurrent = own.budgetMax;
		state.logBudget(starting, previous);
		own.board.replaceAll(c -> c.withAttackReady(true));
	}

	private static void drawOne(State state, Side drawing) {
		SideState own = state.side(drawing);
		if (own.deck.isEmpty()) {
			state.finish(drawing.opponent(), EndReason.EMPTY_DECK, drawing);
			return;
		}
		CardInstance drawn = own.deck.removeFirst();
		if (own.hand.size() >= MatchRules.HAND_LIMIT) {
			own.graveyard.add(drawn);
			state.log(new MatchEvent.CardBurned(drawing, drawn));
		}
		else {
			own.hand.add(drawn);
			state.log(new MatchEvent.CardDrawn(drawing, drawn));
		}
	}

	private static Optional<Integer> indexOf(List<BoardCharacter> board, int instanceId) {
		for (int i = 0; i < board.size(); i++) {
			if (board.get(i).instance().instanceId() == instanceId) {
				return Optional.of(i);
			}
		}
		return Optional.empty();
	}

	/** A working, mutable copy of the match for the duration of one move. */
	private static final class State {

		private final Match original;

		private final SideState player;

		private final SideState opponent;

		private final List<MatchEvent> log;

		private Side activeSide;

		private int turnNumber;

		private Status status;

		private MatchResult result;

		State(Match match) {
			this.original = match;
			this.player = new SideState(match.player());
			this.opponent = new SideState(match.opponent());
			this.log = new ArrayList<>(match.log());
			this.activeSide = match.activeSide();
			this.turnNumber = match.turnNumber();
			this.status = match.status();
			this.result = match.result();
		}

		SideState side(Side side) {
			return side == Side.PLAYER ? player : opponent;
		}

		SideState active() {
			return side(activeSide);
		}

		void log(MatchEvent event) {
			log.add(event);
		}

		boolean finished() {
			return status == Status.FINISHED;
		}

		// FX-only: the side's budget after a change (already clamped), with its current budget before the change.
		void logBudget(Side affected, int previousCurrent) {
			SideState side = side(affected);
			log(new MatchEvent.BudgetChanged(activeSide, affected, previousCurrent, side.budgetCurrent,
					side.budgetMax));
		}

		// The only place that changes a player's HP: healing (delta > 0) is capped at MatchRules.MAX_HP, damage has no
		// lower bound. The side whose HP dropped to 0 or below loses.
		void changeHp(Side affected, int delta) {
			SideState side = side(affected);
			int from = side.hp;
			int to = delta > 0 ? Math.min(from + delta, MatchRules.MAX_HP) : from + delta;
			side.hp = to;
			if (to != from) {
				log(new MatchEvent.HpChanged(activeSide, affected, from, to));
			}
			if (to <= 0) {
				finish(affected.opponent(), EndReason.HP_DEPLETED, activeSide);
			}
		}

		void finish(Side winner, EndReason reason, Side actor) {
			status = Status.FINISHED;
			result = new MatchResult(winner, reason);
			log(new MatchEvent.MatchEnded(actor, result));
		}

		Match toMatch() {
			return new Match(original.id(), turnNumber, activeSide, player.toMatchSide(), opponent.toMatchSide(),
					status, result, log);
		}

	}

	private static final class SideState {

		private final Faction faction;

		private final List<CardInstance> deck;

		private final List<CardInstance> hand;

		private final List<BoardCharacter> board;

		private final List<CardInstance> graveyard;

		private final List<ActiveEvent> activeEvents;

		private int hp;

		private int budgetCurrent;

		private int budgetMax;

		SideState(MatchSide side) {
			this.faction = side.faction();
			this.deck = new ArrayList<>(side.deck());
			this.hand = new ArrayList<>(side.hand());
			this.board = new ArrayList<>(side.board());
			this.graveyard = new ArrayList<>(side.graveyard());
			this.activeEvents = new ArrayList<>(side.activeEvents());
			this.hp = side.hp();
			this.budgetCurrent = side.budgetCurrent();
			this.budgetMax = side.budgetMax();
		}

		MatchSide toMatchSide() {
			return new MatchSide(faction, deck, hand, hp, budgetCurrent, budgetMax, board, graveyard,
					activeEvents);
		}

	}

}
