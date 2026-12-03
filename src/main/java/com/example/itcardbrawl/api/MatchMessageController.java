package com.example.itcardbrawl.api;

import java.security.Principal;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

import com.example.itcardbrawl.config.PlayerAuthenticationToken;
import com.example.itcardbrawl.game.IllegalMoveException;
import com.example.itcardbrawl.game.Language;
import com.example.itcardbrawl.game.Match;
import com.example.itcardbrawl.game.MatchOutcome;
import com.example.itcardbrawl.game.MatchService;
import com.example.itcardbrawl.game.Move;
import com.example.itcardbrawl.game.StaleMoveException;

import org.springframework.http.HttpHeaders;
import org.springframework.messaging.Message;
import org.springframework.messaging.converter.MessageConversionException;
import org.springframework.messaging.handler.annotation.MessageExceptionHandler;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.support.MethodArgumentNotValidException;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.stereotype.Controller;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Moves over STOMP: SENDs to {@code /app/match.play}, {@code /app/match.attack} and {@code /app/match.end-turn}. The
 * result is pushed to every player of the match ({@link MatchUpdates}); a rejected move is reported to its sender only,
 * with the code {@link MatchError#STALE}, {@link MatchError#REJECTED} or {@link MatchError#NOT_FOUND}. STOMP is the only
 * move transport: the REST API keeps only starting a match and reading the current one.
 *
 * <p>The view's language comes from the SEND frame's {@code Accept-Language} native header, as over HTTP (and is
 * remembered for pushes the player does not cause, {@link PlayerLanguages}); without the header, the player's most
 * recent language. {@code /app/match.resign} gives up the match on either side's turn. A body that cannot be read as
 * the move's message is answered with {@link MatchError#REJECTED} (with the {@code requestId}, when it can be read).
 */
@Controller
public class MatchMessageController {

	private static final List<Locale> SUPPORTED_LOCALES = Arrays.stream(Language.values()).map(Language::locale)
		.toList();

	private final MatchService matchService;

	private final MatchUpdates updates;

	private final MatchPublisher publisher;

	private final PlayerLanguages languages;

	private final JsonMapper jsonMapper;

	public MatchMessageController(MatchService matchService, MatchUpdates updates, MatchPublisher publisher,
			PlayerLanguages languages, JsonMapper jsonMapper) {
		this.matchService = matchService;
		this.updates = updates;
		this.publisher = publisher;
		this.languages = languages;
		this.jsonMapper = jsonMapper;
	}

	@MessageMapping("/match.play")
	public void play(PlayMessage message, Principal principal, SimpMessageHeaderAccessor headers) {
		String playerKey = PlayerAuthenticationToken.playerKey(principal);
		handle(playerKey, message.matchId(), message.requestId(), headers, matchId -> {
			// The target side arrives relative to the caller; the sides of a match never change, so it can be resolved
			// before the move. A caller outside the match gets a stale or not-found answer from the service anyway.
			Match.Side viewer = matchService.sideIn(matchId, playerKey).orElse(Match.Side.PLAYER);
			Move move = new Move.PlayCard(message.instanceId(), MatchController.target(message.target(), viewer));
			return matchService.move(playerKey, matchId, message.turn(), move);
		});
	}

	@MessageMapping("/match.attack")
	public void attack(AttackMessage message, Principal principal, SimpMessageHeaderAccessor headers) {
		String playerKey = PlayerAuthenticationToken.playerKey(principal);
		handle(playerKey, message.matchId(), message.requestId(), headers, matchId -> matchService.move(playerKey,
				matchId, message.turn(), new Move.Attack(message.attackerId(), message.targetId())));
	}

	@MessageMapping("/match.end-turn")
	public void endTurn(EndTurnMessage message, Principal principal, SimpMessageHeaderAccessor headers) {
		String playerKey = PlayerAuthenticationToken.playerKey(principal);
		handle(playerKey, message.matchId(), message.requestId(), headers,
				matchId -> matchService.move(playerKey, matchId, message.turn(), new Move.EndTurn()));
	}

	@MessageMapping("/match.resign")
	public void resign(ResignMessage message, Principal principal, SimpMessageHeaderAccessor headers) {
		String playerKey = PlayerAuthenticationToken.playerKey(principal);
		handle(playerKey, message.matchId(), message.requestId(), headers,
				matchId -> matchService.resign(playerKey, matchId));
	}

	/**
	 * A SEND whose body is not the move's message (not JSON, or a field of the wrong type): the sender learns that the
	 * move was rejected instead of waiting for an answer that never comes.
	 */
	@MessageExceptionHandler({ MessageConversionException.class, MethodArgumentNotValidException.class })
	public void malformed(Message<?> message, Principal principal) {
		publisher.error(PlayerAuthenticationToken.playerKey(principal),
				new MatchError(requestId(message.getPayload()), MatchError.REJECTED, "Nieprawidłowa treść ruchu"));
	}

	// The requestId of an unreadable move, when the body is a JSON object with a string requestId; otherwise null.
	private String requestId(Object payload) {
		if (!(payload instanceof byte[] bytes)) {
			return null;
		}
		try {
			JsonNode requestId = jsonMapper.readTree(bytes).get("requestId");
			return requestId != null && requestId.isString() ? requestId.asString() : null;
		}
		catch (JacksonException ex) {
			return null;
		}
	}

	private void handle(String playerKey, UUID matchId, String requestId, SimpMessageHeaderAccessor headers,
			MoveAction action) {
		Language language = languages.resolve(playerKey, headers.getFirstNativeHeader(HttpHeaders.ACCEPT_LANGUAGE));
		Optional<MatchOutcome> outcome;
		try {
			if (matchId == null) {
				throw new IllegalMoveException("Brak identyfikatora partii");
			}
			outcome = action.apply(matchId);
		}
		catch (StaleMoveException ex) {
			publisher.error(playerKey, new MatchError(requestId, MatchError.STALE, ex.getMessage()));
			return;
		}
		catch (IllegalMoveException ex) {
			publisher.error(playerKey, new MatchError(requestId, MatchError.REJECTED, ex.getMessage()));
			return;
		}
		if (outcome.isEmpty()) {
			publisher.error(playerKey, new MatchError(requestId, MatchError.NOT_FOUND, "Brak bieżącej partii"));
			return;
		}
		updates.moved(outcome.get(), playerKey, requestId, language);
	}

	// Mirrors LocaleConfig: the best supported match of the Accept-Language value, Polish by default.
	static Language language(String acceptLanguage) {
		if (acceptLanguage == null || acceptLanguage.isBlank()) {
			return Language.PL;
		}
		try {
			Locale best = Locale.lookup(Locale.LanguageRange.parse(acceptLanguage), SUPPORTED_LOCALES);
			return best == null ? Language.PL : Language.from(best);
		}
		catch (IllegalArgumentException ex) {
			return Language.PL;
		}
	}

	@FunctionalInterface
	private interface MoveAction {

		Optional<MatchOutcome> apply(UUID matchId);

	}

	/** Plays card {@code instanceId}; {@code target} is {@code null} for a card that takes no target. */
	public record PlayMessage(UUID matchId, String requestId, int turn, int instanceId,
			MatchController.TargetRequest target) {
	}

	/** {@code targetId == null} means an attack on the opponent player (their HP). */
	public record AttackMessage(UUID matchId, String requestId, int turn, int attackerId, Integer targetId) {
	}

	/** Ends the sender's turn. {@code turn} lets the server reject a move made against a stale view. */
	public record EndTurnMessage(UUID matchId, String requestId, int turn) {
	}

	/** Giving up the match: allowed on either side's turn, so it carries no turn number. */
	public record ResignMessage(UUID matchId, String requestId) {
	}

}
