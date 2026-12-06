package com.example.itcardbrawl.api;

import java.util.List;
import java.util.Locale;
import java.util.UUID;

import com.example.itcardbrawl.api.MatchView.CardFaceView;
import com.example.itcardbrawl.config.PlayerAuthenticationToken;
import com.example.itcardbrawl.game.CardCatalog;
import com.example.itcardbrawl.game.DeckEntry;
import com.example.itcardbrawl.game.DeckNotFoundException;
import com.example.itcardbrawl.game.DeckProblem;
import com.example.itcardbrawl.game.DeckRejectedException;
import com.example.itcardbrawl.game.DeckRules;
import com.example.itcardbrawl.game.DeckService;
import com.example.itcardbrawl.game.Faction;
import com.example.itcardbrawl.game.Language;
import com.example.itcardbrawl.game.MatchRules;

import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * The signed-in player's own decks. Another player's deck does not exist for the caller (404). The rules live in
 * {@link DeckService} and {@link DeckRules}; errors are {@link DeckErrorView}s from {@link DeckExceptionHandler}.
 */
@RestController
@RequestMapping(path = "/api/decks", produces = MediaType.APPLICATION_JSON_VALUE)
public class DeckController {

	private final DeckService decks;

	private final CardCatalog catalog;

	public DeckController(DeckService decks, CardCatalog catalog) {
		this.decks = decks;
		this.catalog = catalog;
	}

	/** The player's decks, most recently changed first; the first call seeds the starter decks. */
	@GetMapping
	public List<DeckService.Summary> list(OAuth2AuthenticationToken authentication, Locale locale) {
		return decks.list(playerKey(authentication), Language.from(locale));
	}

	@PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
	@ResponseStatus(HttpStatus.CREATED)
	public DeckView create(@RequestBody CreateDeckRequest request, OAuth2AuthenticationToken authentication,
			Locale locale) {
		return DeckView.of(decks.create(playerKey(authentication), Language.from(locale), request.name(),
				request.factionId(), entries(request.cards())));
	}

	/** The cards a deck of the faction may hold, localized like {@code /api/factions}, with the deck limits. */
	@GetMapping("/pool")
	public DeckPoolView pool(@RequestParam(required = false) String factionId, Locale locale) {
		if (catalog.faction(factionId).filter(Faction::playable).isEmpty()) {
			throw new DeckRejectedException(List.of(DeckProblem.of(DeckProblem.Code.UNKNOWN_FACTION)));
		}
		Language language = Language.from(locale);
		return new DeckPoolView(factionId, DeckRules.MAX_COPIES, MatchRules.DECK_SIZE,
				catalog.pool(factionId).stream().map(card -> CardFaceView.of(card, language)).toList());
	}

	@GetMapping("/{id}")
	public DeckView get(@PathVariable UUID id, OAuth2AuthenticationToken authentication) {
		return decks.get(playerKey(authentication), id).map(DeckView::of).orElseThrow(DeckNotFoundException::new);
	}

	/** Renames the deck and replaces its cards; the faction cannot change. */
	@PutMapping(path = "/{id}", consumes = MediaType.APPLICATION_JSON_VALUE)
	public DeckView update(@PathVariable UUID id, @RequestBody UpdateDeckRequest request,
			OAuth2AuthenticationToken authentication) {
		return DeckView.of(decks.update(playerKey(authentication), id, request.name(), entries(request.cards())));
	}

	@DeleteMapping("/{id}")
	public ResponseEntity<Void> delete(@PathVariable UUID id, OAuth2AuthenticationToken authentication) {
		decks.delete(playerKey(authentication), id);
		return ResponseEntity.noContent().build();
	}

	private static String playerKey(OAuth2AuthenticationToken authentication) {
		return PlayerAuthenticationToken.playerKey(authentication);
	}

	// A missing list is an empty deck; a missing entry stays a problem for the rules to report.
	private static List<DeckEntry> entries(List<DeckCardView> cards) {
		return cards == null ? List.of()
				: cards.stream().map(card -> card == null ? null : new DeckEntry(card.cardId(), card.copies()))
					.toList();
	}

	public record CreateDeckRequest(String name, String factionId, List<DeckCardView> cards) {
	}

	public record UpdateDeckRequest(String name, List<DeckCardView> cards) {
	}

	public record DeckCardView(String cardId, int copies) {
	}

	/** A deck with its cards and, when it no longer fits today's catalog, its problems. */
	public record DeckView(UUID id, String name, String factionId, List<DeckCardView> cards, boolean valid,
			List<DeckProblem> problems) {

		static DeckView of(DeckService.Details details) {
			return new DeckView(details.id(), details.name(), details.factionId(),
					details.cards().stream().map(entry -> new DeckCardView(entry.card(), entry.copies())).toList(),
					details.valid(), details.problems());
		}

	}

	/** The cards a deck of the faction may hold, at most {@code maxCopies} each, {@code deckSize} in total. */
	public record DeckPoolView(String factionId, int maxCopies, int deckSize, List<CardFaceView> cards) {
	}

}
