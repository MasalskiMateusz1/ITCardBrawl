package com.example.itcardbrawl.api;

import java.util.Map;

import com.example.itcardbrawl.game.RematchService;
import com.example.itcardbrawl.game.Language;
import com.example.itcardbrawl.game.Match;
import com.example.itcardbrawl.game.MatchOutcome;
import com.example.itcardbrawl.game.MatchService;
import com.example.itcardbrawl.game.TurnTimedOut;

import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * Publishes a match state change to every player of the match, each with their own {@link MatchView} (never one
 * serialized view for both: that would leak the mover's hand). Only the mover's push carries the move's
 * {@code requestId}. A player who did not cause the change gets their view in their most recent language
 * ({@link PlayerLanguages}).
 */
@Component
public class MatchUpdates {

	private final MatchService matchService;

	private final MatchViewRenderer renderer;

	private final MatchPublisher publisher;

	private final PlayerLanguages languages;

	public MatchUpdates(MatchService matchService, MatchViewRenderer renderer, MatchPublisher publisher,
			PlayerLanguages languages) {
		this.matchService = matchService;
		this.renderer = renderer;
		this.publisher = publisher;
		this.languages = languages;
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
				publish(outcome, side, playerKey);
			}
		});
	}

	/**
	 * Pushes a change nobody asked for with a move (no {@code requestId}) to every player of the match except
	 * {@code exceptKey}, who already got it as the answer to their request ({@code null}: everyone).
	 */
	public void changed(MatchOutcome outcome, String exceptKey) {
		outcome.playerKeys().forEach((side, playerKey) -> {
			if (!playerKey.equals(exceptKey)) {
				publish(outcome, side, playerKey);
			}
		});
	}

	@EventListener
	public void rematchChanged(RematchService.Changed event) {
		changed(event.outcome(), event.exceptKey());
	}

	/** A turn ended by the deadline: everyone but the player whose request noticed it is told. */
	@EventListener
	public void timedOut(TurnTimedOut event) {
		changed(event.outcome(), event.causedBy());
	}

	// The same state change rendered for another member: only the viewer differs.
	private void publish(MatchOutcome outcome, Match.Side side, String playerKey) {
		MatchView view = renderer.render(outcome.seenBy(side), languages.of(playerKey));
		publisher.publish(playerKey, new MatchPush(null, view));
	}

}
