package com.example.itcardbrawl.api;

import java.util.EnumMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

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
 *
 * <p>Pushes follow the commit order of the match: the publishes of one match run under a per-match lock, and each push
 * is checked against the last {@link MatchOutcome#version()} published to that side. A strictly older outcome (a
 * change that committed before one already published, but reached its publish later) is not sent: the mover gets the
 * current stored state with their {@code requestId} instead, so their request is still answered, and everyone else
 * gets nothing. An outcome of the same version is published (e.g. a change of the rematch offer on a finished match).
 * The bookkeeping of a match is dropped once the match is gone from the store.
 */
@Component
public class MatchUpdates {

	private final MatchService matchService;

	private final MatchViewRenderer renderer;

	private final MatchPublisher publisher;

	private final PlayerLanguages languages;

	/** Per match: the version last published to each side. Each map is also the lock of its match's publishes. */
	private final Map<UUID, Map<Match.Side, Long>> published = new ConcurrentHashMap<>();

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
		UUID matchId = outcome.match().id();
		Map<Match.Side, Long> versions = versions(matchId);
		synchronized (versions) {
			Map<Match.Side, String> players = matchService.players(matchId);
			players.forEach((side, playerKey) -> {
				if (!playerKey.equals(moverKey)) {
					publish(versions, outcome, side, playerKey);
					return;
				}
				// An outdated answer is replaced by the stored state, so the mover still gets their requestId.
				Optional<MatchOutcome> answer = outdated(versions, outcome, side)
						? matchService.stored(matchId, side) : Optional.of(outcome);
				answer.ifPresent(current -> {
					publisher.publish(playerKey, new MatchPush(requestId, renderer.render(current, moverLanguage)));
					versions.put(side, current.version());
				});
			});
		}
	}

	/**
	 * Pushes a change nobody asked for with a move (no {@code requestId}) to every player of the match except
	 * {@code exceptKey}, who already got it as the answer to their request ({@code null}: everyone).
	 */
	public void changed(MatchOutcome outcome, String exceptKey) {
		Map<Match.Side, Long> versions = versions(outcome.match().id());
		synchronized (versions) {
			outcome.playerKeys().forEach((side, playerKey) -> {
				if (!playerKey.equals(exceptKey)) {
					publish(versions, outcome, side, playerKey);
				}
			});
		}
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

	/** A new match replaces its players' previous ones: drop the bookkeeping of matches gone from the store. */
	@EventListener
	public void started(RematchService.Started event) {
		published.keySet().removeIf(matchId -> matchService.players(matchId).isEmpty());
	}

	private Map<Match.Side, Long> versions(UUID matchId) {
		return published.computeIfAbsent(matchId, id -> new EnumMap<>(Match.Side.class));
	}

	// The side has already been sent a state committed after this one.
	private static boolean outdated(Map<Match.Side, Long> versions, MatchOutcome outcome, Match.Side side) {
		Long last = versions.get(side);
		return last != null && outcome.version() < last;
	}

	// The same state change rendered for another member: only the viewer differs. Dropped when outdated for them.
	private void publish(Map<Match.Side, Long> versions, MatchOutcome outcome, Match.Side side, String playerKey) {
		if (outdated(versions, outcome, side)) {
			return;
		}
		MatchView view = renderer.render(outcome.seenBy(side), languages.of(playerKey));
		publisher.publish(playerKey, new MatchPush(null, view));
		versions.put(side, outcome.version());
	}

}
