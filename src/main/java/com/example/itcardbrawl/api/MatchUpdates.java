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
 *
 * <p>Views are rendered before the per-match lock is taken, and the lock covers only the version check, the publish
 * and recording the version. Rendering a finished match reads the rematch state under the {@link MatchService}
 * monitor, while {@link RematchService} fires its changes (which take this lock) holding that monitor: rendering under
 * the lock would take the two in opposite orders and could deadlock.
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
		Map<Match.Side, String> players = matchService.players(matchId);
		Map<Match.Side, MatchPush> pushes = new EnumMap<>(Match.Side.class);
		players.forEach((side, playerKey) -> pushes.put(side, playerKey.equals(moverKey)
				? new MatchPush(requestId, renderer.render(outcome, moverLanguage))
				: new MatchPush(null, renderer.render(outcome.seenBy(side), languages.of(playerKey)))));
		Map<Match.Side, Long> versions = versions(matchId);
		Match.Side outdatedMover = null;
		synchronized (versions) {
			for (Map.Entry<Match.Side, String> player : players.entrySet()) {
				Match.Side side = player.getKey();
				if (!send(versions, outcome.version(), side, player.getValue(), pushes.get(side))
						&& player.getValue().equals(moverKey)) {
					outdatedMover = side;
				}
			}
		}
		if (outdatedMover != null) {
			answerWithStored(matchId, outdatedMover, moverKey, requestId, moverLanguage, versions);
		}
	}

	/**
	 * Pushes a change nobody asked for with a move (no {@code requestId}) to every player of the match except
	 * {@code exceptKey}, who already got it as the answer to their request ({@code null}: everyone).
	 */
	public void changed(MatchOutcome outcome, String exceptKey) {
		Map<Match.Side, String> recipients = new EnumMap<>(Match.Side.class);
		outcome.playerKeys().forEach((side, playerKey) -> {
			if (!playerKey.equals(exceptKey)) {
				recipients.put(side, playerKey);
			}
		});
		Map<Match.Side, MatchPush> pushes = new EnumMap<>(Match.Side.class);
		recipients.forEach((side, playerKey) -> pushes.put(side,
				new MatchPush(null, renderer.render(outcome.seenBy(side), languages.of(playerKey)))));
		Map<Match.Side, Long> versions = versions(outcome.match().id());
		synchronized (versions) {
			recipients.forEach((side, playerKey) -> send(versions, outcome.version(), side, playerKey,
					pushes.get(side)));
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

	// An outdated answer is replaced by the stored state, so the mover still gets their requestId. Rendered outside
	// the lock like every view; read again if a newer state was published to the mover meanwhile.
	private void answerWithStored(UUID matchId, Match.Side side, String moverKey, String requestId, Language language,
			Map<Match.Side, Long> versions) {
		Optional<MatchOutcome> current = matchService.stored(matchId, side);
		while (current.isPresent()) {
			MatchPush push = new MatchPush(requestId, renderer.render(current.get(), language));
			synchronized (versions) {
				if (send(versions, current.get().version(), side, moverKey, push)) {
					return;
				}
			}
			current = matchService.stored(matchId, side);
		}
	}

	// Publishes the push unless the side has already been sent a state committed after this one; records the version.
	// Called under the match's lock.
	private boolean send(Map<Match.Side, Long> versions, long version, Match.Side side, String playerKey,
			MatchPush push) {
		Long last = versions.get(side);
		if (last != null && version < last) {
			return false;
		}
		publisher.publish(playerKey, push);
		versions.put(side, version);
		return true;
	}

}
