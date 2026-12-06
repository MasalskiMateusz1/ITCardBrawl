package com.example.itcardbrawl.game;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.random.RandomGenerator;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * The guided tutorial: the staged starting position and the script the player follows in it. The player has
 * Developers, the computer Testers; the match starts mid-game on the player's turn, with a board that shows every
 * keyword the lesson needs.
 *
 * <p>The staged cards are resolved and checked at construction: every card must exist in the {@link CardCatalog} and be
 * in that faction's deck list (with enough copies), otherwise an {@link IllegalStateException} stops the application,
 * as an invalid catalog does. The rest of each faction's deck (minus the cards already placed) is shuffled with the
 * injected {@link RandomGenerator} below the fixed top cards.
 *
 * <p>The lesson is a list of {@link Round}s. In each round the player completes {@link TutorialStep}s in order (the
 * last one ends the turn), and then the opponent plays the round's scripted moves. {@link TutorialProgress#step()} is
 * the index into all the rounds' steps in order, followed by {@link TutorialStep#FAREWELL}. The progress is kept by
 * {@link MatchService}; this class only computes it:
 * <ul>
 * <li>a move the step allows advances to the next step ({@link #afterMove}), a {@link TutorialStep#repeats() repeating}
 * step stays;</li>
 * <li>a step with no allowed move is skipped ({@link #settle}), so the player never faces a dead end; an end-turn step
 * is never skipped, so End turn is always reachable;</li>
 * <li>the end of the turn on an end-turn step completes the round ({@link #endTurn}); the scripted turns have no
 * turn limit ({@link #timed}), so no other end of the turn happens while the script runs. As a safety net, should
 * one happen, the step stays as it is and the opponent only passes ({@link #opponentRound});</li>
 * <li>after the last round the normal computer plays and the farewell step lifts every restriction; the end of the
 * turn after it finishes the script.</li>
 * </ul>
 */
@Component
public class TutorialScript {

	/** The turn the staged position starts in: mid-game, on the player's turn (odd: the player started). */
	static final int START_TURN = 7;

	/**
	 * One side of the staged position, by card ids.
	 *
	 * @param board the characters on the board, all ready to attack
	 * @param deckTop the top of the deck, in drawing order (the scripted draws); the rest of the deck is shuffled
	 */
	record Stage(String factionId, int hp, int budget, List<String> board, List<String> hand, List<String> deckTop) {

		Stage {
			board = List.copyOf(board);
			hand = List.copyOf(hand);
			deckTop = List.copyOf(deckTop);
		}

	}

	static final Stage PLAYER_STAGE = new Stage("developers", 26, 4, List.of("dev-fullstack"),
			List.of("dev-junior", "dev-force-push", "neu-coffee", "neu-rubber-duck", "dev-friday-hotfix"),
			List.of("dev-stackoverflow", "dev-backend"));

	static final Stage OPPONENT_STAGE = new Stage("testers", 24, 4, List.of("tst-manual", "tst-automation"),
			List.of("tst-intern", "tst-flaky-test", "tst-vague-bug-report", "tst-regression"),
			List.of("tst-edge-case", "tst-performance"));

	/**
	 * One opponent move of a scripted round, by card ids: {@code cardId} is the card played from the hand or the
	 * attacking character; {@code targetCardId} is a character on the player's board (the target of the event or the
	 * attack), or {@code null}: no target for a play, the player's hero for an attack. {@code reason} captions the
	 * move in the replay ({@link MatchEvent.MoveExplained}). Card ids are resolved to instances when the move is made.
	 */
	record ScriptedMove(Kind kind, String cardId, String targetCardId, MoveReason reason) {

		enum Kind {
			PLAY, ATTACK
		}

		static ScriptedMove play(String cardId, MoveReason reason) {
			return new ScriptedMove(Kind.PLAY, cardId, null, reason);
		}

		static ScriptedMove playOn(String cardId, String targetCardId, MoveReason reason) {
			return new ScriptedMove(Kind.PLAY, cardId, targetCardId, reason);
		}

		static ScriptedMove attack(String attackerCardId, String targetCardId, MoveReason reason) {
			return new ScriptedMove(Kind.ATTACK, attackerCardId, targetCardId, reason);
		}

		static ScriptedMove attackHero(String attackerCardId, MoveReason reason) {
			return new ScriptedMove(Kind.ATTACK, attackerCardId, null, reason);
		}

	}

	/**
	 * One round of the lesson: the player's steps, the last of which ends the turn, and the opponent's scripted moves
	 * after it (always followed by an end of turn). A round without opponent moves is the last one: the normal
	 * computer plays after it.
	 */
	record Round(List<TutorialStep> steps, List<ScriptedMove> opponent) {

		Round {
			steps = List.copyOf(steps);
			opponent = List.copyOf(opponent);
		}

	}

	/** The lesson. */
	static final List<Round> ROUNDS = List.of(
			new Round(List.of(TutorialStep.BUDGET_AND_RUSH, TutorialStep.ATTACK_GUARD, TutorialStep.TARGETED_EVENT,
					TutorialStep.ATTACK_HERO, TutorialStep.END_TURN),
					List.of(ScriptedMove.play("tst-intern", MoveReason.PRESSURE),
							ScriptedMove.attackHero("tst-automation", MoveReason.PRESSURE))),
			new Round(List.of(TutorialStep.OPPONENT_KEYWORDS, TutorialStep.HEAL, TutorialStep.LASTING_EVENT,
					TutorialStep.ATTACK_BOOSTED, TutorialStep.END_TURN),
					List.of(ScriptedMove.playOn("tst-flaky-test", "dev-fullstack", MoveReason.WEAKEN),
							ScriptedMove.attack("tst-automation", "dev-junior", MoveReason.REMOVE_THREAT),
							ScriptedMove.attackHero("tst-intern", MoveReason.PRESSURE))),
			new Round(List.of(TutorialStep.TRAP, TutorialStep.OWN_GUARD, TutorialStep.END_TURN), List.of()));

	/** What the end of the player's turn did to the script: the new progress and whether it completed the round. */
	public record TurnEnd(TutorialProgress progress, boolean roundComplete) {
	}

	// One side resolved against the catalog: the placed cards and the rest of the deck (still to be shuffled).
	private record ResolvedStage(Faction faction, Stage stage, List<Card> board, List<Card> hand, List<Card> deckTop,
			List<Card> rest) {
	}

	private final MatchEngine engine;

	private final RandomGenerator random;

	private final ResolvedStage player;

	private final ResolvedStage opponent;

	private final List<Round> rounds;

	// Every round's steps in order, then FAREWELL; TutorialProgress.step() indexes it.
	private final List<TutorialStep> steps;

	@Autowired
	public TutorialScript(CardCatalog catalog, MatchEngine engine, RandomGenerator random) {
		this(catalog, engine, random, PLAYER_STAGE, OPPONENT_STAGE, ROUNDS);
	}

	TutorialScript(CardCatalog catalog, MatchEngine engine, RandomGenerator random, Stage playerStage,
			Stage opponentStage, List<Round> rounds) {
		this.engine = engine;
		this.random = random;
		List<String> errors = new ArrayList<>();
		ResolvedStage resolvedPlayer = resolve(catalog, playerStage, errors);
		ResolvedStage resolvedOpponent = resolve(catalog, opponentStage, errors);
		checkRounds(catalog, rounds, errors);
		if (!errors.isEmpty()) {
			throw new IllegalStateException("Niepoprawny samouczek:\n- " + String.join("\n- ", errors));
		}
		this.player = resolvedPlayer;
		this.opponent = resolvedOpponent;
		this.rounds = List.copyOf(rounds);
		List<TutorialStep> all = new ArrayList<>();
		rounds.forEach(round -> all.addAll(round.steps()));
		all.add(TutorialStep.FAREWELL);
		this.steps = List.copyOf(all);
	}

	/**
	 * A fresh staged match with a new id: the player ({@link Match.Side#PLAYER}) is to move in turn
	 * {@link #START_TURN}, and the log holds only the start of that turn. Instance ids are unique across both sides.
	 */
	public Match start() {
		int[] nextInstanceId = { 1 };
		MatchSide playerSide = deal(player, nextInstanceId);
		MatchSide opponentSide = deal(opponent, nextInstanceId);
		return new Match(UUID.randomUUID(), START_TURN, Match.Side.PLAYER, playerSide, opponentSide,
				Match.Status.IN_PROGRESS, null, List.of(new MatchEvent.TurnStarted(Match.Side.PLAYER, START_TURN)));
	}

	/** The current step; {@link TutorialStep#FAREWELL} once the script is past its rounds. */
	public TutorialStep step(TutorialProgress progress) {
		return steps.get(Math.min(progress.step(), steps.size() - 1));
	}

	/**
	 * Whether the player's turns have the turn limit: not while the script's lesson runs, so a tutorial cannot be lost
	 * by letting turns run out (the opponent's OVERTIME on every passed turn, abandonment after the timeouts); again
	 * from {@link TutorialStep#FAREWELL} on, when the match becomes a real one. Always outside a tutorial.
	 */
	public boolean timed(TutorialProgress progress) {
		return progress == null || !progress.running() || step(progress) == TutorialStep.FAREWELL;
	}

	/** The number of scripted rounds. */
	public int rounds() {
		return rounds.size();
	}

	/**
	 * The moves the current step allows in {@code match}: the subset of {@code legalMoves} (the active side's legal
	 * moves, without the end of the turn, see {@link #endTurnAllowed}) that meets the step's goal. Without a running
	 * script, and in the farewell step, every legal move.
	 */
	public List<Move> allowedMoves(Match match, TutorialProgress progress, List<Move> legalMoves) {
		if (!progress.running() || legalMoves.isEmpty()) {
			return legalMoves;
		}
		TutorialStep step = step(progress);
		return legalMoves.stream().filter(move -> step.allows(match, move)).toList();
	}

	/** Whether the current step allows ending the turn (always, once the script is done). */
	public boolean endTurnAllowed(TutorialProgress progress) {
		return !progress.running() || step(progress).endTurnAllowed();
	}

	/**
	 * Whether the active side may make {@code move} now: the end of the turn when the step allows it, any other move
	 * when it is one of the step's allowed moves. Without a running script, and in the farewell step, the rules alone
	 * decide (always {@code true} here).
	 */
	public boolean allows(Match match, TutorialProgress progress, Move move) {
		if (!progress.running() || step(progress).unrestricted()) {
			return true;
		}
		if (move instanceof Move.EndTurn) {
			return endTurnAllowed(progress);
		}
		return allowedMoves(match, progress, engine.legalMoves(match, match.activeSide())).contains(move);
	}

	/** What the current step highlights in {@code match}, given its allowed moves ({@link #allowedMoves}). */
	public List<TutorialStep.Highlight> highlights(Match match, TutorialProgress progress, List<Move> allowed) {
		return step(progress).highlights(match, allowed);
	}

	/**
	 * The numbers and card names the current step's text needs, in {@code language}, given its allowed moves; also
	 * {@code round}, the 1-based round number (not in the farewell step).
	 */
	public Map<String, Object> params(Match match, TutorialProgress progress, List<Move> allowed, Language language) {
		Map<String, Object> params = new LinkedHashMap<>(step(progress).params(match, allowed, language));
		if (progress.completedRounds() < rounds.size()) {
			params.put("round", progress.completedRounds() + 1);
		}
		return params;
	}

	/**
	 * The progress after the player's {@code move} (play or attack) allowed by the current step, with {@code after}
	 * the state it led to: the next step, unless the step repeats; then {@link #settle}d.
	 */
	public TutorialProgress afterMove(Match after, TutorialProgress progress) {
		if (!progress.running() || step(progress).unrestricted()) {
			return progress;
		}
		TutorialProgress next = step(progress).repeats() ? progress : progress.withStep(progress.step() + 1);
		return settle(after, next);
	}

	/**
	 * The progress after the player's turn ended: on an end-turn step the round is complete and the next round's first
	 * step is current; on the farewell step the script is done. On any other step nothing changes (the step continues
	 * next turn): a safety net only, since the move gate and the untimed scripted turns ({@link #timed}) leave no
	 * other way to end the turn.
	 */
	public TurnEnd endTurn(TutorialProgress progress) {
		if (!progress.running()) {
			return new TurnEnd(progress, false);
		}
		TutorialStep step = step(progress);
		if (step == TutorialStep.FAREWELL) {
			return new TurnEnd(progress.finished(), false);
		}
		if (step.endTurnAllowed()) {
			return new TurnEnd(progress.withStep(progress.step() + 1)
				.withCompletedRounds(progress.completedRounds() + 1), true);
		}
		return new TurnEnd(progress, false);
	}

	/**
	 * Whether the opponent's next turn is scripted ({@link #opponentRound}) rather than played by the normal computer:
	 * the script runs and not every round is complete.
	 */
	public boolean scriptsOpponent(TutorialProgress progress) {
		return progress != null && progress.running() && progress.completedRounds() < rounds.size();
	}

	/**
	 * Skips the steps that have no allowed move in {@code match} (the board drifted: a goal-based step allows several
	 * moves, and the one picked may spoil a later step), so the current step always has a move to make. An end-turn
	 * step is never skipped. Only on the player's turn of a match in progress; otherwise the progress is returned as it
	 * is.
	 */
	public TutorialProgress settle(Match match, TutorialProgress progress) {
		// The tutorial's player always controls Side.PLAYER (MatchStore.Entry.tutorial).
		if (!progress.running() || match.status() != Match.Status.IN_PROGRESS
				|| match.activeSide() != Match.Side.PLAYER) {
			return progress;
		}
		TutorialProgress current = progress;
		while (!step(current).endTurnAllowed()
				&& allowedMoves(match, current, engine.legalMoves(match, match.activeSide())).isEmpty()) {
			current = current.withStep(current.step() + 1);
		}
		return current;
	}

	/**
	 * The opponent's turn in a running script, as the state after each of its moves (the last one ends the turn), like
	 * {@link ComputerOpponent#playTurnSteps}: each move's reason ({@link MatchEvent.MoveExplained}) is logged before
	 * its events. When the player has just completed round {@code completedRounds} ({@code roundComplete}), the
	 * opponent plays that round's scripted moves, skipping any that is no longer legal; otherwise (a safety net: the
	 * untimed scripted turns, see {@link #timed}, leave no way to end an incomplete round) it only ends its turn ({@link MoveReason#END_NO_GAIN}). When it is not the opponent's turn, the
	 * list is empty.
	 */
	public List<Match> opponentRound(Match match, int completedRounds, boolean roundComplete) {
		List<Match> result = new ArrayList<>();
		if (match.status() != Match.Status.IN_PROGRESS) {
			return result;
		}
		Match.Side side = match.activeSide();
		Match current = match;
		List<ScriptedMove> moves = roundComplete && completedRounds >= 1 && completedRounds <= rounds.size()
				? rounds.get(completedRounds - 1).opponent() : List.of();
		for (ScriptedMove scripted : moves) {
			Move move = resolve(current, scripted);
			if (move == null) {
				continue;
			}
			CardInstance card = actingCard(current, move);
			CardInstance target = scripted.targetCardId() == null ? null
					: characterOf(current, side.opponent(), scripted.targetCardId());
			Match after = engine.apply(current, side, move);
			MatchEvent.MoveExplained reason = new MatchEvent.MoveExplained(side, scripted.reason(), card, target,
					amount(scripted.reason(), current, after, side));
			current = after.withEventAt(current.log().size(), reason);
			result.add(current);
			if (current.status() != Match.Status.IN_PROGRESS) {
				return List.copyOf(result);
			}
		}
		Match ended = engine.apply(current, side, new Move.EndTurn());
		result.add(ended.withEventAt(current.log().size(),
				new MatchEvent.MoveExplained(side, MoveReason.END_NO_GAIN, null, null, 0)));
		return List.copyOf(result);
	}

	/** The opponent's scripted moves after round {@code round} (1-based), for tests. */
	List<ScriptedMove> opponentMoves(int round) {
		return rounds.get(round - 1).opponent();
	}

	// The scripted move as a legal move of the active side in match, or null when there is none (skipped).
	private Move resolve(Match match, ScriptedMove scripted) {
		Match.Side side = match.activeSide();
		List<Move> legal = engine.legalMoves(match, side);
		Integer targetId = null;
		if (scripted.targetCardId() != null) {
			CardInstance target = characterOf(match, side.opponent(), scripted.targetCardId());
			if (target == null) {
				return null;
			}
			targetId = target.instanceId();
		}
		List<Integer> candidates = switch (scripted.kind()) {
			case PLAY -> match.side(side).hand().stream().filter(card -> card.card().id().equals(scripted.cardId()))
				.map(CardInstance::instanceId).toList();
			case ATTACK -> match.side(side).board().stream()
				.filter(character -> character.instance().card().id().equals(scripted.cardId()))
				.map(character -> character.instance().instanceId()).toList();
		};
		for (int instanceId : candidates) {
			Move move = switch (scripted.kind()) {
				case PLAY -> new Move.PlayCard(instanceId, targetId == null ? null : new Target.Character(targetId));
				case ATTACK -> new Move.Attack(instanceId, targetId);
			};
			if (legal.contains(move)) {
				return move;
			}
		}
		return null;
	}

	private static CardInstance actingCard(Match match, Move move) {
		Match.Side side = match.activeSide();
		return switch (move) {
			case Move.PlayCard play -> match.side(side).hand().stream()
				.filter(card -> card.instanceId() == play.instanceId()).findFirst().orElseThrow();
			case Move.Attack attack -> match.side(side).board().stream()
				.filter(character -> character.instance().instanceId() == attack.attackerId()).findFirst()
				.orElseThrow().instance();
			case Move.EndTurn endTurn -> null;
		};
	}

	private static CardInstance characterOf(Match match, Match.Side owner, String cardId) {
		return match.side(owner).board().stream().map(BoardCharacter::instance)
			.filter(instance -> instance.card().id().equals(cardId)).findFirst().orElse(null);
	}

	// The number in the caption, as the computer gives it: the damage to the player's HP for pressure, the damage
	// dealt for an attack on a character, otherwise 0.
	private static int amount(MoveReason reason, Match before, Match after, Match.Side side) {
		return switch (reason) {
			case PRESSURE, LETHAL -> Math.max(0, before.side(side.opponent()).hp() - after.side(side.opponent()).hp());
			case REMOVE_THREAT, OPEN_GUARD, FAVORABLE_TRADE -> after.log().subList(before.log().size(), after.log().size())
				.stream().filter(MatchEvent.Attacked.class::isInstance).map(MatchEvent.Attacked.class::cast)
				.mapToInt(MatchEvent.Attacked::damageDealt).findFirst().orElse(0);
			default -> 0;
		};
	}

	// Every round but the last ends with the opponent's moves; every round's last step ends the turn, and no other
	// step does; every scripted card exists in the catalog.
	private static void checkRounds(CardCatalog catalog, List<Round> rounds, List<String> errors) {
		if (rounds.isEmpty()) {
			errors.add("samouczek nie ma żadnej rundy");
		}
		for (int i = 0; i < rounds.size(); i++) {
			Round round = rounds.get(i);
			List<TutorialStep> roundSteps = round.steps();
			if (roundSteps.isEmpty() || roundSteps.getLast() != TutorialStep.END_TURN) {
				errors.add("runda %d nie kończy się krokiem końca tury".formatted(i + 1));
			}
			if (roundSteps.stream().filter(TutorialStep::endTurnAllowed).count() != 1
					|| roundSteps.contains(TutorialStep.FAREWELL)) {
				errors.add("runda %d musi mieć dokładnie jeden krok końca tury i żadnego pożegnania".formatted(i + 1));
			}
			for (ScriptedMove move : round.opponent()) {
				for (String id : Arrays.asList(move.cardId(), move.targetCardId())) {
					if (id != null && catalog.card(id).isEmpty()) {
						errors.add("runda %d: nieistniejąca karta '%s' w ruchu przeciwnika".formatted(i + 1, id));
					}
				}
			}
		}
	}

	private MatchSide deal(ResolvedStage side, int[] nextInstanceId) {
		List<Card> rest = new ArrayList<>(side.rest());
		Collections.shuffle(rest, random);
		List<BoardCharacter> board = side.board().stream()
			.map(card -> new BoardCharacter(new CardInstance(nextInstanceId[0]++, card), 0, false, false))
			.toList();
		List<CardInstance> hand = instances(side.hand(), nextInstanceId);
		List<CardInstance> deck = new ArrayList<>(instances(side.deckTop(), nextInstanceId));
		deck.addAll(instances(rest, nextInstanceId));
		Stage stage = side.stage();
		return new MatchSide(side.faction(), deck, hand, stage.hp(), stage.budget(), stage.budget(), board, List.of(),
				List.of());
	}

	private static List<CardInstance> instances(List<Card> cards, int[] nextInstanceId) {
		List<CardInstance> instances = new ArrayList<>(cards.size());
		for (Card card : cards) {
			instances.add(new CardInstance(nextInstanceId[0]++, card));
		}
		return instances;
	}

	// Takes every placed card out of the faction's deck list; what remains is the rest of the deck.
	private static ResolvedStage resolve(CardCatalog catalog, Stage stage, List<String> errors) {
		Faction faction = catalog.faction(stage.factionId()).filter(Faction::playable).orElse(null);
		if (faction == null) {
			errors.add("nieznana lub niegrywalna frakcja '%s'".formatted(stage.factionId()));
			return null;
		}
		if (stage.hp() < 1 || stage.hp() > MatchRules.MAX_HP) {
			errors.add("frakcja '%s': HP %d spoza zakresu 1–%d".formatted(faction.id(), stage.hp(), MatchRules.MAX_HP));
		}
		if (stage.budget() < 0 || stage.budget() > MatchRules.BUDGET_CAP) {
			errors.add("frakcja '%s': budżet %d spoza zakresu 0–%d"
				.formatted(faction.id(), stage.budget(), MatchRules.BUDGET_CAP));
		}
		List<Card> rest = new ArrayList<>(catalog.deck(faction.id()));
		List<Card> board = take(catalog, faction, stage.board(), rest, errors);
		List<Card> hand = take(catalog, faction, stage.hand(), rest, errors);
		List<Card> deckTop = take(catalog, faction, stage.deckTop(), rest, errors);
		for (Card card : board) {
			if (card.type() != CardType.CHARACTER) {
				errors.add("frakcja '%s': karta '%s' na stole nie jest postacią".formatted(faction.id(), card.id()));
			}
		}
		if (board.size() > MatchRules.BOARD_LIMIT) {
			errors.add("frakcja '%s': %d postaci na stole, dozwolone %d"
				.formatted(faction.id(), board.size(), MatchRules.BOARD_LIMIT));
		}
		if (hand.size() > MatchRules.HAND_LIMIT) {
			errors.add("frakcja '%s': %d kart w ręce, dozwolone %d"
				.formatted(faction.id(), hand.size(), MatchRules.HAND_LIMIT));
		}
		return new ResolvedStage(faction, stage, board, hand, deckTop, List.copyOf(rest));
	}

	private static List<Card> take(CardCatalog catalog, Faction faction, List<String> ids, List<Card> rest,
			List<String> errors) {
		List<Card> taken = new ArrayList<>(ids.size());
		for (String id : ids) {
			Card card = catalog.card(id).orElse(null);
			if (card == null) {
				errors.add("frakcja '%s': nieistniejąca karta '%s'".formatted(faction.id(), id));
			}
			else if (!rest.remove(card)) {
				errors.add("frakcja '%s': karty '%s' nie ma w talii frakcji (lub brak kolejnej kopii)"
					.formatted(faction.id(), id));
			}
			else {
				taken.add(card);
			}
		}
		return taken;
	}

}
