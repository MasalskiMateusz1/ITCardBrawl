package com.example.itcardbrawl.game;

import java.time.Instant;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The outcome of a start, a move or a read for one player: the final match state, the computer turn's steps to replay
 * in the SPA, the deadline of the current turn, the card-play bonus granted in it and where the log fragments of the
 * replay and of the move start. The steps live only in the response (except a turn kept for the next read after a
 * move rejected past the deadline, see {@link MatchStore.Entry#pendingReplays()}). An empty {@code replay} means there
 * is no computer turn to show.
 *
 * @param viewer the side the player controls; the view is rendered for it
 * @param mode whether the match is played against the computer, between two players or as the tutorial
 * @param participants who controls each side (for the other player's name and avatar)
 * @param humanSides the sides controlled by players (their turns have a time limit)
 * @param turnDeadline the moment after which the server ends the active side's turn; {@code null} when the active side
 * is not a player
 * @param replayBaseLogSize the log size before the first replay step (before the end of the player's turn; 0 when the
 * computer starts the match); 0 when there is no replay
 * @param moveBaseLogSize the log size before the player's in-turn move (play, attack, or an end of turn without a
 * computer turn: it finished the match, or the other player of a PvP match is to move); the final log size when the
 * outcome carries no such move
 * @param bonusSeconds the card-play bonus granted so far in the current turn (0 when the active side is not a player)
 * @param version the {@link MatchStore.Entry#version()} of the entry the outcome was built from, so publishers can
 * order outcomes by commit
 * @param tutorial where the tutorial script is ({@link MatchStore.Entry#tutorial()}); {@code null} outside a tutorial
 */
public record MatchOutcome(Match match, Match.Side viewer, MatchMode mode, Map<Match.Side, Participant> participants,
		Set<Match.Side> humanSides, List<Match> replay, Instant turnDeadline, int replayBaseLogSize,
		int moveBaseLogSize, int bonusSeconds, long version, TutorialProgress tutorial) {

	public MatchOutcome {
		participants = Map.copyOf(participants);
		humanSides = Set.copyOf(humanSides);
		replay = List.copyOf(replay);
	}

	/** The same state change seen by another member of the match: only the viewer differs. */
	public MatchOutcome seenBy(Match.Side other) {
		return new MatchOutcome(match, other, mode, participants, humanSides, replay, turnDeadline, replayBaseLogSize,
				moveBaseLogSize, bonusSeconds, version, tutorial);
	}

	/** The player keys of the match's players by the side they control. */
	public Map<Match.Side, String> playerKeys() {
		Map<Match.Side, String> keys = new EnumMap<>(Match.Side.class);
		participants.forEach((side, participant) -> {
			if (participant instanceof Participant.Human human) {
				keys.put(side, human.playerKey());
			}
		});
		return keys;
	}

}
