package com.example.itcardbrawl.game;

import java.util.List;

import com.example.itcardbrawl.game.Match.Side;

/**
 * How long the SPA shows each action of a move, in one place: the view's {@code durationMs}/{@code fxMs} and the
 * player's turn deadline (the replay allowance) are both computed here, so the server allows exactly the time the
 * SPA waits. Durations are priced per log event: an event that the view turns into an action gets that action's
 * duration, any other event 0, so the sum over a log fragment equals the sum over its actions.
 */
public final class FxTimings {

	/** A card revealed face-up at the board centre. */
	public static final int PLAY_MS = 1150;

	/** DAMAGE on a chosen target, PLAYER_DAMAGE on the opponent's hero. */
	public static final int DAMAGE_TARGET_MS = 750;

	public static final int TRAP_MS = 850;

	/** HEAL on a chosen target. */
	public static final int HEAL_TARGET_MS = 1000;

	/** DAMAGE/HEAL over an area scope (boards, with or without the hero). */
	public static final int AREA_MS = 700;

	public static final int ABILITY_MS = 750;

	public static final int ATTACK_MS = 900;

	/** The opponent's draw flying into its hand; the viewer's own draw has no FX. */
	public static final int OPPONENT_DRAW_MS = 600;

	/** A budget whose current value went up. */
	public static final int BUDGET_UP_MS = 500;

	/** An expiring trap releasing its character. */
	public static final int TRAP_EXPIRED_MS = 500;

	private FxTimings() {
	}

	/** Whether an ability is shown as an action (the others only change stats the board already displays). */
	public static boolean shownAbility(AbilityKeyword keyword) {
		return keyword == AbilityKeyword.ON_PLAY_DAMAGE || keyword == AbilityKeyword.HEAL
				|| keyword == AbilityKeyword.OVERTIME;
	}

	/**
	 * The duration of the action projected from {@code event} on {@code viewer}'s screen; 0 for an event without an
	 * action or without FX.
	 */
	public static int durationMs(MatchEvent event, Side viewer) {
		return switch (event) {
			case MatchEvent.CardPlayed e -> PLAY_MS;
			case MatchEvent.EffectApplied e -> effect(e.effect().kind(), e.effect().scope());
			case MatchEvent.AbilityTriggered e -> shownAbility(e.keyword()) ? ABILITY_MS : 0;
			case MatchEvent.Attacked e -> ATTACK_MS;
			case MatchEvent.CardDrawn e -> e.side() != viewer ? OPPONENT_DRAW_MS : 0;
			case MatchEvent.BudgetChanged e -> e.current() > e.previousCurrent() ? BUDGET_UP_MS : 0;
			case MatchEvent.EventExpired e -> e.card().card().hasEffect(EffectKind.TRAP) ? TRAP_EXPIRED_MS : 0;
			case MatchEvent.CharacterDefeated e -> 0;
			case MatchEvent.TurnStarted e -> 0;
			case MatchEvent.CardBurned e -> 0;
			case MatchEvent.HpChanged e -> 0;
			case MatchEvent.CharacterHealthChanged e -> 0;
			case MatchEvent.TurnEnded e -> 0;
			case MatchEvent.MatchEnded e -> 0;
			case MatchEvent.MoveExplained e -> 0;
		};
	}

	/** The total duration of the log fragment {@code log[from..]} for {@code viewer}: a response's {@code fxMs}. */
	public static int fragmentMs(List<MatchEvent> log, int from, Side viewer) {
		int sum = 0;
		for (int i = Math.min(Math.max(from, 0), log.size()); i < log.size(); i++) {
			sum += durationMs(log.get(i), viewer);
		}
		return sum;
	}

	/**
	 * How long a replay step is shown: its fragment {@code step.log()[baseLogSize..]}, but at least
	 * {@link MatchRules#REPLAY_STEP}, so a step without FX keeps the plain pace.
	 */
	public static int stepMs(Match step, int baseLogSize, Side viewer) {
		return Math.max((int) MatchRules.REPLAY_STEP.toMillis(), fragmentMs(step.log(), baseLogSize, viewer));
	}

	/**
	 * How long {@code viewer}'s SPA plays a computer turn before their turn starts counting: the {@link #stepMs} of
	 * every step, the last included (the SPA plays it over the final view before the countdown starts). Step {@code i}
	 * starts at the previous step's log size, the first at {@code replayBaseLogSize}.
	 */
	public static long replayMs(List<Match> replay, int replayBaseLogSize, Side viewer) {
		long sum = 0;
		for (int i = 0; i < replay.size(); i++) {
			sum += stepMs(replay.get(i), i == 0 ? replayBaseLogSize : replay.get(i - 1).log().size(), viewer);
		}
		return sum;
	}

	private static int effect(EffectKind kind, EffectScope scope) {
		return switch (kind) {
			case PLAYER_DAMAGE -> DAMAGE_TARGET_MS;
			case DAMAGE -> scope == EffectScope.TARGET ? DAMAGE_TARGET_MS : AREA_MS;
			case HEAL -> scope == EffectScope.TARGET ? HEAL_TARGET_MS : AREA_MS;
			case TRAP -> TRAP_MS;
			case DRAW, BUDGET_GAIN, BUDGET_MAX, ATTACK, HEALTH, GUARD, RUSH -> 0;
		};
	}

}
