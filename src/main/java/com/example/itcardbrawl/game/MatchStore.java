package com.example.itcardbrawl.game;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.UnaryOperator;

import org.springframework.stereotype.Component;

/**
 * Each player's current match in process memory (one per player, until the server restarts), together with the
 * deadline of the player's current turn. Player key: {@code "<registrationId>:<principalName>"}.
 */
@Component
public class MatchStore {

	/**
	 * A stored match and the deadline of the player's current turn. The deadline lives here, not in {@link Match}, so
	 * the engine and the simulation stay free of time.
	 *
	 * @param playerTurnDeadline the moment after which the player's turn ends automatically; {@code null} when it is
	 * not the player's turn (or the match is finished)
	 * @param pendingReplay the computer turn of a turn ended automatically by a rejected (stale) move, kept until the
	 * next read shows it once; empty when there is nothing to show
	 * @param pendingReplayBaseLogSize the log size before the first step of {@code pendingReplay} (0 when nothing is
	 * pending)
	 * @param pendingMoveBaseLogSize the log size before the end of turn that a rejected (stale) move ended
	 * automatically and that finished the match (the player's OVERTIME), kept until the next read shows its fragment
	 * once; {@link #NO_PENDING_MOVE} when there is nothing to show
	 * @param bonusSeconds the card-play bonus ({@link MatchRules#CARD_PLAY_BONUS}) already added to the deadline of
	 * the player's current turn; 0 at the start of a turn
	 */
	public record Entry(Match match, Instant playerTurnDeadline, List<Match> pendingReplay,
			int pendingReplayBaseLogSize, int pendingMoveBaseLogSize, int bonusSeconds) {

		/** {@link #pendingMoveBaseLogSize()} when no finishing fragment is pending. */
		public static final int NO_PENDING_MOVE = -1;

		public Entry {
			Objects.requireNonNull(match, "match");
			pendingReplay = List.copyOf(Objects.requireNonNull(pendingReplay, "pendingReplay"));
		}

		/** An entry at the start of a turn: nothing pending to replay, no bonus yet. */
		public Entry(Match match, Instant playerTurnDeadline) {
			this(match, playerTurnDeadline, List.of(), 0, NO_PENDING_MOVE, 0);
		}

		/**
		 * The same deadline and bonus with a different match state (e.g. a move within the same turn); nothing
		 * pending.
		 */
		public Entry withMatch(Match next) {
			return new Entry(next, playerTurnDeadline, List.of(), 0, NO_PENDING_MOVE, bonusSeconds);
		}

		/** The same state with the given computer turn (and the log size before it) kept for the next read. */
		public Entry withPendingReplay(List<Match> replay, int replayBaseLogSize) {
			return new Entry(match, playerTurnDeadline, replay, replayBaseLogSize, pendingMoveBaseLogSize,
					bonusSeconds);
		}

		/** The same state with the given finishing end-of-turn fragment's base kept for the next read. */
		public Entry withPendingMove(int moveBaseLogSize) {
			return new Entry(match, playerTurnDeadline, pendingReplay, pendingReplayBaseLogSize, moveBaseLogSize,
					bonusSeconds);
		}

		/** The deadline extended by {@code seconds}, which are added to the bonus as well. */
		public Entry withBonus(int seconds) {
			return new Entry(match, playerTurnDeadline == null ? null : playerTurnDeadline.plusSeconds(seconds),
					pendingReplay, pendingReplayBaseLogSize, pendingMoveBaseLogSize, bonusSeconds + seconds);
		}

	}

	private final Map<String, Entry> matches = new ConcurrentHashMap<>();

	/** Saves the player's match, replacing the previous one. */
	public void save(String playerKey, Entry entry) {
		matches.put(playerKey, Objects.requireNonNull(entry, "entry"));
	}

	public Optional<Entry> find(String playerKey) {
		return Optional.ofNullable(matches.get(playerKey));
	}

	public Optional<Match> findCurrent(String playerKey) {
		return find(playerKey).map(Entry::match);
	}

	/**
	 * Atomically replaces the player's current entry with the result of {@code change}. {@code change} is computed
	 * outside the map lock (a computer turn does not block other players); the write succeeds only if the entry has
	 * not changed in the meantime — otherwise {@code change} is invoked again on the new state. {@code change} must
	 * therefore have no lasting side effects beyond its result. An exception from {@code change} leaves the previous
	 * entry unchanged and propagates to the caller.
	 *
	 * @return the new entry, or {@link Optional#empty()} when the player has no current match
	 */
	public Optional<Entry> update(String playerKey, UnaryOperator<Entry> change) {
		while (true) {
			Entry current = matches.get(playerKey);
			if (current == null) {
				return Optional.empty();
			}
			Entry next = Objects.requireNonNull(change.apply(current), "Zmiana partii zwróciła null");
			if (matches.replace(playerKey, current, next)) {
				return Optional.of(next);
			}
		}
	}

}
