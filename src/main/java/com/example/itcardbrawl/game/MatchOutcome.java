package com.example.itcardbrawl.game;

import java.time.Instant;
import java.util.List;
import java.util.Set;

/**
 * The outcome of a start, a move or a read for one player: the final match state, the computer turn's steps to replay
 * in the SPA, the deadline of the current turn, the card-play bonus granted in it and where the log fragments of the
 * replay and of the move start. The steps live only in the response (except a turn kept for the next read after a
 * move rejected past the deadline, see {@link MatchStore.Entry#pendingReplays()}). An empty {@code replay} means there
 * is no computer turn to show.
 *
 * @param viewer the side the player controls; the view is rendered for it
 * @param humanSides the sides controlled by players (their turns have a time limit)
 * @param turnDeadline the moment after which the server ends the active side's turn; {@code null} when the active side
 * is not a player
 * @param replayBaseLogSize the log size before the first replay step (before the end of the player's turn; 0 when the
 * computer starts the match); 0 when there is no replay
 * @param moveBaseLogSize the log size before the player's in-turn move (play, attack, or an end of turn that finished
 * the match); the final log size when the outcome carries no such move
 * @param bonusSeconds the card-play bonus granted so far in the current turn (0 when the active side is not a player)
 */
public record MatchOutcome(Match match, Match.Side viewer, Set<Match.Side> humanSides, List<Match> replay,
		Instant turnDeadline, int replayBaseLogSize, int moveBaseLogSize, int bonusSeconds) {

	public MatchOutcome {
		humanSides = Set.copyOf(humanSides);
		replay = List.copyOf(replay);
	}

}
