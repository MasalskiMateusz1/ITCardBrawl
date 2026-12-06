package com.example.itcardbrawl.api;

import java.util.Locale;
import java.util.NoSuchElementException;
import java.util.UUID;

import com.example.itcardbrawl.config.PlayerAuthenticationToken;
import com.example.itcardbrawl.game.ChosenDeck;
import com.example.itcardbrawl.game.DeckService;
import com.example.itcardbrawl.game.Language;
import com.example.itcardbrawl.game.PvpMatchInProgressException;
import com.example.itcardbrawl.game.RematchService;

import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/matches/{id}/rematch")
public class RematchController {
	private final RematchService rematches;
	private final MatchViewRenderer renderer;
	private final DeckService decks;

	public RematchController(RematchService rematches, MatchViewRenderer renderer, DeckService decks) {
		this.rematches = rematches;
		this.renderer = renderer;
		this.decks = decks;
	}

	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	public MatchView offer(@PathVariable UUID id, @RequestBody MatchController.StartMatchRequest request,
			OAuth2AuthenticationToken authentication, Locale locale) {
		return renderer.render(rematches.offer(id, PlayerProfile.participant(authentication),
				deck(request, authentication), false), Language.from(locale));
	}

	@PostMapping("/accept")
	@ResponseStatus(HttpStatus.CREATED)
	public MatchView accept(@PathVariable UUID id, @RequestBody MatchController.StartMatchRequest request,
			OAuth2AuthenticationToken authentication, Locale locale) {
		return renderer.render(rematches.offer(id, PlayerProfile.participant(authentication),
				deck(request, authentication), true), Language.from(locale));
	}

	@DeleteMapping
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void cancel(@PathVariable UUID id, @RequestParam(defaultValue = "false") boolean leaving,
			OAuth2AuthenticationToken authentication) {
		rematches.cancel(id, PlayerAuthenticationToken.playerKey(authentication), leaving);
	}

	// An unknown or foreign deck (404) and an invalid one (409) are answered by DeckExceptionHandler.
	private ChosenDeck deck(MatchController.StartMatchRequest request, OAuth2AuthenticationToken authentication) {
		return decks.choose(PlayerAuthenticationToken.playerKey(authentication), request.deckId());
	}

	@ExceptionHandler(NoSuchElementException.class)
	@ResponseStatus(HttpStatus.NOT_FOUND)
	void missing() {}

	@ExceptionHandler(PvpMatchInProgressException.class)
	@ResponseStatus(HttpStatus.CONFLICT)
	void conflict() {}

	@ExceptionHandler(IllegalArgumentException.class)
	@ResponseStatus(HttpStatus.BAD_REQUEST)
	void invalid() {}
}
