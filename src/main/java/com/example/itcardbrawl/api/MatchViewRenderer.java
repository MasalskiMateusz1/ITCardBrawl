package com.example.itcardbrawl.api;

import java.util.List;
import java.util.Map;

import com.example.itcardbrawl.game.RematchService;
import com.example.itcardbrawl.game.CardCatalog;
import com.example.itcardbrawl.game.Language;
import com.example.itcardbrawl.game.Match;
import com.example.itcardbrawl.game.MatchEngine;
import com.example.itcardbrawl.game.MatchOutcome;
import com.example.itcardbrawl.game.Move;
import com.example.itcardbrawl.game.TutorialProgress;
import com.example.itcardbrawl.game.TutorialScript;

import org.springframework.stereotype.Component;

/**
 * Renders a {@link MatchOutcome} as the {@link MatchView} of its viewer, for both REST responses and STOMP pushes. While
 * a tutorial's script runs, the view's legal moves are only those the current step allows, and the view carries the
 * step ({@link TutorialView}).
 */
@Component
public class MatchViewRenderer {

	private final CardCatalog catalog;

	private final MatchLogFormatter logFormatter;

	private final MatchEngine engine;

	private final RematchService rematches;

	private final TutorialScript tutorial;

	public MatchViewRenderer(CardCatalog catalog, MatchLogFormatter logFormatter, MatchEngine engine,
			RematchService rematches, TutorialScript tutorial) {
		this.rematches = rematches;
		this.catalog = catalog;
		this.logFormatter = logFormatter;
		this.engine = engine;
		this.tutorial = tutorial;
	}

	public MatchView render(MatchOutcome outcome, Language language) {
		TutorialProgress progress = outcome.tutorial();
		boolean scripted = progress != null && progress.running();
		List<Move> legalMoves = engine.legalMoves(outcome.match(), outcome.viewer());
		if (scripted) {
			List<Move> allowed = tutorial.allowedMoves(outcome.match(), progress, legalMoves);
			legalMoves = legalMoves.stream().filter(allowed::contains).toList();
		}
		MatchView view = MatchView.of(outcome.match(), outcome.replay(), outcome.replayBaseLogSize(), outcome.moveBaseLogSize(),
				outcome.bonusSeconds(), outcome.viewer(), outcome.humanSides(), outcome.mode(),
				PlayerProfile.of(outcome.participants().get(outcome.viewer().opponent())), outcome.version(), catalog,
				logFormatter, language, legalMoves);
		if (scripted) {
			view = view.withTutorial(new TutorialView(tutorial.step(progress), List.of(),
					tutorial.endTurnAllowed(progress), Map.of()));
		}
		if (outcome.match().status() != Match.Status.FINISHED) {
			return view;
		}
		return view.withRematch(rematches.view(outcome.match().id(), outcome.playerKeys().get(outcome.viewer())));
	}

}
