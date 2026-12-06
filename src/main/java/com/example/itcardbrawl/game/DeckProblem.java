package com.example.itcardbrawl.game;

/**
 * One way a deck breaks the deck rules ({@link DeckRules}). {@code cardId} names the card the problem is about, and
 * is {@code null} for problems of the whole deck ({@link Code#UNKNOWN_FACTION}, {@link Code#WRONG_SIZE}) and for an
 * entry without a card id. The code is stable: the SPA maps it to its own text.
 */
public record DeckProblem(Code code, String cardId) {

	public enum Code {

		/** The deck's faction does not exist or is not playable. */
		UNKNOWN_FACTION,

		/** The card is not in the catalog. */
		UNKNOWN_CARD,

		/** The card belongs to another playable faction (only the deck's faction and the neutral pool are allowed). */
		FOREIGN_CARD,

		/** The card's copies are outside {@link DeckRules#MIN_COPIES}–{@link DeckRules#MAX_COPIES}. */
		COPIES_OUT_OF_RANGE,

		/** The deck does not have exactly {@link MatchRules#DECK_SIZE} cards. */
		WRONG_SIZE

	}

	public static DeckProblem of(Code code) {
		return new DeckProblem(code, null);
	}

	public static DeckProblem of(Code code, String cardId) {
		return new DeckProblem(code, cardId);
	}

}
