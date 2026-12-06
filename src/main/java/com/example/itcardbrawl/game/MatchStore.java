package com.example.itcardbrawl.game;

import java.time.Instant;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.UnaryOperator;
import java.util.stream.Collectors;

import com.example.itcardbrawl.game.Match.Side;
import com.example.itcardbrawl.game.Match.Status;

import org.springframework.stereotype.Component;

/**
 * Matches in process memory (until the server restarts), keyed by match id, with an index from each player to their
 * current match (one per player). Player key: {@code "<registrationId>:<principalName>"}. A match belongs to one or two
 * players: {@link Entry#sides()} records who controls each side.
 */
@Component
public class MatchStore {

	/**
	 * A stored match, who controls its sides and the deadline of the current turn. The deadline lives here, not in
	 * {@link Match}, so the engine and the simulation stay free of time.
	 *
	 * @param mode whether the match is played against the computer, between two players or as the tutorial
	 * @param sides who controls each side; both sides are always present
	 * @param turnDeadline the moment after which the active side's turn ends automatically; {@code null} when the
	 * active side is not a player (or the match is finished)
	 * @param pendingReplays per viewer side: what a turn ended automatically by that viewer's rejected (stale) move did,
	 * kept until that viewer's next read shows it once; a side without an entry has nothing to show
	 * @param bonusSeconds the card-play bonus ({@link MatchRules#CARD_PLAY_BONUS}) already added to the deadline of the
	 * current turn; 0 at the start of a turn
	 * @param consecutiveTimeouts per side: how many of that side's turns in a row ended by the deadline
	 * @param version how many changes {@link MatchStore#update} has stored for this match (0 when saved); publishers
	 * order outcomes by it, since it follows the commit order
	 * @param tutorial where the tutorial script is; present exactly when {@code mode} is {@link MatchMode#TUTORIAL}
	 */
	public record Entry(Match match, MatchMode mode, Map<Side, Participant> sides, Instant turnDeadline,
			Map<Side, PendingReplay> pendingReplays, int bonusSeconds, Map<Side, Integer> consecutiveTimeouts,
			long version, TutorialProgress tutorial) {

		public Entry {
			Objects.requireNonNull(match, "match");
			Objects.requireNonNull(mode, "mode");
			sides = Map.copyOf(sides);
			if (!sides.keySet().equals(EnumSet.allOf(Side.class))) {
				throw new IllegalArgumentException("Partia musi mieć uczestnika po obu stronach: " + sides.keySet());
			}
			pendingReplays = Map.copyOf(pendingReplays);
			consecutiveTimeouts = Map.copyOf(consecutiveTimeouts);
			if ((mode == MatchMode.TUTORIAL) != (tutorial != null)) {
				throw new IllegalArgumentException(
						"Postęp samouczka musi być podany dokładnie w partii samouczka, tryb: " + mode);
			}
		}

		/**
		 * An entry at the start of a turn: nothing pending to replay, no bonus, no timeouts yet. Not for a tutorial
		 * (see {@link #tutorial}).
		 */
		public static Entry of(Match match, MatchMode mode, Map<Side, Participant> sides, Instant turnDeadline) {
			return of(match, mode, sides, turnDeadline, null);
		}

		private static Entry of(Match match, MatchMode mode, Map<Side, Participant> sides, Instant turnDeadline,
				TutorialProgress tutorial) {
			Map<Side, Integer> timeouts = new EnumMap<>(Side.class);
			for (Side side : Side.values()) {
				timeouts.put(side, 0);
			}
			return new Entry(match, mode, sides, turnDeadline, Map.of(), 0, timeouts, 0, tutorial);
		}

		/** A computer match: the player controls {@link Side#PLAYER}, the computer {@link Side#OPPONENT}. */
		public static Entry computer(Match match, Participant.Human player, Instant turnDeadline) {
			return of(match, MatchMode.COMPUTER, Map.of(Side.PLAYER, player, Side.OPPONENT, new Participant.Computer()),
					turnDeadline);
		}

		/**
		 * A tutorial: sides as in {@link #computer}, the script at its start ({@link TutorialProgress#start()}).
		 */
		public static Entry tutorial(Match match, Participant.Human player, Instant turnDeadline) {
			return of(match, MatchMode.TUTORIAL, Map.of(Side.PLAYER, player, Side.OPPONENT, new Participant.Computer()),
					turnDeadline, TutorialProgress.start());
		}

		/**
		 * A match between two players: {@code host} controls {@link Side#PLAYER}, {@code guest} {@link Side#OPPONENT}.
		 */
		public static Entry pvp(Match match, Participant.Human host, Participant.Human guest, Instant turnDeadline) {
			return of(match, MatchMode.PVP, Map.of(Side.PLAYER, host, Side.OPPONENT, guest), turnDeadline);
		}

		/** The side the player controls in this match, or empty when they are not a member. */
		public Optional<Side> sideOf(String playerKey) {
			for (Side side : Side.values()) {
				if (sides.get(side) instanceof Participant.Human human && human.playerKey().equals(playerKey)) {
					return Optional.of(side);
				}
			}
			return Optional.empty();
		}

		public boolean isHuman(Side side) {
			return sides.get(side) instanceof Participant.Human;
		}

		/** The sides controlled by players (one in a computer match, both in PvP). */
		public Set<Side> humanSides() {
			Set<Side> humans = EnumSet.noneOf(Side.class);
			for (Side side : Side.values()) {
				if (isHuman(side)) {
					humans.add(side);
				}
			}
			return humans;
		}

		/** The match is in progress and a player is to move (the only time a turn limit runs). */
		public boolean isHumanTurn() {
			return isHumanTurn(match);
		}

		/** A player is to move and the turn has a deadline: the turns the deadline sweep looks at. */
		public boolean isTimedTurn() {
			return isHumanTurn() && turnDeadline != null;
		}

		/** {@code state} (a state of this match) is in progress and a player of this match is to move. */
		public boolean isHumanTurn(Match state) {
			return state.status() == Status.IN_PROGRESS && isHuman(state.activeSide());
		}

		/** The keys of the players of this match. */
		public List<String> playerKeys() {
			return sides.values().stream().filter(Participant.Human.class::isInstance)
				.map(participant -> ((Participant.Human) participant).playerKey()).toList();
		}

		/** What {@code viewer}'s next read should show once, or empty. */
		public Optional<PendingReplay> pendingReplay(Side viewer) {
			return Optional.ofNullable(pendingReplays.get(viewer));
		}

		/**
		 * The same deadline and bonus with a different match state (e.g. a move within the same turn); nothing
		 * pending.
		 */
		public Entry withMatch(Match next) {
			return new Entry(next, mode, sides, turnDeadline, Map.of(), bonusSeconds, consecutiveTimeouts, version,
					tutorial);
		}

		/** A new turn (or the end of the match): the given state and deadline, nothing pending, no bonus yet. */
		public Entry nextTurn(Match next, Instant deadline) {
			return new Entry(next, mode, sides, deadline, Map.of(), 0, consecutiveTimeouts, version, tutorial);
		}

		/** The same state with {@code pending} kept for {@code viewer}'s next read (cleared when it is empty). */
		public Entry withPendingReplay(Side viewer, PendingReplay pending) {
			Map<Side, PendingReplay> next = new EnumMap<>(Side.class);
			next.putAll(pendingReplays);
			if (pending.isEmpty()) {
				next.remove(viewer);
			}
			else {
				next.put(viewer, pending);
			}
			return new Entry(match, mode, sides, turnDeadline, next, bonusSeconds, consecutiveTimeouts, version,
					tutorial);
		}

		/** The same state with {@code side}'s count of turns in a row ended by the deadline set to {@code count}. */
		public Entry withTimeouts(Side side, int count) {
			Map<Side, Integer> next = new EnumMap<>(Side.class);
			next.putAll(consecutiveTimeouts);
			next.put(side, count);
			return new Entry(match, mode, sides, turnDeadline, pendingReplays, bonusSeconds, next, version, tutorial);
		}

		// The same entry as the next stored version.
		private Entry withVersion(long next) {
			return new Entry(match, mode, sides, turnDeadline, pendingReplays, bonusSeconds, consecutiveTimeouts, next,
					tutorial);
		}

		/** The same state with the tutorial script at {@code next} (only in a tutorial). */
		public Entry withTutorial(TutorialProgress next) {
			return new Entry(match, mode, sides, turnDeadline, pendingReplays, bonusSeconds, consecutiveTimeouts,
					version, next);
		}

		/** How many of {@code side}'s turns in a row ended by the deadline. */
		public int timeouts(Side side) {
			return consecutiveTimeouts.getOrDefault(side, 0);
		}

		/** The deadline extended by {@code seconds}, which are added to the bonus as well. */
		public Entry withBonus(int seconds) {
			return new Entry(match, mode, sides, turnDeadline == null ? null : turnDeadline.plusSeconds(seconds),
					pendingReplays, bonusSeconds + seconds, consecutiveTimeouts, version, tutorial);
		}

	}

	/**
	 * What a turn ended automatically by a viewer's rejected (stale) move did, for that viewer's next read.
	 *
	 * @param replay the following turn's steps (the state after the end of the turn and after each computer move);
	 * empty when there are none
	 * @param replayBaseLogSize the log size before the first step of {@code replay} (0 when it is empty)
	 * @param moveBaseLogSize the log size before an end of turn without a computer turn (it finished the match, or the
	 * other player of a PvP match is to move), so the read shows its fragment; {@link #NO_PENDING_MOVE} when there is
	 * none
	 */
	public record PendingReplay(List<Match> replay, int replayBaseLogSize, int moveBaseLogSize) {

		/** {@link #moveBaseLogSize()} when no end-of-turn fragment is pending. */
		public static final int NO_PENDING_MOVE = -1;

		public PendingReplay {
			replay = List.copyOf(Objects.requireNonNull(replay, "replay"));
		}

		/** Nothing to show. */
		public boolean isEmpty() {
			return replay.isEmpty() && moveBaseLogSize == NO_PENDING_MOVE;
		}

	}

	private final Map<UUID, Entry> matches = new ConcurrentHashMap<>();

	private final Map<String, UUID> currentMatchByPlayer = new ConcurrentHashMap<>();

	/**
	 * Saves a new match and makes it the current match of each of its players. A previous match that no player has as
	 * current any more is dropped.
	 */
	public void save(Entry entry) {
		Objects.requireNonNull(entry, "entry");
		UUID matchId = entry.match().id();
		matches.put(matchId, entry);
		for (String playerKey : entry.playerKeys()) {
			UUID previous = currentMatchByPlayer.put(playerKey, matchId);
			if (previous != null && !previous.equals(matchId) && !currentMatchByPlayer.containsValue(previous)) {
				matches.remove(previous);
			}
		}
	}

	public Optional<Entry> find(UUID matchId) {
		return Optional.ofNullable(matches.get(matchId));
	}

	/** The player's current match entry. */
	public Optional<Entry> findByPlayer(String playerKey) {
		UUID matchId = currentMatchByPlayer.get(playerKey);
		return matchId == null ? Optional.empty() : find(matchId);
	}

	/**
	 * The ids of the matches where a player is to move with a deadline (a snapshot), for the turn deadline sweep.
	 * Finished matches and computer turns are left out; an entry may change after the snapshot, so a caller still checks
	 * the deadline atomically.
	 */
	public Set<UUID> timedMatchIds() {
		return matches.entrySet().stream()
			.filter(stored -> stored.getValue().isTimedTurn())
			.map(Map.Entry::getKey)
			.collect(Collectors.toUnmodifiableSet());
	}

	public Optional<Match> findCurrent(String playerKey) {
		return findByPlayer(playerKey).map(Entry::match);
	}

	/**
	 * Atomically replaces the match's entry with the result of {@code change}. {@code change} is computed outside the
	 * map lock (a computer turn does not block other players); the write succeeds only if the entry has not changed in
	 * the meantime — otherwise {@code change} is invoked again on the new state. {@code change} must therefore have no
	 * lasting side effects beyond its result, and must keep the match id. An exception from {@code change} leaves the
	 * previous entry unchanged and propagates to the caller. A changed entry is stored with the next
	 * {@link Entry#version()}; when {@code change} returns {@code current} itself, the version stays the same.
	 *
	 * @return the new entry, or {@link Optional#empty()} when there is no such match
	 */
	public Optional<Entry> update(UUID matchId, UnaryOperator<Entry> change) {
		while (true) {
			Entry current = matches.get(matchId);
			if (current == null) {
				return Optional.empty();
			}
			Entry changed = Objects.requireNonNull(change.apply(current), "Zmiana partii zwróciła null");
			if (!changed.match().id().equals(matchId)) {
				throw new IllegalStateException("Zmiana partii zmieniła jej identyfikator");
			}
			// An unchanged entry keeps its version: nothing new is committed.
			Entry next = changed == current ? current : changed.withVersion(current.version() + 1);
			if (matches.replace(matchId, current, next)) {
				return Optional.of(next);
			}
		}
	}

	/**
	 * {@link #update} on the player's current match. When the player starts another match in the meantime,
	 * {@code change} runs again on the new one.
	 *
	 * @return the new entry, or {@link Optional#empty()} when the player has no current match
	 */
	public Optional<Entry> updateByPlayer(String playerKey, UnaryOperator<Entry> change) {
		while (true) {
			UUID matchId = currentMatchByPlayer.get(playerKey);
			if (matchId == null) {
				return Optional.empty();
			}
			Optional<Entry> updated = update(matchId, change);
			if (updated.isPresent() || matchId.equals(currentMatchByPlayer.get(playerKey))) {
				return updated;
			}
		}
	}

}
