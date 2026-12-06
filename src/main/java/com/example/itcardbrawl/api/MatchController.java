package com.example.itcardbrawl.api;

import java.util.EnumSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.UUID;

import com.example.itcardbrawl.api.MatchView.CardFaceView;
import com.example.itcardbrawl.config.PlayerAuthenticationToken;
import com.example.itcardbrawl.game.Ability;
import com.example.itcardbrawl.game.AbilityKeyword;
import com.example.itcardbrawl.game.Card;
import com.example.itcardbrawl.game.CardCatalog;
import com.example.itcardbrawl.game.ChosenDeck;
import com.example.itcardbrawl.game.DeckService;
import com.example.itcardbrawl.game.Faction;
import com.example.itcardbrawl.game.IllegalMoveException;
import com.example.itcardbrawl.game.Language;
import com.example.itcardbrawl.game.MatchOutcome;
import com.example.itcardbrawl.game.Match;
import com.example.itcardbrawl.game.MatchService;
import com.example.itcardbrawl.game.PvpMatchInProgressException;
import com.example.itcardbrawl.game.Target;

import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping(path = "/api", produces = MediaType.APPLICATION_JSON_VALUE)
public class MatchController {

	private final CardCatalog catalog;

	private final MatchService matchService;

	private final MatchViewRenderer renderer;

	private final DeckService decks;

	public MatchController(CardCatalog catalog, MatchService matchService, MatchViewRenderer renderer,
			DeckService decks) {
		this.catalog = catalog;
		this.matchService = matchService;
		this.renderer = renderer;
		this.decks = decks;
	}

	@GetMapping("/factions")
	public List<FactionSummary> factions(Locale locale) {
		Language language = Language.from(locale);
		return catalog.playableFactions().stream()
			.map(f -> new FactionSummary(f.id(), f.name().in(language), f.description().in(language),
					keywords(f, language),
					catalog.showcase(f.id()).stream().map(card -> CardFaceView.of(card, language)).toList()))
			.toList();
	}

	// The distinct ability keywords of the faction's own cards, in enum order, as localized labels.
	private List<String> keywords(Faction faction, Language language) {
		EnumSet<AbilityKeyword> keywords = EnumSet.noneOf(AbilityKeyword.class);
		catalog.cardsOf(faction.id()).stream().map(Card::ability).filter(Objects::nonNull)
			.map(Ability::keyword).forEach(keywords::add);
		return keywords.stream().map(keyword -> keyword.label().in(language)).toList();
	}

	@PostMapping(path = "/matches", consumes = MediaType.APPLICATION_JSON_VALUE)
	@ResponseStatus(HttpStatus.CREATED)
	public MatchView start(@RequestBody StartMatchRequest request, OAuth2AuthenticationToken authentication,
			Locale locale) {
		// An unknown or foreign deck (404) and a deck that no longer fits the rules (409) go to DeckExceptionHandler.
		ChosenDeck deck = decks.choose(playerKey(authentication), request.deckId());
		MatchOutcome outcome;
		try {
			outcome = matchService.start(PlayerProfile.participant(authentication), deck);
		}
		catch (PvpMatchInProgressException ex) {
			// A match against another player is not replaced by a computer one; it ends by its own rules or resign.
			throw new ResponseStatusException(HttpStatus.CONFLICT, ex.getMessage(), ex);
		}
		return view(outcome, locale);
	}

	/** Starts the guided tutorial from its staged position, replacing the player's computer match or tutorial. */
	@PostMapping("/matches/tutorial")
	@ResponseStatus(HttpStatus.CREATED)
	public MatchView startTutorial(OAuth2AuthenticationToken authentication, Locale locale) {
		MatchOutcome outcome;
		try {
			outcome = matchService.startTutorial(PlayerProfile.participant(authentication));
		}
		catch (PvpMatchInProgressException ex) {
			// As in start: a match against another player is not replaced by the tutorial.
			throw new ResponseStatusException(HttpStatus.CONFLICT, ex.getMessage(), ex);
		}
		return view(outcome, locale);
	}

	@GetMapping("/matches/current/active")
	public boolean hasActiveMatch(OAuth2AuthenticationToken authentication) {
		return matchService.hasActiveMatch(playerKey(authentication));
	}

	@GetMapping("/matches/current")
	public ResponseEntity<MatchView> current(OAuth2AuthenticationToken authentication, Locale locale) {
		// Deliberate side effect of a GET: the turn deadline is checked lazily (no background jobs), so a read past the
		// deadline ends the player's turn and plays the computer turn. It only does what the next request would do
		// anyway and is idempotent afterwards. Steps to replay only when the turn has just ended automatically (or
		// was ended by a move rejected past the deadline).
		return respond(matchService.current(playerKey(authentication)).orElse(null), locale);
	}

	// No current match for the player yields 404.
	private ResponseEntity<MatchView> respond(MatchOutcome outcome, Locale locale) {
		return outcome == null ? ResponseEntity.notFound().build() : ResponseEntity.ok(view(outcome, locale));
	}

	private MatchView view(MatchOutcome outcome, Locale locale) {
		return renderer.render(outcome, Language.from(locale));
	}

	private static String playerKey(OAuth2AuthenticationToken authentication) {
		return PlayerAuthenticationToken.playerKey(authentication);
	}

	/**
	 * {@code keywords} are the localized labels of the faction's ability keywords; {@code showcase} the cards the
	 * faction select screen shows (the first in full, the rest compact).
	 */
	public record FactionSummary(String id, String name, String description, List<String> keywords,
			List<CardFaceView> showcase) {
	}

	/** The id of one of the caller's own decks; also the body of a rematch offer and its acceptance. */
	public record StartMatchRequest(UUID deckId) {
	}

	/** {@code side} is relative to the caller: {@code PLAYER} is their own side. */
	public record TargetRequest(String kind, Integer instanceId, Match.Side side) {
	}

	/** The event target in absolute sides; {@code request.side()} is relative to {@code viewer}. */
	static Target target(TargetRequest request, Match.Side viewer) {
		if (request == null) {
			return null;
		}
		if ("CHARACTER".equals(request.kind()) && request.instanceId() != null && request.side() == null) {
			return new Target.Character(request.instanceId());
		}
		if ("PLAYER".equals(request.kind()) && request.instanceId() == null && request.side() != null) {
			return new Target.Player(request.side().absoluteFrom(viewer));
		}
		throw new IllegalMoveException("Nieprawidłowy cel wydarzenia");
	}

}
