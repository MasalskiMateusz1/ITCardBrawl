package com.example.itcardbrawl.game;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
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
 * <p>The script itself is a stub for now: one step whose allowed moves are all the legal moves and which allows the end
 * of the turn.
 */
@Component
public class TutorialScript {

	/** The id of the stub step, until the real steps exist. */
	static final String STUB_STEP = "INTRO";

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

	// One side resolved against the catalog: the placed cards and the rest of the deck (still to be shuffled).
	private record ResolvedStage(Faction faction, Stage stage, List<Card> board, List<Card> hand, List<Card> deckTop,
			List<Card> rest) {
	}

	private final RandomGenerator random;

	private final ResolvedStage player;

	private final ResolvedStage opponent;

	@Autowired
	public TutorialScript(CardCatalog catalog, RandomGenerator random) {
		this(catalog, random, PLAYER_STAGE, OPPONENT_STAGE);
	}

	TutorialScript(CardCatalog catalog, RandomGenerator random, Stage playerStage, Stage opponentStage) {
		this.random = random;
		List<String> errors = new ArrayList<>();
		ResolvedStage resolvedPlayer = resolve(catalog, playerStage, errors);
		ResolvedStage resolvedOpponent = resolve(catalog, opponentStage, errors);
		if (!errors.isEmpty()) {
			throw new IllegalStateException("Niepoprawny samouczek:\n- " + String.join("\n- ", errors));
		}
		this.player = resolvedPlayer;
		this.opponent = resolvedOpponent;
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

	/** The id of the current step, the contract with the SPA's texts. */
	public String step(TutorialProgress progress) {
		return STUB_STEP;
	}

	/**
	 * The moves the current step allows, a subset of {@code legalMoves} (the side's legal moves without the end of the
	 * turn, see {@link #endTurnAllowed}).
	 */
	public List<Move> allowedMoves(Match match, TutorialProgress progress, List<Move> legalMoves) {
		return legalMoves;
	}

	/** Whether the current step allows ending the turn. */
	public boolean endTurnAllowed(TutorialProgress progress) {
		return true;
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
