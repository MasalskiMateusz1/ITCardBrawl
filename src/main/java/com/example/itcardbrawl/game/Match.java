package com.example.itcardbrawl.game;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * State of a match. Sides are absolute: who controls each one (a player or the computer) is recorded in
 * {@link MatchStore.Entry#sides()}, and views translate them for each viewer. {@code result} is {@code null} while the
 * match is in progress; {@code log} holds the events of the whole match in chronological order.
 */
public record Match(UUID id, int turnNumber, Side activeSide, MatchSide player, MatchSide opponent, Status status,
		MatchResult result, List<MatchEvent> log) {

	public Match {
		log = List.copyOf(log);
	}

	public enum Side {
		PLAYER,
		OPPONENT;

		public Side opponent() {
			return this == PLAYER ? OPPONENT : PLAYER;
		}

		/**
		 * This absolute side as {@code viewer} sees it: {@code PLAYER} is the viewer's own side, {@code OPPONENT} the
		 * other one. Views sent to a player carry relative sides only.
		 */
		public Side relativeTo(Side viewer) {
			return viewer == PLAYER ? this : opponent();
		}

		/** The absolute side of this side given relative to {@code viewer} (the inverse of {@link #relativeTo}). */
		public Side absoluteFrom(Side viewer) {
			return relativeTo(viewer);
		}
	}

	public enum Status {
		IN_PROGRESS,
		FINISHED
	}

	public MatchSide side(Side side) {
		return side == Side.PLAYER ? player : opponent;
	}

	/**
	 * A copy of the match with a log entry inserted at position {@code index}. The log is not rule state, so adding
	 * an explanation outside {@link MatchEngine} does not change the course of the game.
	 */
	public Match withEventAt(int index, MatchEvent event) {
		List<MatchEvent> entries = new ArrayList<>(log);
		entries.add(index, event);
		return new Match(id, turnNumber, activeSide, player, opponent, status, result, entries);
	}

}
