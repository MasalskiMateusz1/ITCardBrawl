package com.example.itcardbrawl.api;

/**
 * A match view pushed to one player on {@code /user/queue/match}.
 *
 * @param requestId the client's id of the move this push answers; {@code null} when the push is not an answer to the
 * recipient's own move (the other player's move, a server-side update)
 * @param view the match as the recipient sees it
 */
public record MatchPush(String requestId, MatchView view) {
}
