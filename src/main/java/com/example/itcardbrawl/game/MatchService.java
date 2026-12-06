package com.example.itcardbrawl.game;

import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import com.example.itcardbrawl.game.Match.Side;
import com.example.itcardbrawl.game.Match.Status;
import com.example.itcardbrawl.game.MatchStore.Entry;
import com.example.itcardbrawl.game.MatchStore.PendingReplay;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;

/**
 * Orchestration of a player's match: start, moves, the computer turn and the turn time limit. Every call resolves the
 * caller's side from the match membership ({@link MatchStore.Entry#sides()}) and acts as that side. Every move, together
 * with any resulting computer turn, runs in a single atomic update {@link MatchStore#update}. The computer plays only
 * when the side to move is {@link Participant.Computer}.
 *
 * <p>A player's turn deadline is set when their turn starts: now + the playback shown first (the computer turn,
 * {@link FxTimings#replayMs}, or in PvP the end of the other player's turn, {@link FxTimings#fragmentMs}) +
 * {@link MatchRules#TURN_LIMIT} + {@link MatchRules#TURN_GRACE}. Every card the player plays extends it by
 * {@link MatchRules#CARD_PLAY_BONUS}, until the playable turn reaches {@link MatchRules#TURN_CAP}.
 * It is checked lazily: every {@link #move} and {@link #current} first ends an expired player turn (with the computer
 * turn), in the same atomic update; {@link #expire} does the same from the server-side sweep. Every turn ended by the
 * deadline is published as a {@link TurnTimedOut} event, so the other players of the match can be told. A side whose
 * turns end by the deadline {@link MatchRules#ABANDON_AFTER_TIMEOUTS} times in a row abandons the match; ending a turn
 * itself resets its count.
 *
 * <p>In a tutorial ({@link MatchMode#TUTORIAL}) with its script running, only the moves of the current step
 * ({@link TutorialScript}) are accepted, the end of the turn included; each accepted move moves the script on, and the
 * opponent plays the scripted rounds until the script hands over to the normal computer. The scripted turns have no
 * deadline ({@link TutorialScript#timed}), so the lesson cannot be lost by letting turns run out; the turn limit
 * returns with the farewell step.
 */
@Component
public class MatchService {

	private static final int NO_MOVE = PendingReplay.NO_PENDING_MOVE;

	private final MatchFactory factory;

	private final MatchEngine engine;

	private final ComputerOpponent opponent;

	private final TutorialScript tutorial;

	private final MatchStore store;

	private final Clock clock;

	private final ApplicationEventPublisher events;

	/** Without anyone listening for {@link TurnTimedOut} (unit tests). */
	public MatchService(MatchFactory factory, MatchEngine engine, ComputerOpponent opponent, TutorialScript tutorial,
			MatchStore store, Clock clock) {
		this(factory, engine, opponent, tutorial, store, clock, event -> {
		});
	}

	@Autowired
	public MatchService(MatchFactory factory, MatchEngine engine, ComputerOpponent opponent, TutorialScript tutorial,
			MatchStore store, Clock clock, ApplicationEventPublisher events) {
		this.factory = factory;
		this.engine = engine;
		this.opponent = opponent;
		this.tutorial = tutorial;
		this.store = store;
		this.clock = clock;
		this.events = events;
	}

	/**
	 * Creates a new match against the computer, replacing the player's previous one; the player controls
	 * {@link Side#PLAYER}. When the computer starts, its turn is played right away; {@code replay} is then the starting
	 * state and the state after each computer move, otherwise it is empty.
	 *
	 * @throws IllegalArgumentException when the faction does not exist or is not playable
	 * @throws PvpMatchInProgressException when the player is in a PvP match in progress
	 */
	public MatchOutcome start(String playerKey, String factionId) {
		return start(new Participant.Human(playerKey, null, null), factionId);
	}

	/** {@link #start(String, String)} with the player's name and avatar. */
	public synchronized MatchOutcome start(Participant.Human player, String factionId) {
		requireNotInPvp(player.playerKey());
		Match match = factory.create(factionId);
		Entry entry = Entry.computer(match, player, null);
		List<Match> replay = List.of();
		if (!entry.isHuman(match.activeSide())) {
			List<Match> steps = opponentTurn(entry.tutorial(), false, match);
			replay = withFirst(match, steps);
			match = steps.isEmpty() ? match : steps.getLast();
		}
		// The starting step is the factory match: its actions start at the beginning of the log.
		entry = entry.nextTurn(match, deadline(entry, match, replay, 0, NO_MOVE, clock.instant()));
		store.save(entry);
		events.publishEvent(new RematchService.Started(entry.playerKeys()));
		return outcome(entry, Side.PLAYER, replay, 0, NO_MOVE);
	}

	/**
	 * Starts the tutorial ({@link MatchMode#TUTORIAL}) from the staged position of {@link TutorialScript#start()},
	 * replacing the player's previous computer match or tutorial; the player controls {@link Side#PLAYER} and is to
	 * move, so there is no replay. The scripted turns have no turn limit ({@link TutorialScript#timed}).
	 *
	 * @throws PvpMatchInProgressException when the player is in a PvP match in progress
	 */
	public synchronized MatchOutcome startTutorial(Participant.Human player) {
		requireNotInPvp(player.playerKey());
		Match match = tutorial.start();
		Entry entry = Entry.tutorial(match, player, null);
		entry = entry.withTutorial(tutorial.settle(match, entry.tutorial()));
		entry = entry.nextTurn(match, deadline(entry, match, List.of(), 0, NO_MOVE, clock.instant()));
		store.save(entry);
		events.publishEvent(new RematchService.Started(entry.playerKeys()));
		return outcome(entry, Side.PLAYER, List.of(), 0, NO_MOVE);
	}

	/**
	 * Creates a match between two players, replacing their previous (computer) matches: {@code host} controls
	 * {@link Side#PLAYER} with {@code hostFactionId}, {@code guest} {@link Side#OPPONENT} with {@code guestFactionId}.
	 * The starting side is random, as against the computer, and its turn limit starts now.
	 *
	 * @return the new match, seen by the guest
	 * @throws IllegalArgumentException when a faction does not exist or is not playable, or both players are the same
	 * @throws PvpMatchInProgressException when either player is in a PvP match in progress
	 */
	public synchronized MatchOutcome startPvp(Participant.Human host, String hostFactionId, Participant.Human guest,
			String guestFactionId) {
		if (host.playerKey().equals(guest.playerKey())) {
			throw new IllegalArgumentException("Gracz nie może grać sam ze sobą");
		}
		requireNotInPvp(host.playerKey());
		requireNotInPvp(guest.playerKey());
		Match match = factory.create(hostFactionId, guestFactionId);
		Entry entry = Entry.pvp(match, host, guest, null);
		entry = entry.nextTurn(match, deadline(entry, match, List.of(), 0, NO_MOVE, clock.instant()));
		store.save(entry);
		events.publishEvent(new RematchService.Started(entry.playerKeys()));
		return outcome(entry, Side.OPPONENT, List.of(), 0, NO_MOVE);
	}

	void openedInvite(String playerKey) {
		events.publishEvent(new RematchService.Started(List.of(playerKey)));
	}

	public boolean hasActiveMatch(String playerKey) {
		return store.findByPlayer(playerKey).filter(entry -> entry.match().status() == Status.IN_PROGRESS).isPresent();
	}

	/** The player's current match is a PvP match in progress. */
	public boolean inPvp(String playerKey) {
		return store.findByPlayer(playerKey)
			.filter(entry -> entry.mode() == MatchMode.PVP && entry.match().status() == Status.IN_PROGRESS)
			.isPresent();
	}

	private void requireNotInPvp(String playerKey) {
		if (inPvp(playerKey)) {
			throw new PvpMatchInProgressException("Gracz jest w trakcie partii z innym graczem");
		}
	}

	/**
	 * The side the player controls in the given match, or empty when there is no such match or they are not a member.
	 * The sides of a match never change, so the answer stays valid for the match's lifetime.
	 */
	public Optional<Side> sideIn(UUID matchId, String playerKey) {
		return store.find(matchId).flatMap(entry -> entry.sideOf(playerKey));
	}

	/**
	 * The players of the match by the side they control (one entry in a computer match, two in PvP); empty when there
	 * is no such match.
	 */
	public Map<Side, String> players(UUID matchId) {
		Map<Side, String> players = new EnumMap<>(Side.class);
		store.find(matchId).ifPresent(entry -> entry.sides().forEach((side, participant) -> {
			if (participant instanceof Participant.Human human) {
				players.put(side, human.playerKey());
			}
		}));
		return players;
	}

	/**
	 * Applies a move as the player's side; after an end of turn in a match in progress it also plays the computer turn
	 * when the computer is to move. {@code replay} is then the state after the end of turn and the state after each
	 * computer move; for any other move it is empty. An end of turn without a computer turn (it finishes the match, or
	 * the other player is to move) is the outcome's move fragment instead. When the active player's turn deadline has
	 * passed, the turn is ended automatically first (and stored) and the move is rejected as stale, because the turn
	 * number has changed;
	 * what followed is kept in the entry so that the caller's next {@link #current} replays it.
	 *
	 * @param move the move in absolute sides
	 * @return the new match state, or {@link Optional#empty()} when the player has no current match
	 * @throws StaleMoveException when {@code matchId} or {@code turn} does not match the current match, or the turn
	 * has just ended automatically
	 * @throws IllegalMoveException when the move breaks the rules
	 */
	public Optional<MatchOutcome> move(String playerKey, UUID matchId, int turn, Move move) {
		// The steps are produced in the same atomic update, but the store accepts only the final state —
		// so we carry them out of the lambda through local holders. The store may invoke the lambda again (write
		// conflict), so every attempt starts with empty steps.
		AtomicReference<Side> viewer = new AtomicReference<>();
		AtomicReference<List<Match>> replay = new AtomicReference<>(List.of());
		AtomicInteger replayBase = new AtomicInteger();
		AtomicInteger moveBase = new AtomicInteger(NO_MOVE);
		AtomicBoolean timedOut = new AtomicBoolean();
		Optional<Entry> updated = store.updateByPlayer(playerKey, current -> {
			replay.set(List.of());
			replayBase.set(0);
			moveBase.set(NO_MOVE);
			timedOut.set(false);
			Side side = member(current, playerKey);
			viewer.set(side);
			Instant now = clock.instant();
			if (expired(current, now)) {
				// The expired turn is ended and stored with what followed for the caller's next read (the SPA reloads
				// after the 409); the move itself is stale (thrown after the update).
				timedOut.set(true);
				// An end of turn without a computer turn (finishing, or PvP) keeps its fragment's base for the next
				// read instead.
				return timeOut(current, now, replay, replayBase, moveBase)
					.withPendingReplay(side, new PendingReplay(replay.get(), replayBase.get(), moveBase.get()));
			}
			Match match = current.match();
			if (!match.id().equals(matchId)) {
				throw new StaleMoveException("Ruch dotyczy innej partii niż bieżąca");
			}
			if (match.turnNumber() != turn) {
				throw new StaleMoveException("Ruch dotyczy innej tury niż bieżąca");
			}
			TutorialProgress progress = current.tutorial();
			if (progress != null && !tutorial.allows(match, progress, move)) {
				throw new IllegalMoveException("Ten ruch nie jest teraz dostępny w samouczku");
			}
			if (move instanceof Move.EndTurn) {
				// The side ended its turn itself: its run of turns ended by the deadline is over.
				return endTurn(current.withTimeouts(side, 0), side, now, replay, replayBase, moveBase);
			}
			moveBase.set(match.log().size());
			Match after = engine.apply(match, side, move);
			Entry moved = progress == null ? current : current.withTutorial(tutorial.afterMove(after, progress));
			if (!moved.isHumanTurn(after)) {
				return moved.nextTurn(after, null);
			}
			Entry next = moved.withMatch(after);
			return move instanceof Move.PlayCard ? next.withBonus(cardPlayBonus(next.bonusSeconds())) : next;
		});
		if (timedOut.get()) {
			// The caller resyncs after the stale answer (and reads the kept replay); everyone else is told now.
			updated.ifPresent(entry -> events.publishEvent(new TurnTimedOut(
					outcome(entry, viewer.get(), replay.get(), replayBase.get(), moveBase.get()), playerKey)));
			throw new StaleMoveException("Tura zakończyła się automatycznie po upływie limitu czasu");
		}
		return updated.map(entry -> outcome(entry, viewer.get(), replay.get(), replayBase.get(), moveBase.get()));
	}

	/**
	 * The player gives up their current match, on either side's turn and in both modes; the other side wins
	 * ({@link MatchResult.EndReason#RESIGNED}). The outcome's move fragment is the end of the match.
	 *
	 * @return the finished match, or {@link Optional#empty()} when the player has no current match
	 * @throws StaleMoveException when {@code matchId} is not the player's current match
	 * @throws IllegalMoveException when the match is already finished
	 */
	public Optional<MatchOutcome> resign(String playerKey, UUID matchId) {
		AtomicReference<Side> viewer = new AtomicReference<>();
		AtomicInteger moveBase = new AtomicInteger(NO_MOVE);
		return store.updateByPlayer(playerKey, current -> {
			Side side = member(current, playerKey);
			viewer.set(side);
			Match match = current.match();
			if (!match.id().equals(matchId)) {
				throw new StaleMoveException("Ruch dotyczy innej partii niż bieżąca");
			}
			moveBase.set(match.log().size());
			return current.nextTurn(engine.resign(match, side), null);
		}).map(entry -> outcome(entry, viewer.get(), List.of(), 0, moveBase.get()));
	}

	/**
	 * Ends the match's current turn when its player's deadline has passed (with the computer turn that follows, or
	 * the end of the match when the player abandons it), and publishes it as a {@link TurnTimedOut} for every player of
	 * the match. Called by the server-side sweep; requests check the deadline lazily as well.
	 *
	 * @return the new state seen by a player of the match, or {@link Optional#empty()} when nothing expired (or there is
	 * no such match)
	 */
	public Optional<MatchOutcome> expire(UUID matchId) {
		AtomicReference<List<Match>> replay = new AtomicReference<>(List.of());
		AtomicInteger replayBase = new AtomicInteger();
		AtomicInteger moveBase = new AtomicInteger(NO_MOVE);
		AtomicBoolean timedOut = new AtomicBoolean();
		Optional<Entry> updated = store.update(matchId, current -> {
			replay.set(List.of());
			replayBase.set(0);
			moveBase.set(NO_MOVE);
			Instant now = clock.instant();
			timedOut.set(expired(current, now));
			return timedOut.get() ? timeOut(current, now, replay, replayBase, moveBase) : current;
		});
		if (!timedOut.get() || updated.isEmpty()) {
			return Optional.empty();
		}
		Entry entry = updated.get();
		MatchOutcome outcome = outcome(entry, entry.humanSides().iterator().next(), replay.get(), replayBase.get(),
				moveBase.get());
		events.publishEvent(new TurnTimedOut(outcome, null));
		return Optional.of(outcome);
	}

	/**
	 * The player's current match, seen from their side. When the active player's turn deadline has passed, the turn is
	 * ended automatically first; {@code replay} is then the computer turn as after a manual end of turn. A turn kept
	 * for this player by their move rejected after the deadline is returned once and cleared; so is the end-of-turn
	 * fragment of such a move when that end of turn had no computer turn (as the outcome's move). Otherwise
	 * {@code replay} is empty.
	 */
	public Optional<MatchOutcome> current(String playerKey) {
		AtomicReference<Side> viewer = new AtomicReference<>();
		AtomicReference<List<Match>> replay = new AtomicReference<>(List.of());
		AtomicInteger replayBase = new AtomicInteger();
		AtomicInteger moveBase = new AtomicInteger(NO_MOVE);
		AtomicBoolean timedOut = new AtomicBoolean();
		Optional<MatchOutcome> result = store.updateByPlayer(playerKey, current -> {
			replay.set(List.of());
			replayBase.set(0);
			moveBase.set(NO_MOVE);
			timedOut.set(false);
			Side side = member(current, playerKey);
			viewer.set(side);
			Instant now = clock.instant();
			if (expired(current, now)) {
				timedOut.set(true);
				return timeOut(current, now, replay, replayBase, moveBase);
			}
			Optional<PendingReplay> pending = current.pendingReplay(side);
			if (pending.isPresent()) {
				replay.set(pending.get().replay());
				replayBase.set(pending.get().replayBaseLogSize());
				moveBase.set(pending.get().moveBaseLogSize());
				return current.withPendingReplay(side, new PendingReplay(List.of(), 0, NO_MOVE));
			}
			return current;
		}).map(entry -> outcome(entry, viewer.get(), replay.get(), replayBase.get(), moveBase.get()));
		if (timedOut.get()) {
			// The caller gets the new state as the answer; the other player of a PvP match is told now.
			result.ifPresent(outcome -> events.publishEvent(new TurnTimedOut(outcome, playerKey)));
		}
		return result;
	}

	/**
	 * The stored state of the match seen by {@code viewer}, as it is: no expired turn is ended and nothing pending is
	 * shown or cleared (unlike {@link #current}). {@code replay} is empty and the outcome carries no move fragment.
	 *
	 * @return the outcome, or {@link Optional#empty()} when there is no such match
	 */
	public Optional<MatchOutcome> stored(UUID matchId, Side viewer) {
		return store.find(matchId).map(entry -> outcome(entry, viewer, List.of(), 0, NO_MOVE));
	}

	// The player's index entry points at this match, so they are always a member.
	private static Side member(Entry entry, String playerKey) {
		return entry.sideOf(playerKey)
			.orElseThrow(() -> new IllegalStateException("Gracz nie należy do swojej bieżącej partii"));
	}

	// The active side's turn ended by the deadline: one more in its run of such turns. The run reaching
	// ABANDON_AFTER_TIMEOUTS finishes the match instead (the side abandoned it), with the end of the match as the
	// outcome's move fragment; otherwise the turn ends as if the side had ended it.
	private Entry timeOut(Entry entry, Instant now, AtomicReference<List<Match>> replay, AtomicInteger replayBase,
			AtomicInteger moveBase) {
		Side side = entry.match().activeSide();
		int timeouts = entry.timeouts(side) + 1;
		Entry counted = entry.withTimeouts(side, timeouts);
		if (timeouts >= MatchRules.ABANDON_AFTER_TIMEOUTS) {
			Match match = entry.match();
			moveBase.set(match.log().size());
			return counted.nextTurn(engine.abandon(match, side), null);
		}
		return endTurn(counted, side, now, replay, replayBase, moveBase);
	}

	// Ends side's turn and, when the computer is to move next, plays its turn; the steps go to replay, the log size
	// before the end of the turn to replayBase, the new deadline into the entry. Without a computer turn — the end of
	// the turn finishes the match (the OVERTIME of the side ending it), or the next side is a player (PvP) — the
	// end-of-turn fragment (OVERTIME, expiring events, the next turn's start) becomes the response's actions instead
	// (moveBase), so every player's SPA animates it; the next player's deadline allows for its playback.
	// In a tutorial the end of the turn also moves the script on (TutorialScript.endTurn): a completed round makes the
	// opponent play its scripted round, and the progress is settled for the player's next turn.
	private Entry endTurn(Entry entry, Side side, Instant now, AtomicReference<List<Match>> replay,
			AtomicInteger replayBase, AtomicInteger moveBase) {
		Match match = entry.match();
		replayBase.set(match.log().size());
		Match after = engine.apply(match, side, new Move.EndTurn());
		TutorialProgress progress = entry.tutorial();
		boolean roundComplete = false;
		if (progress != null) {
			TutorialScript.TurnEnd turnEnd = tutorial.endTurn(progress);
			progress = turnEnd.progress();
			roundComplete = turnEnd.roundComplete();
		}
		if (after.status() == Status.IN_PROGRESS && !entry.isHuman(after.activeSide())) {
			List<Match> steps = opponentTurn(progress, roundComplete, after);
			replay.set(withFirst(after, steps));
			after = steps.isEmpty() ? after : steps.getLast();
		}
		else {
			moveBase.set(match.log().size());
		}
		// The progress is settled first: whether the player's next turn is timed depends on its step.
		Entry settled = progress == null ? entry : entry.withTutorial(tutorial.settle(after, progress));
		return settled.nextTurn(after,
				deadline(settled, after, replay.get(), replayBase.get(), moveBase.get(), now));
	}

	// The computer's turn: the tutorial's scripted round while its script runs (a mere end of the turn when the
	// player's round is not complete), the normal computer otherwise.
	private List<Match> opponentTurn(TutorialProgress progress, boolean roundComplete, Match match) {
		if (tutorial.scriptsOpponent(progress)) {
			return tutorial.opponentRound(match, progress.completedRounds(), roundComplete);
		}
		return opponent.playTurnSteps(match);
	}

	private static boolean expired(Entry entry, Instant now) {
		return entry.isTimedTurn() && now.isAfter(entry.turnDeadline());
	}

	// The SPA starts counting the turn limit after the replay, or after the end-of-turn actions that start the turn
	// (moveBase, PvP), so the server allows for their playback on the active player's screen (the same FxTimings the
	// view reports) and for a grace period.
	// A tutorial's scripted turns have no deadline (TutorialScript.timed).
	private Instant deadline(Entry entry, Match match, List<Match> replay, int replayBase, int moveBase,
			Instant now) {
		if (!entry.isHumanTurn(match) || !tutorial.timed(entry.tutorial())) {
			return null;
		}
		Side active = match.activeSide();
		long playbackMs = FxTimings.replayMs(replay, replayBase, active)
				+ (moveBase == NO_MOVE ? 0 : FxTimings.fragmentMs(match.log(), moveBase, active));
		return now.plusMillis(playbackMs).plus(MatchRules.TURN_LIMIT).plus(MatchRules.TURN_GRACE);
	}

	// The bonus for one card play: CARD_PLAY_BONUS, but the playable turn never exceeds TURN_CAP.
	private static int cardPlayBonus(int bonusSeconds) {
		long room = MatchRules.TURN_CAP.minus(MatchRules.TURN_LIMIT).toSeconds() - bonusSeconds;
		return (int) Math.max(0, Math.min(MatchRules.CARD_PLAY_BONUS.toSeconds(), room));
	}

	// moveBase == NO_MOVE: the outcome carries no in-turn move (nor a finishing end of turn), so its action fragment is
	// empty.
	private static MatchOutcome outcome(Entry entry, Side viewer, List<Match> replay, int replayBase, int moveBase) {
		return new MatchOutcome(entry.match(), viewer, entry.mode(), entry.sides(), entry.humanSides(), replay,
				entry.turnDeadline(),
				replay.isEmpty() ? 0 : replayBase, moveBase == NO_MOVE ? entry.match().log().size() : moveBase,
				entry.isHumanTurn() ? entry.bonusSeconds() : 0, entry.version(), entry.tutorial());
	}

	private static List<Match> withFirst(Match first, List<Match> rest) {
		List<Match> all = new ArrayList<>(rest.size() + 1);
		all.add(first);
		all.addAll(rest);
		return all;
	}

}
