package com.example.itcardbrawl.api;

import java.time.Instant;
import java.util.Locale;
import java.util.UUID;

import com.example.itcardbrawl.config.PlayerAuthenticationToken;
import com.example.itcardbrawl.game.ChosenDeck;
import com.example.itcardbrawl.game.DeckService;
import com.example.itcardbrawl.game.Invite;
import com.example.itcardbrawl.game.InviteNotFoundException;
import com.example.itcardbrawl.game.InviteService;
import com.example.itcardbrawl.game.Language;
import com.example.itcardbrawl.game.MatchOutcome;
import com.example.itcardbrawl.game.OwnInviteException;
import com.example.itcardbrawl.game.PvpMatchInProgressException;

import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Invites to a match between two players. The host creates a code with one of their decks (one live invite at a time;
 * the invite keeps a snapshot of the deck) and may cancel it; another signed-in player looks the code up and joins with
 * one of their own decks, which starts the match: the guest gets the view as the answer, the host a push
 * ({@link MatchUpdates}).
 *
 * <p>Errors: an unknown, used, cancelled or expired code → 404; an unknown or foreign deck → 404
 * {@code DECK_NOT_FOUND} and a deck that no longer fits the rules → 409 {@code DECK_INVALID} (both from
 * {@link DeckExceptionHandler}); joining your own code → 422; a match the rules refuse (a player against themselves,
 * a guard behind the 422) → 400; the host or the guest already in a PvP match in progress → 409.
 */
@RestController
@RequestMapping(path = "/api/invites", produces = MediaType.APPLICATION_JSON_VALUE)
public class InviteController {

	private final InviteService invites;

	private final MatchViewRenderer renderer;

	private final MatchUpdates updates;

	private final DeckService decks;

	public InviteController(InviteService invites, MatchViewRenderer renderer, MatchUpdates updates,
			DeckService decks) {
		this.invites = invites;
		this.renderer = renderer;
		this.updates = updates;
		this.decks = decks;
	}

	/** 201 with a new invite, or 200 with the host's live invite when they already have one. */
	@PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
	public ResponseEntity<InviteView> create(@RequestBody InviteRequest request,
			OAuth2AuthenticationToken authentication) {
		ChosenDeck deck = decks.choose(PlayerAuthenticationToken.playerKey(authentication), request.deckId());
		InviteService.Created created = invites.create(PlayerProfile.participant(authentication), deck);
		return ResponseEntity.status(created.isNew() ? HttpStatus.CREATED : HttpStatus.OK)
			.body(InviteView.of(created.invite()));
	}

	/** The host's live invite, so a reloaded waiting screen can restore it; 404 when there is none. */
	@GetMapping("/current")
	public ResponseEntity<InviteView> current(OAuth2AuthenticationToken authentication) {
		return ResponseEntity.of(invites.current(PlayerAuthenticationToken.playerKey(authentication))
			.map(InviteView::of));
	}

	/** Who invites, for the join screen. */
	@GetMapping("/{code}")
	public ResponseEntity<InviteDetails> details(@PathVariable String code) {
		return ResponseEntity.of(invites.find(code).map(InviteDetails::of));
	}

	@PostMapping(path = "/{code}/join", consumes = MediaType.APPLICATION_JSON_VALUE)
	@ResponseStatus(HttpStatus.CREATED)
	public MatchView join(@PathVariable String code, @RequestBody InviteRequest request,
			OAuth2AuthenticationToken authentication, Locale locale) {
		ChosenDeck deck = decks.choose(PlayerAuthenticationToken.playerKey(authentication), request.deckId());
		MatchOutcome outcome = invites.join(code, PlayerProfile.participant(authentication), deck);
		updates.changed(outcome, PlayerAuthenticationToken.playerKey(authentication));
		return renderer.render(outcome, Language.from(locale));
	}

	/** Only the host can cancel their invite; for anyone else it does not exist (404). */
	@DeleteMapping("/{code}")
	public ResponseEntity<Void> cancel(@PathVariable String code, OAuth2AuthenticationToken authentication) {
		return invites.cancel(code, PlayerAuthenticationToken.playerKey(authentication))
				? ResponseEntity.noContent().build() : ResponseEntity.notFound().build();
	}

	@ExceptionHandler(InviteNotFoundException.class)
	public ResponseEntity<ErrorView> notFound(InviteNotFoundException ex) {
		return ResponseEntity.status(HttpStatus.NOT_FOUND).body(new ErrorView(ex.getMessage()));
	}

	@ExceptionHandler(OwnInviteException.class)
	public ResponseEntity<ErrorView> ownInvite(OwnInviteException ex) {
		return ResponseEntity.status(HttpStatus.UNPROCESSABLE_CONTENT).body(new ErrorView(ex.getMessage()));
	}

	@ExceptionHandler(IllegalArgumentException.class)
	public ResponseEntity<ErrorView> badRequest(IllegalArgumentException ex) {
		return ResponseEntity.badRequest().body(new ErrorView(ex.getMessage()));
	}

	@ExceptionHandler(PvpMatchInProgressException.class)
	public ResponseEntity<ErrorView> conflict(PvpMatchInProgressException ex) {
		return ResponseEntity.status(HttpStatus.CONFLICT).body(new ErrorView(ex.getMessage()));
	}

	/** The id of one of the caller's own decks. */
	public record InviteRequest(UUID deckId) {
	}

	/** The host's invite: the code to share, when it stops working and the faction and name of the host's deck. */
	public record InviteView(String code, Instant expiresAt, String factionId, String deckName) {

		static InviteView of(Invite invite) {
			return new InviteView(invite.code(), invite.expiresAt(), invite.hostDeck().faction().id(),
					invite.hostDeck().name());
		}

	}

	/** An invite as the joining player sees it. */
	public record InviteDetails(String hostName, String hostAvatarUrl, String hostFactionId, String hostDeckName,
			Instant expiresAt) {

		static InviteDetails of(Invite invite) {
			return new InviteDetails(invite.host().displayName(), invite.host().avatarUrl(),
					invite.hostDeck().faction().id(), invite.hostDeck().name(), invite.expiresAt());
		}

	}

	public record ErrorView(String message) {
	}

}
