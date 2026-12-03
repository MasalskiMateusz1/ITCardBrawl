package com.example.itcardbrawl.api;

/**
 * A rejected move, pushed to its sender only on {@code /user/queue/errors}.
 *
 * @param requestId the client's id of the rejected move ({@code null} when the client sent none)
 * @param code {@link #STALE}, {@link #REJECTED} or {@link #NOT_FOUND}
 * @param message a human-readable reason
 */
public record MatchError(String requestId, String code, String message) {

	/** The move is for another match or turn (the state is unchanged); the client should resync. */
	public static final String STALE = "STALE";

	/** The move breaks the rules or is malformed. */
	public static final String REJECTED = "REJECTED";

	/** The player has no current match. */
	public static final String NOT_FOUND = "NOT_FOUND";

}
