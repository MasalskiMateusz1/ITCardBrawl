package com.example.itcardbrawl.game;

/**
 * A player's turn ended by the deadline (or the match finished because that player abandoned it), published by
 * {@link MatchService} after the change is stored, so every player of the match can be told.
 *
 * @param outcome the new state, as seen by one of the match's players (re-render it per recipient with
 * {@link MatchOutcome#seenBy})
 * @param causedBy the player whose request noticed the expired deadline (they get the new state, or a stale-move
 * error, as the answer to that request); {@code null} when the server-side sweep did
 */
public record TurnTimedOut(MatchOutcome outcome, String causedBy) {
}
