package com.example.itcardbrawl.game;

import java.util.List;

/**
 * A deck request the deck rules or limits refuse. {@link #reason()} is the stable code the API sends (and maps to an
 * HTTP status); the message is Polish runtime text; {@link #problems()} lists the deck rule problems, if any.
 */
public class DeckException extends RuntimeException {

	public enum Reason {

		/** The deck does not exist or belongs to another player. */
		DECK_NOT_FOUND,

		/** The submitted cards break the deck rules ({@link #problems()}). */
		DECK_REJECTED,

		/** The name is blank or longer than {@link DeckService#MAX_NAME_LENGTH}. */
		DECK_NAME_INVALID,

		/** The player already has a deck with this name (case-insensitively). */
		DECK_NAME_TAKEN,

		/** The player already has {@link DeckService#MAX_DECKS} decks. */
		DECK_LIMIT,

		/** The player's only deck cannot be deleted. */
		LAST_DECK,

		/** A stored deck no longer satisfies the rules (the catalog changed), so it cannot start a match. */
		DECK_INVALID

	}

	private final Reason reason;

	private final List<DeckProblem> problems;

	public DeckException(Reason reason, String message) {
		this(reason, message, List.of());
	}

	public DeckException(Reason reason, String message, List<DeckProblem> problems) {
		super(message);
		this.reason = reason;
		this.problems = List.copyOf(problems);
	}

	public Reason reason() {
		return reason;
	}

	public List<DeckProblem> problems() {
		return problems;
	}

}
