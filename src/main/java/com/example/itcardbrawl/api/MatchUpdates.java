package com.example.itcardbrawl.api;

import java.util.Map;

import com.example.itcardbrawl.game.Language;
import com.example.itcardbrawl.game.Match;
import com.example.itcardbrawl.game.MatchOutcome;
import com.example.itcardbrawl.game.MatchService;

import org.springframework.stereotype.Component;

/**
 * Publishes a match state change to every player of the match, each with their own {@link MatchView} (never one
 * serialized view for both: that would leak the mover's hand). Only the mover's push carries the move's
 * {@code requestId}.
 */
@Component
public class MatchUpdates {

	// The language of a player who did not cause the update is not known here; the API default (as in LocaleConfig).
	private static final Language DEFAULT_LANGUAGE = Language.PL;

	private final MatchService matchService;

	private final MatchViewRenderer renderer;

	private final MatchPublisher publisher;

	public MatchUpdates(MatchService matchService, MatchViewRenderer renderer, MatchPublisher publisher) {
		this.matchService = matchService;
		this.renderer = renderer;
		this.publisher = publisher;
	}

	/**
	 * @param outcome the result of the mover's move, seen from the mover's side
	 * @param moverKey the player who made the move
	 * @param requestId the client's id of the move, echoed to the mover only
	 * @param moverLanguage the language of the mover's view
	 */
	public void moved(MatchOutcome outcome, String moverKey, String requestId, Language moverLanguage) {
		Map<Match.Side, String> players = matchService.players(outcome.match().id());
		players.forEach((side, playerKey) -> {
			if (playerKey.equals(moverKey)) {
				publisher.publish(playerKey, new MatchPush(requestId, renderer.render(outcome, moverLanguage)));
			}
			else {
				publisher.publish(playerKey, new MatchPush(null, renderer.render(seenBy(outcome, side),
						DEFAULT_LANGUAGE)));
			}
		});
	}

	// The same state change rendered for another member: only the viewer differs.
	private static MatchOutcome seenBy(MatchOutcome outcome, Match.Side viewer) {
		return new MatchOutcome(outcome.match(), viewer, outcome.humanSides(), outcome.replay(), outcome.turnDeadline(),
				outcome.replayBaseLogSize(), outcome.moveBaseLogSize(), outcome.bonusSeconds());
	}

}
