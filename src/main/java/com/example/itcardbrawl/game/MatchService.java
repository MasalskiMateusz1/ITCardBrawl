package com.example.itcardbrawl.game;

import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import com.example.itcardbrawl.game.Match.Side;
import com.example.itcardbrawl.game.Match.Status;
import com.example.itcardbrawl.game.MatchStore.Entry;

import org.springframework.stereotype.Component;

/**
 * Orchestration of a player's match: start, player moves, the computer turn and the player's turn time limit. Every
 * move, together with any resulting computer turn, runs in a single atomic update {@link MatchStore#update}.
 *
 * <p>The player's turn deadline is set when their turn starts: now + the playback of the computer turn shown first
 * ({@link FxTimings#replayMs}) + {@link MatchRules#TURN_LIMIT} + {@link MatchRules#TURN_GRACE}. Every card the player
 * plays extends it by {@link MatchRules#CARD_PLAY_BONUS}, until the playable turn reaches {@link MatchRules#TURN_CAP}.
 * It is checked lazily: every {@link #move} and {@link #current} first ends an expired player turn (with the computer
 * turn), in the same atomic update.
 */
@Component
public class MatchService {

	private static final int NO_MOVE = Entry.NO_PENDING_MOVE;

	private final MatchFactory factory;

	private final MatchEngine engine;

	private final ComputerOpponent opponent;

	private final MatchStore store;

	private final Clock clock;

	public MatchService(MatchFactory factory, MatchEngine engine, ComputerOpponent opponent, MatchStore store,
			Clock clock) {
		this.factory = factory;
		this.engine = engine;
		this.opponent = opponent;
		this.store = store;
		this.clock = clock;
	}

	/**
	 * Creates a new player match, replacing the previous one. When the computer starts, its turn is played right away;
	 * {@code replay} is then the starting state and the state after each computer move, otherwise it is empty.
	 *
	 * @throws IllegalArgumentException when the faction does not exist or is not playable
	 */
	public MatchOutcome start(String playerKey, String factionId) {
		Match match = factory.create(factionId);
		List<Match> replay = List.of();
		if (match.activeSide() == Side.OPPONENT) {
			List<Match> steps = opponent.playTurnSteps(match);
			replay = withFirst(match, steps);
			match = steps.isEmpty() ? match : steps.getLast();
		}
		// The starting step is the factory match: its actions start at the beginning of the log.
		Instant deadline = deadline(match, replay, 0, clock.instant());
		store.save(playerKey, new Entry(match, deadline));
		return new MatchOutcome(match, replay, deadline, 0, match.log().size(), 0);
	}

	/**
	 * Applies a player move; after an end of turn in a match in progress it also plays the computer turn.
	 * {@code replay} is then the state after the player's end of turn and the state after each computer move; for
	 * any other move it is empty. When the player's turn deadline has passed, the turn is ended automatically first
	 * (and stored) and the move is rejected as stale, because the turn number has changed; the computer turn is kept
	 * in the entry so that the next {@link #current} replays it.
	 *
	 * @return the new match state, or {@link Optional#empty()} when the player has no current match
	 * @throws StaleMoveException when {@code matchId} or {@code turn} does not match the current match, or the turn
	 * has just ended automatically
	 * @throws IllegalMoveException when the move breaks the rules
	 */
	public Optional<MatchOutcome> move(String playerKey, UUID matchId, int turn, Move move) {
		// The steps are produced in the same atomic update, but the store accepts only the final state —
		// so we carry them out of the lambda through local holders. The store may invoke the lambda again (write
		// conflict), so every attempt starts with empty steps.
		AtomicReference<List<Match>> replay = new AtomicReference<>(List.of());
		AtomicInteger replayBase = new AtomicInteger();
		AtomicInteger moveBase = new AtomicInteger(NO_MOVE);
		AtomicBoolean timedOut = new AtomicBoolean();
		Optional<Entry> updated = store.update(playerKey, current -> {
			replay.set(List.of());
			replayBase.set(0);
			moveBase.set(NO_MOVE);
			timedOut.set(false);
			Instant now = clock.instant();
			if (expired(current, now)) {
				// The expired turn is ended and stored with its computer turn for the next read (the SPA reloads
				// after the 409); the move itself is stale (thrown after the update).
				timedOut.set(true);
				// A finishing end of turn (no computer turn) keeps its fragment's base for the next read instead.
				return endPlayerTurn(current.match(), now, replay, replayBase, moveBase)
					.withPendingReplay(replay.get(), replayBase.get())
					.withPendingMove(moveBase.get());
			}
			Match match = current.match();
			if (!match.id().equals(matchId)) {
				throw new StaleMoveException("Ruch dotyczy innej partii niż bieżąca");
			}
			if (match.turnNumber() != turn) {
				throw new StaleMoveException("Ruch dotyczy innej tury niż bieżąca");
			}
			if (move instanceof Move.EndTurn) {
				return endPlayerTurn(match, now, replay, replayBase, moveBase);
			}
			moveBase.set(match.log().size());
			Match after = engine.apply(match, Side.PLAYER, move);
			if (!after.isPlayerTurn()) {
				return new Entry(after, null);
			}
			Entry next = current.withMatch(after);
			return move instanceof Move.PlayCard ? next.withBonus(cardPlayBonus(next.bonusSeconds())) : next;
		});
		if (timedOut.get()) {
			throw new StaleMoveException("Tura zakończyła się automatycznie po upływie limitu czasu");
		}
		return updated.map(entry -> outcome(entry, replay.get(), replayBase.get(), moveBase.get()));
	}

	/**
	 * The player's current match. When the player's turn deadline has passed, the turn is ended automatically first;
	 * {@code replay} is then the computer turn as after a manual end of turn. A computer turn kept by a move rejected
	 * after the deadline is returned once and cleared; so is the end-of-turn fragment of such a move when that end of
	 * turn finished the match (as the outcome's move). Otherwise {@code replay} is empty.
	 */
	public Optional<MatchOutcome> current(String playerKey) {
		AtomicReference<List<Match>> replay = new AtomicReference<>(List.of());
		AtomicInteger replayBase = new AtomicInteger();
		AtomicInteger moveBase = new AtomicInteger(NO_MOVE);
		return store.update(playerKey, current -> {
			replay.set(List.of());
			replayBase.set(0);
			moveBase.set(NO_MOVE);
			Instant now = clock.instant();
			if (expired(current, now)) {
				return endPlayerTurn(current.match(), now, replay, replayBase, moveBase);
			}
			if (!current.pendingReplay().isEmpty() || current.pendingMoveBaseLogSize() != NO_MOVE) {
				replay.set(current.pendingReplay());
				replayBase.set(current.pendingReplayBaseLogSize());
				moveBase.set(current.pendingMoveBaseLogSize());
				return current.withPendingReplay(List.of(), 0).withPendingMove(NO_MOVE);
			}
			return current;
		}).map(entry -> outcome(entry, replay.get(), replayBase.get(), moveBase.get()));
	}

	// Ends the player's turn and plays the computer turn; the steps go to replay, the log size before the end of the
	// turn to replayBase, the new deadline into the entry. When the end of the turn itself finishes the match (the
	// player's OVERTIME), there is no computer turn: the end-of-turn fragment becomes the response's actions instead
	// (moveBase), so the SPA shows the finishing ability before the result.
	private Entry endPlayerTurn(Match match, Instant now, AtomicReference<List<Match>> replay,
			AtomicInteger replayBase, AtomicInteger moveBase) {
		replayBase.set(match.log().size());
		Match after = engine.apply(match, Side.PLAYER, new Move.EndTurn());
		if (after.status() == Status.IN_PROGRESS) {
			List<Match> steps = opponent.playTurnSteps(after);
			replay.set(withFirst(after, steps));
			after = steps.isEmpty() ? after : steps.getLast();
		}
		else {
			moveBase.set(match.log().size());
		}
		return new Entry(after, deadline(after, replay.get(), replayBase.get(), now));
	}

	private static boolean expired(Entry entry, Instant now) {
		return entry.match().isPlayerTurn() && entry.playerTurnDeadline() != null
				&& now.isAfter(entry.playerTurnDeadline());
	}

	// The SPA starts counting the turn limit after the replay, so the server allows for its playback (the same
	// FxTimings the view reports) and for a grace period.
	private static Instant deadline(Match match, List<Match> replay, int replayBase, Instant now) {
		if (!match.isPlayerTurn()) {
			return null;
		}
		return now.plusMillis(FxTimings.replayMs(replay, replayBase))
			.plus(MatchRules.TURN_LIMIT)
			.plus(MatchRules.TURN_GRACE);
	}

	// The bonus for one card play: CARD_PLAY_BONUS, but the playable turn never exceeds TURN_CAP.
	private static int cardPlayBonus(int bonusSeconds) {
		long room = MatchRules.TURN_CAP.minus(MatchRules.TURN_LIMIT).toSeconds() - bonusSeconds;
		return (int) Math.max(0, Math.min(MatchRules.CARD_PLAY_BONUS.toSeconds(), room));
	}

	// moveBase == NO_MOVE: the outcome carries no in-turn move (nor a finishing end of turn), so its action fragment is
	// empty.
	private static MatchOutcome outcome(Entry entry, List<Match> replay, int replayBase, int moveBase) {
		return new MatchOutcome(entry.match(), replay, entry.playerTurnDeadline(), replay.isEmpty() ? 0 : replayBase,
				moveBase == NO_MOVE ? entry.match().log().size() : moveBase,
				entry.match().isPlayerTurn() ? entry.bonusSeconds() : 0);
	}

	private static List<Match> withFirst(Match first, List<Match> rest) {
		List<Match> all = new ArrayList<>(rest.size() + 1);
		all.add(first);
		all.addAll(rest);
		return all;
	}

}
