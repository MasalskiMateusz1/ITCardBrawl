package com.example.itcardbrawl.game;

import java.util.List;

/** Submitted deck content that breaks the deck rules. */
public class DeckRejectedException extends DeckException {

	public DeckRejectedException(List<DeckProblem> problems) {
		super(Reason.DECK_REJECTED, "Talia nie spełnia zasad budowania talii", problems);
	}

}
