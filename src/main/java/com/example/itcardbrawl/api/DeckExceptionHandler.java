package com.example.itcardbrawl.api;

import com.example.itcardbrawl.game.DeckException;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/**
 * Maps every deck error to one {@link DeckErrorView}, for the deck endpoints and for any controller that resolves a
 * deck (e.g. to start a match), so a missing or invalid deck answers the same everywhere: not found → 404, content
 * or name breaking the rules → 400, a name taken, the deck limit, the last deck or a deck that no longer fits the
 * rules → 409.
 */
@RestControllerAdvice
public class DeckExceptionHandler {

	@ExceptionHandler(DeckException.class)
	public ResponseEntity<DeckErrorView> deckError(DeckException ex) {
		return ResponseEntity.status(status(ex.reason()))
			.body(new DeckErrorView(ex.reason().name(), ex.getMessage(), ex.problems()));
	}

	static HttpStatus status(DeckException.Reason reason) {
		return switch (reason) {
			case DECK_NOT_FOUND -> HttpStatus.NOT_FOUND;
			case DECK_REJECTED, DECK_NAME_INVALID -> HttpStatus.BAD_REQUEST;
			case DECK_NAME_TAKEN, DECK_LIMIT, LAST_DECK, DECK_INVALID -> HttpStatus.CONFLICT;
		};
	}

}
