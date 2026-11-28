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

	/** The opponent's draw flying into its hand; the player's own draw has no FX. */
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
	 * The duration of the action projected from each log event ({@code durations[i]} for {@code log[i]}); 0 for an
	 * event without an action or without FX.
	 */
	public static int[] durations(List<MatchEvent> log) {
		int[] durations = new int[log.size()];
		for (int i = 0; i < log.size(); i++) {
			MatchEvent event = log.get(i);
			durations[i] = switch (event) {
				case MatchEvent.CardPlayed e -> PLAY_MS;
				case MatchEvent.EffectApplied e -> effect(e.effect().kind(), e.effect().scope());
				case MatchEvent.AbilityTriggered e -> shownAbility(e.keyword()) ? ABILITY_MS : 0;
				case MatchEvent.Attacked e -> ATTACK_MS;
				case MatchEvent.CardDrawn e -> e.side() == Side.OPPONENT ? OPPONENT_DRAW_MS : 0;
				case MatchEvent.BudgetChanged e -> e.current() > e.previousCurrent() ? BUDGET_UP_MS : 0;
				case MatchEvent.EventExpired e -> isTrap(e.card()) ? TRAP_EXPIRED_MS : 0;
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
		return durations;
	}

	/** The total duration of the log fragment {@code log[from..]}: a response's {@code fxMs}. */
	public static int fragmentMs(List<MatchEvent> log, int from) {
		int[] durations = durations(log);
		int sum = 0;
		for (int i = Math.min(Math.max(from, 0), log.size()); i < log.size(); i++) {
			sum += durations[i];
		}
		return sum;
	}

	/**
	 * How long a replay step is shown: its fragment {@code step.log()[baseLogSize..]}, but at least
	 * {@link MatchRules#REPLAY_STEP}, so a step without FX keeps the plain pace.
	 */
	public static int stepMs(Match step, int baseLogSize) {
		return Math.max((int) MatchRules.REPLAY_STEP.toMillis(), fragmentMs(step.log(), baseLogSize));
	}

	/**
	 * How long the SPA plays a computer turn before the player's turn: the {@link #stepMs} of every step but the last,
	 * which is never shown (the final view replaces it). Step {@code i} starts at the previous step's log size, the
	 * first at {@code replayBaseLogSize}.
	 */
	public static long replayMs(List<Match> replay, int replayBaseLogSize) {
		long sum = 0;
		for (int i = 0; i < replay.size() - 1; i++) {
			sum += stepMs(replay.get(i), i == 0 ? replayBaseLogSize : replay.get(i - 1).log().size());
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


	private static boolean isTrap(CardInstance event) {
		return event.card().effects() != null
				&& event.card().effects().stream().anyMatch(effect -> effect.kind() == EffectKind.TRAP);
	}

}
