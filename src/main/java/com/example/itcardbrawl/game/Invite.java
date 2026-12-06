package com.example.itcardbrawl.game;

import java.time.Duration;
import java.time.Instant;
import java.util.Objects;

/**
 * A single-use invitation to a match between two players: the host chose their deck and waits for a friend to join
 * with the code before {@code expiresAt}.
 *
 * @param code the short code the host shares ({@link InviteService#CODE_LENGTH} characters)
 * @param host the inviting player (with their name and avatar, shown to the joining player)
 * @param hostDeck the snapshot of the deck the host plays (later edits of the stored deck do not change it)
 * @param expiresAt the moment after which the code no longer works
 */
public record Invite(String code, Participant.Human host, ChosenDeck hostDeck, Instant expiresAt) {

	/** How long an unused code stays valid. */
	public static final Duration TTL = Duration.ofMinutes(15);

	public Invite {
		Objects.requireNonNull(code, "code");
		Objects.requireNonNull(host, "host");
		Objects.requireNonNull(hostDeck, "hostDeck");
		Objects.requireNonNull(expiresAt, "expiresAt");
	}

	/** The code still works at {@code now}. */
	public boolean liveAt(Instant now) {
		return now.isBefore(expiresAt);
	}

}
