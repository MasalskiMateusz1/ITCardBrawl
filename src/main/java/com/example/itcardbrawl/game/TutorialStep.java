package com.example.itcardbrawl.game;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import com.example.itcardbrawl.game.Match.Side;

/**
 * One step of the guided tutorial ({@link TutorialScript}). Its name is the contract with the SPA, whose texts are
 * keyed by it.
 *
 * <p>Steps are goal-based: {@link #allows} picks, from the active side's legal moves, the moves that meet the step's
 * goal, and any one of them completes it (a {@link #repeats() repeating} step stays until none is left). A step either
 * allows moves or the end of the turn ({@link #endTurnAllowed()}), so the script never gives a legal move that the
 * rules forbid. {@link #highlights} and {@link #params} tell the SPA what the step talks about: highlights refer only
 * to the active side's hand, both boards and fixed zones, never to the other side's hand or deck.
 */
public enum TutorialStep {

	/** Play a RUSH character; the budget is explained. */
	BUDGET_AND_RUSH(false, false),

	/** A ready character attacks the GUARD and survives the exchange. */
	ATTACK_GUARD(false, false),

	/** A targeted damage event on the GUARD. */
	TARGETED_EVENT(false, false),

	/** Attack the (now unguarded) opponent's hero. */
	ATTACK_HERO(false, false),

	/** End the turn: the draw and the budget growth are explained. Completes the round. */
	END_TURN(true, false),

	/** Explains the opponent's ON_PLAY_DAMAGE and OVERTIME; play a budget gain. */
	OPPONENT_KEYWORDS(false, false),

	/** Play a character that heals its owner when played. */
	HEAL(false, false),

	/** Play an event that lasts several turns (see the events zone). */
	LASTING_EVENT(false, false),

	/** Attack the opponent's hero with the boosted characters, until none can. */
	ATTACK_BOOSTED(false, true),

	/** Explains the trapped character; a ready character takes out an enemy one and survives. */
	TRAP(false, false),

	/** Play an own GUARD character. */
	OWN_GUARD(false, false),

	/** The script is over: the game is real now. No restrictions. */
	FAREWELL(true, false);

	/** One highlighted element: {@code instanceId} only for {@link Kind#HAND_CARD} and {@link Kind#CHARACTER}. */
	public record Highlight(Kind kind, Integer instanceId) {

		public enum Kind {
			HAND_CARD, CHARACTER, BUDGET, END_TURN, EVENTS, OPPONENT_HERO
		}

		static Highlight of(Kind kind) {
			return new Highlight(kind, null);
		}

	}

	private final boolean endTurnAllowed;

	private final boolean repeats;

	TutorialStep(boolean endTurnAllowed, boolean repeats) {
		this.endTurnAllowed = endTurnAllowed;
		this.repeats = repeats;
	}

	/** Whether the step allows ending the turn. */
	public boolean endTurnAllowed() {
		return endTurnAllowed;
	}

	/** Whether the step stays current after one of its moves, until its allowed set is empty. */
	public boolean repeats() {
		return repeats;
	}

	/** Whether the step puts no restriction on the moves (the rules alone decide). */
	public boolean unrestricted() {
		return this == FAREWELL;
	}

	/**
	 * Whether {@code move}, a legal move of the active side in {@code match}, meets the step's goal. An end of turn is
	 * never one of them (see {@link #endTurnAllowed()}).
	 */
	public boolean allows(Match match, Move move) {
		Side own = match.activeSide();
		return switch (this) {
			case BUDGET_AND_RUSH -> playsCharacterWith(match, move, AbilityKeyword.RUSH);
			case ATTACK_GUARD -> move instanceof Move.Attack attack && attack.targetId() != null
					&& stats(match, own.opponent(), attack.targetId()).has(AbilityKeyword.GUARD)
					&& attackerSurvives(match, attack);
			case TARGETED_EVENT -> move instanceof Move.PlayCard play
					&& play.target() instanceof Target.Character target
					&& effect(handCard(match, play.instanceId()).card(), EffectKind.DAMAGE)
						.filter(effect -> effect.scope() == EffectScope.TARGET).isPresent()
					&& character(match, own.opponent(), target.instanceId()) != null
					&& stats(match, own.opponent(), target.instanceId()).has(AbilityKeyword.GUARD);
			case ATTACK_HERO, ATTACK_BOOSTED -> move instanceof Move.Attack attack && attack.targetId() == null;
			case OPPONENT_KEYWORDS -> move instanceof Move.PlayCard play
					&& handCard(match, play.instanceId()).card().hasEffect(EffectKind.BUDGET_GAIN);
			case HEAL -> playsCharacterWith(match, move, AbilityKeyword.HEAL);
			case LASTING_EVENT -> move instanceof Move.PlayCard play && isLastingEvent(handCard(match, play.instanceId()).card());
			case TRAP -> move instanceof Move.Attack attack && attack.targetId() != null
					&& attackerSurvives(match, attack) && targetFalls(match, attack);
			case OWN_GUARD -> playsCharacterWith(match, move, AbilityKeyword.GUARD);
			case END_TURN -> false;
			case FAREWELL -> true;
		};
	}

	/**
	 * What the step talks about in {@code match}: the cards and targets of its {@code allowed} moves, plus the zones
	 * it explains.
	 */
	public List<Highlight> highlights(Match match, List<Move> allowed) {
		Side own = match.activeSide();
		Set<Highlight> highlights = new LinkedHashSet<>();
		switch (this) {
			case BUDGET_AND_RUSH -> highlights.add(Highlight.of(Highlight.Kind.BUDGET));
			case OPPONENT_KEYWORDS -> {
				highlights.add(Highlight.of(Highlight.Kind.BUDGET));
				for (BoardCharacter character : match.side(own.opponent()).board()) {
					Ability ability = character.instance().card().ability();
					if (ability != null && (ability.keyword() == AbilityKeyword.ON_PLAY_DAMAGE
							|| ability.keyword() == AbilityKeyword.OVERTIME)) {
						highlights.add(characterHighlight(character.instance().instanceId()));
					}
				}
			}
			case TRAP -> trapped(match, own).forEach(character -> highlights.add(characterHighlight(character)));
			case LASTING_EVENT, ATTACK_BOOSTED -> highlights.add(Highlight.of(Highlight.Kind.EVENTS));
			case END_TURN -> {
				highlights.add(Highlight.of(Highlight.Kind.END_TURN));
				if (!match.side(own).activeEvents().isEmpty()) {
					highlights.add(Highlight.of(Highlight.Kind.EVENTS));
				}
			}
			default -> {
			}
		}
		if (unrestricted()) {
			return List.copyOf(highlights);
		}
		for (Move move : allowed) {
			switch (move) {
				case Move.PlayCard play -> {
					highlights.add(new Highlight(Highlight.Kind.HAND_CARD, play.instanceId()));
					if (play.target() instanceof Target.Character target) {
						highlights.add(characterHighlight(target.instanceId()));
					}
					else if (play.target() instanceof Target.Player player && player.side() != own) {
						highlights.add(Highlight.of(Highlight.Kind.OPPONENT_HERO));
					}
				}
				case Move.Attack attack -> {
					highlights.add(characterHighlight(attack.attackerId()));
					highlights.add(attack.targetId() == null ? Highlight.of(Highlight.Kind.OPPONENT_HERO)
							: characterHighlight(attack.targetId()));
				}
				case Move.EndTurn endTurn -> {
				}
			}
		}
		return List.copyOf(highlights);
	}

	/**
	 * The numbers and card names the step's text needs, card names in {@code language}: {@code card} (the card played
	 * or the attacker of the first allowed move) and {@code target} (its target character), plus the step's own
	 * numbers. A value that does not exist in {@code match} is left out.
	 */
	public Map<String, Object> params(Match match, List<Move> allowed, Language language) {
		Side own = match.activeSide();
		Map<String, Object> params = new LinkedHashMap<>();
		CardInstance card = null;
		if (!unrestricted() && !allowed.isEmpty()) {
			Move first = allowed.getFirst();
			Integer targetId = null;
			if (first instanceof Move.PlayCard play) {
				card = handCard(match, play.instanceId());
				targetId = play.target() instanceof Target.Character target ? target.instanceId() : null;
			}
			else if (first instanceof Move.Attack attack) {
				card = boardCharacter(match, attack.attackerId()).instance();
				targetId = attack.targetId();
			}
			if (card != null) {
				params.put("card", card.card().name().in(language));
			}
			if (targetId != null) {
				params.put("target", boardCharacter(match, targetId).instance().card().name().in(language));
			}
		}
		switch (this) {
			case BUDGET_AND_RUSH -> params.put("budget", match.side(own).budgetCurrent());
			case TARGETED_EVENT -> {
				if (card != null) {
					effect(card.card(), EffectKind.DAMAGE).ifPresent(effect -> params.put("amount", effect.amount()));
				}
			}
			case OPPONENT_KEYWORDS -> {
				if (card != null) {
					effect(card.card(), EffectKind.BUDGET_GAIN)
						.ifPresent(effect -> params.put("amount", effect.amount()));
				}
				putAbilityCard(params, "onPlayCard", match, own.opponent(), AbilityKeyword.ON_PLAY_DAMAGE, language);
				putAbilityCard(params, "overtimeCard", match, own.opponent(), AbilityKeyword.OVERTIME, language);
			}
			case HEAL -> {
				if (card != null && card.card().ability() != null) {
					params.put("amount", card.card().ability().amount());
				}
			}
			case LASTING_EVENT -> {
				if (card != null && isLastingEvent(card.card())) {
					effect(card.card(), EffectKind.ATTACK).ifPresent(effect -> params.put("amount", effect.amount()));
					params.put("turns", card.card().duration());
				}
			}
			case TRAP -> {
				List<Integer> trapped = trapped(match, own);
				if (!trapped.isEmpty()) {
					params.put("trapped", boardCharacter(match, trapped.getFirst()).instance().card().name().in(language));
				}
			}
			case END_TURN -> {
				params.put("draw", MatchRules.DRAW_PER_TURN);
				params.put("budgetGrowth", MatchRules.BUDGET_PER_TURN);
			}
			default -> {
			}
		}
		return params;
	}

	private static Highlight characterHighlight(int instanceId) {
		return new Highlight(Highlight.Kind.CHARACTER, instanceId);
	}

	private static void putAbilityCard(Map<String, Object> params, String key, Match match, Side owner,
			AbilityKeyword keyword, Language language) {
		match.side(owner).board().stream()
			.map(BoardCharacter::instance)
			.filter(instance -> instance.card().ability() != null && instance.card().ability().keyword() == keyword)
			.findFirst()
			.ifPresent(instance -> params.put(key, instance.card().name().in(language)));
	}

	// The card's first effect of the kind.
	private static Optional<Effect> effect(Card card, EffectKind kind) {
		return card.effects() == null ? Optional.empty()
				: card.effects().stream().filter(effect -> effect.kind() == kind).findFirst();
	}

	private static boolean isLastingEvent(Card card) {
		return card.type() == CardType.EVENT && card.duration() != null && card.duration() > 0;
	}

	private static boolean playsCharacterWith(Match match, Move move, AbilityKeyword keyword) {
		if (!(move instanceof Move.PlayCard play)) {
			return false;
		}
		Card card = handCard(match, play.instanceId()).card();
		return card.type() == CardType.CHARACTER && card.ability() != null && card.ability().keyword() == keyword;
	}

	// The attacker takes the target's attack and lives.
	private static boolean attackerSurvives(Match match, Move.Attack attack) {
		Side own = match.activeSide();
		BoardCharacter attacker = character(match, own, attack.attackerId());
		BoardCharacter target = character(match, own.opponent(), attack.targetId());
		int retaliation = stats(match, own.opponent(), target).attack();
		return stats(match, own, attacker).remainingHealth(attacker.damage() + retaliation) > 0;
	}

	// The target takes the attacker's attack and falls.
	private static boolean targetFalls(Match match, Move.Attack attack) {
		Side own = match.activeSide();
		BoardCharacter attacker = character(match, own, attack.attackerId());
		BoardCharacter target = character(match, own.opponent(), attack.targetId());
		int damage = stats(match, own, attacker).attack();
		return stats(match, own.opponent(), target).remainingHealth(target.damage() + damage) <= 0;
	}

	// The instance ids of the side's trapped characters.
	private static List<Integer> trapped(Match match, Side owner) {
		List<Integer> trapped = new ArrayList<>();
		for (BoardCharacter character : match.side(owner).board()) {
			if (stats(match, owner, character).trapped()) {
				trapped.add(character.instance().instanceId());
			}
		}
		return trapped;
	}

	private static CardInstance handCard(Match match, int instanceId) {
		return match.side(match.activeSide()).hand().stream().filter(card -> card.instanceId() == instanceId)
			.findFirst().orElseThrow(() -> new IllegalArgumentException("Karty nie ma na ręce: " + instanceId));
	}

	private static BoardCharacter character(Match match, Side owner, int instanceId) {
		return match.side(owner).board().stream().filter(c -> c.instance().instanceId() == instanceId).findFirst()
			.orElse(null);
	}

	private static BoardCharacter boardCharacter(Match match, int instanceId) {
		for (Side side : Side.values()) {
			BoardCharacter character = character(match, side, instanceId);
			if (character != null) {
				return character;
			}
		}
		throw new IllegalArgumentException("Postaci nie ma na stole: " + instanceId);
	}

	private static CharacterStats stats(Match match, Side owner, int instanceId) {
		return stats(match, owner, character(match, owner, instanceId));
	}

	private static CharacterStats stats(Match match, Side owner, BoardCharacter character) {
		return CharacterStats.of(character, owner, match.player().activeEvents(), match.opponent().activeEvents());
	}

}
