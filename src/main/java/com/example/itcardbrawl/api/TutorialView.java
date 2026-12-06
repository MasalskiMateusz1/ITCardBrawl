package com.example.itcardbrawl.api;

import java.util.List;
import java.util.Map;

/**
 * The current tutorial step for the SPA: which text to show, what to highlight and whether the turn may end. The
 * board's legality flags ({@code playable}, {@code canAttack}) already show only the step's moves.
 *
 * @param step the step id; the SPA's texts are keyed by it
 * @param highlights the board elements the step talks about; never the opponent's hand or deck
 * @param endTurnAllowed whether the step allows ending the turn
 * @param params the numbers and card names the step's text needs, already in the request language
 */
public record TutorialView(String step, List<HighlightView> highlights, boolean endTurnAllowed,
		Map<String, Object> params) {

	public TutorialView {
		highlights = List.copyOf(highlights);
		params = Map.copyOf(params);
	}

	/**
	 * One highlighted element. {@code kind} is one of {@code HAND_CARD}, {@code CHARACTER} (both with
	 * {@code instanceId}), {@code BUDGET}, {@code END_TURN}, {@code EVENTS} or {@code OPPONENT_HERO} (without).
	 */
	public record HighlightView(String kind, Integer instanceId) {
	}

}
