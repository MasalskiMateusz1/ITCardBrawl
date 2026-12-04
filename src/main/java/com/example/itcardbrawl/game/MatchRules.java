package com.example.itcardbrawl.game;

import java.time.Duration;

/**
 * Match rule constants in one place.
 *
 * <p>Starting state = the start of the starting side's turn 1: both sides have {@link #STARTING_HAND} cards in hand,
 * the starting side has a budget of {@link #STARTING_BUDGET}/{@link #STARTING_BUDGET}, the other side 0/0. The
 * non-starting side also gets the catalog's second player bonus card ({@link CardCatalog#secondPlayerBonus()}) on top
 * of its hand. The budget grows by {@link #BUDGET_PER_TURN} per own turn up to {@link #BUDGET_CAP}. Every turn starts by drawing {@link #DRAW_PER_TURN} card, except the starting side's first turn
 * (rule enforced since S-03).
 */
public final class MatchRules {

	public static final int DECK_SIZE = 30;

	public static final int STARTING_HAND = 5;

	/** A player's starting and maximum HP; healing does not raise HP above this value. */
	public static final int MAX_HP = 30;

	public static final int BUDGET_CAP = 10;

	/** The starting side's current and maximum budget in its first turn (the other side starts at 0/0). */
	public static final int STARTING_BUDGET = 1;

	/** How much a side's maximum budget grows at the start of each of its turns (up to {@link #BUDGET_CAP}). */
	public static final int BUDGET_PER_TURN = 1;

	public static final int DRAW_PER_TURN = 1;

	/** A card drawn with a full hand is burned (goes to the graveyard). */
	public static final int HAND_LIMIT = 10;

	/** Maximum number of characters on one side's board. */
	public static final int BOARD_LIMIT = 5;

	/** Time the player has for one turn; after it the server ends the turn on the next request. */
	public static final Duration TURN_LIMIT = Duration.ofSeconds(45);

	/** Extra server-side allowance on top of the turn limit for network and rendering delays. */
	public static final Duration TURN_GRACE = Duration.ofSeconds(3);

	/**
	 * The minimum time a replayed computer step is shown in the SPA; a step with FX is shown for their total
	 * ({@link FxTimings#stepMs}).
	 */
	public static final Duration REPLAY_STEP = Duration.ofMillis(700);

	/** Playing time added to the player's turn for every card they play, up to {@link #TURN_CAP}. */
	public static final Duration CARD_PLAY_BONUS = Duration.ofSeconds(7);

	/** The longest playable turn: {@link #TURN_LIMIT} plus the card-play bonus (without the replay and the grace). */
	public static final Duration TURN_CAP = Duration.ofSeconds(90);

	/** A side whose turns end by the deadline this many times in a row abandons the match (and loses). */
	public static final int ABANDON_AFTER_TIMEOUTS = 3;

	private MatchRules() {
	}

}
