package com.example.itcardbrawl.game;

import java.util.ArrayList;
import java.util.List;
import java.util.random.RandomGenerator;

import com.example.itcardbrawl.game.Match.Side;
import com.example.itcardbrawl.game.Match.Status;

/**
 * A baseline in tests: a player that plays randomly for one side ({@link Side#PLAYER} unless given). It uniformly
 * picks an action (a card from hand or an attacking character), then one of its variants (target), while there are
 * legal moves.
 */
final class RandomPlayer {

	private final MatchEngine engine;

	private final RandomGenerator random;

	private final Side side;

	RandomPlayer(MatchEngine engine, RandomGenerator random) {
		this(engine, random, Side.PLAYER);
	}

	RandomPlayer(MatchEngine engine, RandomGenerator random, Side side) {
		this.engine = engine;
		this.random = random;
		this.side = side;
	}

	/** Plays the side's turn; outside the side's turn it returns the match unchanged. */
	Match playTurn(Match match) {
		Match current = match;
		int moves = 0;
		while (current.status() == Status.IN_PROGRESS && current.activeSide() == side) {
			current = engine.apply(current, side, nextMove(current, moves));
			moves++;
		}
		return current;
	}

	/**
	 * The next move of the side's turn, after {@code movesThisTurn} moves of that turn: a random legal move, or
	 * {@link Move.EndTurn} when there is none or the turn reached {@link ComputerOpponent#MAX_MOVES_PER_TURN}. Lets a
	 * test apply one move at a time and check the state after each.
	 */
	Move nextMove(Match match, int movesThisTurn) {
		List<Move> legal = engine.legalMoves(match, side);
		return legal.isEmpty() || movesThisTurn >= ComputerOpponent.MAX_MOVES_PER_TURN ? new Move.EndTurn()
				: chooseMove(legal);
	}

	private Move chooseMove(List<Move> legal) {
		List<List<Move>> actions = new ArrayList<>();
		for (Move move : legal) {
			List<Move> action = actions.stream().filter(group -> sameAction(group.getFirst(), move))
				.findFirst().orElse(null);
			if (action == null) {
				action = new ArrayList<>();
				actions.add(action);
			}
			action.add(move);
		}
		List<Move> selected = actions.get(random.nextInt(actions.size()));
		return selected.get(random.nextInt(selected.size()));
	}

	private static boolean sameAction(Move existing, Move candidate) {
		return switch (candidate) {
			case Move.PlayCard play -> existing instanceof Move.PlayCard other && other.instanceId() == play.instanceId();
			case Move.Attack attack -> existing instanceof Move.Attack other && other.attackerId() == attack.attackerId();
			case Move.EndTurn ignored -> existing instanceof Move.EndTurn;
		};
	}

}
