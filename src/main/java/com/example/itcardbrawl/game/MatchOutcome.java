package com.example.itcardbrawl.game;

import java.time.Instant;
import java.util.List;

/**
 * The outcome of a start, a move or a read: the final match state, the computer turn's steps to replay in the SPA,
 * the deadline of the player's current turn, the card-play bonus granted in it and where the log fragments of the
 * replay and of the move start. The steps live only in the response (except a computer turn kept for
 * the next read after a move rejected past the deadline, see {@link MatchStore.Entry#pendingReplay()}). An empty
 * {@code replay} means there is no computer turn to show.
 *
 * @param playerTurnDeadline the moment after which the server ends the player's turn; {@code null} when it is not the
 * player's turn
 * @param replayBaseLogSize the log size before the first replay step (before the end of the player's turn; 0 when the
 * computer starts the match); 0 when there is no replay
 * @param moveBaseLogSize the log size before the player's in-turn move (play, attack, or an end of turn that finished
 * the match); the final log size when the outcome carries no such move
 * @param bonusSeconds the card-play bonus granted so far in the player's current turn (0 when it is not the player's
 * turn)
 */
public record MatchOutcome(Match match, List<Match> replay, Instant playerTurnDeadline, int replayBaseLogSize,
		int moveBaseLogSize, int bonusSeconds) {

	public MatchOutcome {
		replay = List.copyOf(replay);
	}

}
