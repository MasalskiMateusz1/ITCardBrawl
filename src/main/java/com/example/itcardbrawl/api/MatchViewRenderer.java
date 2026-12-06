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
			// The same function and inputs as the move gate (TutorialScript.allows): the view offers exactly the step's
			// moves.
			legalMoves = tutorial.allowedMoves(outcome.match(), progress, legalMoves);
		}
		MatchView view = MatchView.of(outcome.match(), outcome.replay(), outcome.replayBaseLogSize(), outcome.moveBaseLogSize(),
				outcome.bonusSeconds(), outcome.viewer(), outcome.humanSides(), outcome.mode(),
				PlayerProfile.of(outcome.participants().get(outcome.viewer().opponent())), outcome.version(), catalog,
				logFormatter, language, legalMoves);
		if (scripted) {
			view = view.withTutorial(tutorialView(outcome, progress, legalMoves, language));
			if (!tutorial.timed(progress)) {
				// The server sets no deadline for the scripted turns (MatchService): no countdown either.
				view = view.withoutTimeLimit();
			}
		}
		if (outcome.match().status() != Match.Status.FINISHED) {
			return view;
		}
		return view.withRematch(rematches.view(outcome.match().id(), outcome.playerKeys().get(outcome.viewer())));
	}

	// The step, with what it highlights and its text's params only on the viewer's turn of a match in progress (the
	// step talks about the viewer's moves).
	private TutorialView tutorialView(MatchOutcome outcome, TutorialProgress progress, List<Move> allowed,
			Language language) {
		Match match = outcome.match();
		boolean viewersTurn = match.status() == Match.Status.IN_PROGRESS && match.activeSide() == outcome.viewer();
		List<TutorialView.HighlightView> highlights = viewersTurn
				? tutorial.highlights(match, progress, allowed).stream()
					.map(highlight -> new TutorialView.HighlightView(highlight.kind().name(), highlight.instanceId()))
					.toList()
				: List.of();
		Map<String, Object> params = viewersTurn ? tutorial.params(match, progress, allowed, language) : Map.of();
		return new TutorialView(tutorial.step(progress).name(), highlights, tutorial.endTurnAllowed(progress), params);
	}

}
