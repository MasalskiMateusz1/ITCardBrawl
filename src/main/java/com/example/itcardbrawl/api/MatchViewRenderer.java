package com.example.itcardbrawl.api;

import com.example.itcardbrawl.game.CardCatalog;
import com.example.itcardbrawl.game.Language;
import com.example.itcardbrawl.game.MatchEngine;
import com.example.itcardbrawl.game.MatchOutcome;

import org.springframework.stereotype.Component;

/** Renders a {@link MatchOutcome} as the {@link MatchView} of its viewer, for both REST responses and STOMP pushes. */
@Component
public class MatchViewRenderer {

	private final CardCatalog catalog;

	private final MatchLogFormatter logFormatter;

	private final MatchEngine engine;

	public MatchViewRenderer(CardCatalog catalog, MatchLogFormatter logFormatter, MatchEngine engine) {
		this.catalog = catalog;
		this.logFormatter = logFormatter;
		this.engine = engine;
	}

	public MatchView render(MatchOutcome outcome, Language language) {
		return MatchView.of(outcome.match(), outcome.replay(), outcome.replayBaseLogSize(), outcome.moveBaseLogSize(),
				outcome.bonusSeconds(), outcome.viewer(), outcome.humanSides(), outcome.mode(),
				PlayerProfile.of(outcome.participants().get(outcome.viewer().opponent())), catalog, logFormatter,
				language, engine.legalMoves(outcome.match(), outcome.viewer()));
	}

}
