package com.example.itcardbrawl.api;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import com.example.itcardbrawl.game.AbilityKeyword;
import com.example.itcardbrawl.game.Card;
import com.example.itcardbrawl.game.CardInstance;
import com.example.itcardbrawl.game.CardType;
import com.example.itcardbrawl.game.EffectKind;
import com.example.itcardbrawl.game.EffectScope;
import com.example.itcardbrawl.game.FxTimings;
import com.example.itcardbrawl.game.Language;
import com.example.itcardbrawl.game.Match;
import com.example.itcardbrawl.game.Match.Side;
import com.example.itcardbrawl.game.MatchEvent;
import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonTypeInfo;

/**
 * One step of what a move did, in log order, for the SPA to animate without diffing states. Projected from the
 * move's log fragment for one viewer; it reveals nothing the battle log does not: the other side's drawn cards stay
 * hidden ({@link Draw#instanceId()} is {@code null} for them, burned cards produce no action). Every {@code side} is
 * relative to the viewer ({@link Side#relativeTo}): {@code PLAYER} is the viewer. {@code durationMs} is how long the
 * SPA shows the action ({@link FxTimings}).
 */
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, include = JsonTypeInfo.As.PROPERTY, property = "type")
@JsonSubTypes({ @JsonSubTypes.Type(value = ActionView.Play.class, name = "PLAY"),
		@JsonSubTypes.Type(value = ActionView.Effect.class, name = "EFFECT"),
		@JsonSubTypes.Type(value = ActionView.Ability.class, name = "ABILITY"),
		@JsonSubTypes.Type(value = ActionView.Attack.class, name = "ATTACK"),
		@JsonSubTypes.Type(value = ActionView.Draw.class, name = "DRAW"),
		@JsonSubTypes.Type(value = ActionView.Defeated.class, name = "DEFEATED"),
		@JsonSubTypes.Type(value = ActionView.Budget.class, name = "BUDGET"),
		@JsonSubTypes.Type(value = ActionView.Expired.class, name = "EXPIRED") })
public sealed interface ActionView {

	Side side();

	int durationMs();

	/** A card played from {@code side}'s hand, shown face-up. */
	record Play(Side side, int instanceId, CardFaceView card, int durationMs) implements ActionView {
	}

	/**
	 * An event card's effect; {@code targets} are the per-target outcomes (one per character hit by an area scope, the
	 * hero for HP changes). A TRAP has one hit with delta 0 on the trapped character.
	 */
	record Effect(Side side, int sourceInstanceId, EffectKind kind, EffectScope scope, int amount, List<Hit> targets,
			int durationMs) implements ActionView {
	}

	/** A character ability that fired (ON_PLAY_DAMAGE, HEAL, OVERTIME); {@code targets} are the heroes hit. */
	record Ability(Side side, int sourceInstanceId, AbilityKeyword keyword, List<Hit> targets, int durationMs)
			implements ActionView {
	}

	/** {@code targetId == null} means the attack hit the opponent's hero. */
	record Attack(Side side, int attackerId, Integer targetId, int damageDealt, int damageTaken, int durationMs)
			implements ActionView {
	}

	/** {@code instanceId} is {@code null} for the opponent: their hand never leaves the server. */
	record Draw(Side side, Integer instanceId, int durationMs) implements ActionView {
	}

	/** {@code side} is the owner of the defeated character. */
	record Defeated(Side side, int instanceId, int durationMs) implements ActionView {
	}

	/**
	 * {@code side} is the side whose budget changed; {@code current} and {@code max} are after the change,
	 * {@code previous} is the current value before it.
	 */
	record Budget(Side side, int current, int max, int previous, int durationMs) implements ActionView {
	}

	/** An active event of {@code side} that expired; {@code targetId} is its target character, if it had one. */
	record Expired(Side side, int instanceId, Integer targetId, boolean trap, int durationMs) implements ActionView {
	}

	/**
	 * A per-target outcome: {@code instanceId} is the character ({@code null} for a hero), {@code side} the owner of
	 * the character or the hero's side, {@code delta} the health change actually applied (negative for damage).
	 */
	record Hit(Integer instanceId, Side side, int delta) {
	}

	/** The face data the SPA's card component needs, localized like the hand cards. */
	record CardFaceView(String cardId, String faction, CardType type, String name, int cost, Integer attack,
			Integer health, MatchView.AbilityView ability, String text, List<String> effects, Integer duration) {

		static CardFaceView of(CardInstance instance, Language language) {
			Card card = instance.card();
			return new CardFaceView(card.id(), card.faction(), card.type(), card.name().in(language), card.cost(),
					card.attack(), card.health(), MatchView.AbilityView.of(card.ability(), language),
					card.text().in(language),
					card.effects() == null ? List.of()
							: card.effects().stream().map(effect -> effect.describe().in(language)).toList(),
					card.duration());
		}

	}

	/**
	 * The actions of the log fragment {@code match.log()[from..]} as {@code viewer} sees them. {@code match} is the
	 * state at the end of the fragment; its full log is used to find the owner of a character and the target of an
	 * expiring event (indexed once per call).
	 */
	static List<ActionView> fromLog(Match match, int from, Side viewer, Language language) {
		List<MatchEvent> log = match.log();
		// Over the full log, in one pass: the side that first played each card, and the character each event's TARGET
		// effect was last applied to.
		Map<Integer, Side> playedBy = new HashMap<>();
		Map<Integer, Integer> eventTargets = new HashMap<>();
		for (MatchEvent event : log) {
			if (event instanceof MatchEvent.CardPlayed played) {
				playedBy.putIfAbsent(played.card().instanceId(), played.side());
			}
			else if (event instanceof MatchEvent.EffectApplied applied && applied.targetCharacter() != null) {
				eventTargets.put(applied.card().instanceId(), applied.targetCharacter().instanceId());
			}
		}
		List<ActionView> actions = new ArrayList<>();
		// The EFFECT/ABILITY action that collects the following hits, and its position in actions.
		ActionView open = null;
		int openIndex = -1;
		List<Hit> hits = new ArrayList<>();
		for (int i = Math.min(Math.max(from, 0), log.size()); i < log.size(); i++) {
			MatchEvent event = log.get(i);
			int ms = FxTimings.durationMs(event, viewer);
			if (event instanceof MatchEvent.CharacterHealthChanged changed) {
				if (open != null) {
					hits.add(new Hit(changed.card().instanceId(), changed.owner().relativeTo(viewer), changed.delta()));
				}
				continue;
			}
			if (event instanceof MatchEvent.HpChanged changed) {
				if (open != null) {
					hits.add(new Hit(null, changed.affected().relativeTo(viewer), changed.to() - changed.from()));
				}
				continue;
			}
			// Defeats, draws and budget changes happen within an effect; anything else ends its hits.
			if (!(event instanceof MatchEvent.CharacterDefeated || event instanceof MatchEvent.CardDrawn
					|| event instanceof MatchEvent.CardBurned || event instanceof MatchEvent.BudgetChanged
					|| event instanceof MatchEvent.MatchEnded) && open != null) {
				actions.set(openIndex, withHits(open, hits));
				open = null;
				hits = new ArrayList<>();
			}
			ActionView action = switch (event) {
				case MatchEvent.CardPlayed e -> new Play(e.side().relativeTo(viewer), e.card().instanceId(),
						CardFaceView.of(e.card(), language), ms);
				case MatchEvent.EffectApplied e -> {
					if (e.effect().kind() == EffectKind.TRAP && e.targetCharacter() != null) {
						hits.add(new Hit(e.targetCharacter().instanceId(),
								relative(owner(match, e.targetCharacter().instanceId(), playedBy), viewer), 0));
					}
					yield new Effect(e.side().relativeTo(viewer), e.card().instanceId(), e.effect().kind(),
							e.effect().scope(), e.effect().amount(), List.of(), ms);
				}
				case MatchEvent.AbilityTriggered e -> FxTimings.shownAbility(e.keyword())
						? new Ability(e.side().relativeTo(viewer), e.card().instanceId(), e.keyword(), List.of(), ms) : null;
				case MatchEvent.Attacked e -> new Attack(e.side().relativeTo(viewer), e.attacker().instanceId(),
						e.target() == null ? null : e.target().instanceId(), e.damageDealt(), e.damageTaken(), ms);
				case MatchEvent.CardDrawn e -> new Draw(e.side().relativeTo(viewer),
						e.side() == viewer ? e.card().instanceId() : null, ms);
				case MatchEvent.CharacterDefeated e -> new Defeated(e.side().relativeTo(viewer), e.card().instanceId(), ms);
				case MatchEvent.BudgetChanged e ->
					new Budget(e.affected().relativeTo(viewer), e.current(), e.max(), e.previousCurrent(), ms);
				case MatchEvent.EventExpired e -> new Expired(e.side().relativeTo(viewer), e.card().instanceId(),
						eventTargets.get(e.card().instanceId()), e.card().card().hasEffect(EffectKind.TRAP), ms);
				case MatchEvent.MoveExplained e -> null;
				case MatchEvent.TurnStarted e -> null;
				case MatchEvent.TurnEnded e -> null;
				case MatchEvent.MatchEnded e -> null;
				case MatchEvent.CardBurned e -> null;
				// Handled above.
				case MatchEvent.CharacterHealthChanged e -> null;
				case MatchEvent.HpChanged e -> null;
			};
			if (action == null) {
				continue;
			}
			actions.add(action);
			if (action instanceof Effect || action instanceof Ability) {
				open = action;
				openIndex = actions.size() - 1;
			}
		}
		if (open != null) {
			actions.set(openIndex, withHits(open, hits));
		}
		return List.copyOf(actions);
	}

	private static ActionView withHits(ActionView action, List<Hit> hits) {
		return switch (action) {
			case Effect e -> new Effect(e.side(), e.sourceInstanceId(), e.kind(), e.scope(), e.amount(),
					List.copyOf(hits), e.durationMs());
			case Ability a -> new Ability(a.side(), a.sourceInstanceId(), a.keyword(), List.copyOf(hits),
					a.durationMs());
			default -> action;
		};
	}

	private static Side relative(Side side, Side viewer) {
		return side == null ? null : side.relativeTo(viewer);
	}

	// The board a character is on; for one no longer on the board, the side that played it.
	private static Side owner(Match match, int instanceId, Map<Integer, Side> playedBy) {
		for (Side side : Side.values()) {
			if (match.side(side).board().stream().anyMatch(c -> c.instance().instanceId() == instanceId)) {
				return side;
			}
		}
		return playedBy.get(instanceId);
	}

}
