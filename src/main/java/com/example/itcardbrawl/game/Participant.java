package com.example.itcardbrawl.game;

import java.util.Objects;

/** Who controls one side of a match: a signed-in player or the computer. */
public sealed interface Participant {

	/**
	 * A signed-in player. {@code playerKey} is {@code "<registrationId>:<principalName>"}; {@code displayName} and
	 * {@code avatarUrl} may be {@code null} while the profile is not known.
	 */
	record Human(String playerKey, String displayName, String avatarUrl) implements Participant {

		public Human {
			Objects.requireNonNull(playerKey, "playerKey");
		}

	}

	/** The in-process {@link ComputerOpponent}. */
	record Computer() implements Participant {
	}

}
