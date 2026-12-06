package com.example.itcardbrawl.game;

import java.util.List;

/** A stored deck that no longer satisfies the deck rules (the catalog changed), so it cannot start a match. */
public class DeckInvalidException extends DeckException {

	public DeckInvalidException(List<DeckProblem> problems) {
		super(Reason.DECK_INVALID, "Talia nie spełnia już zasad gry - popraw ją w edytorze", problems);
	}

}
