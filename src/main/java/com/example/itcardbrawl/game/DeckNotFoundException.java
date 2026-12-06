package com.example.itcardbrawl.game;

/** The deck does not exist or belongs to another player; both look the same to the caller. */
public class DeckNotFoundException extends DeckException {

	public DeckNotFoundException() {
		super(Reason.DECK_NOT_FOUND, "Nie znaleziono talii");
	}

}
