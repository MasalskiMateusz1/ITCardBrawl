package com.example.itcardbrawl.game;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.function.Function;

/**
 * The deck rules, shared by the catalog's starter decks (checked at startup) and the players' own decks (checked on
 * every request): a playable faction, exactly {@link MatchRules#DECK_SIZE} cards, {@link #MIN_COPIES}–
 * {@link #MAX_COPIES} copies of each card, and only cards of the deck's faction or of a non-playable pool (neutral).
 * Entries naming the same card are counted together.
 */
public final class DeckRules {

	public static final int MIN_COPIES = 1;

	public static final int MAX_COPIES = 2;

	private DeckRules() {
	}

	/** The problems of a deck against the catalog; empty when the deck is legal. */
	public static List<DeckProblem> check(CardCatalog catalog, String factionId, List<DeckEntry> entries) {
		return check(catalog::faction, catalog::card, factionId, entries);
	}

	/**
	 * The same check over plain lookups, for the catalog itself while it is still being built.
	 *
	 * @param entries the deck's entries; a {@code null} entry counts as an entry without a card id
	 */
	static List<DeckProblem> check(Function<String, Optional<Faction>> factions,
			Function<String, Optional<Card>> cards, String factionId, List<DeckEntry> entries) {
		List<DeckProblem> problems = new ArrayList<>();
		if (factions.apply(factionId).filter(Faction::playable).isEmpty()) {
			problems.add(DeckProblem.of(DeckProblem.Code.UNKNOWN_FACTION));
		}
		// Every legal entry has at least one copy, so more entries than cards can never fit: answer without looking at
		// each one, so an oversized request does not grow a problem per entry.
		if (entries != null && entries.size() > MatchRules.DECK_SIZE) {
			problems.add(DeckProblem.of(DeckProblem.Code.WRONG_SIZE));
			return List.copyOf(problems);
		}
		Map<String, Long> copies = copiesByCard(entries);
		long total = 0;
		for (Map.Entry<String, Long> entry : copies.entrySet()) {
			String cardId = entry.getKey();
			Optional<Card> card = cards.apply(cardId);
			if (card.isEmpty()) {
				problems.add(DeckProblem.of(DeckProblem.Code.UNKNOWN_CARD, cardId));
			}
			else if (!Objects.equals(card.get().faction(), factionId)
					&& factions.apply(card.get().faction()).map(Faction::playable).orElse(true)) {
				problems.add(DeckProblem.of(DeckProblem.Code.FOREIGN_CARD, cardId));
			}
			if (entry.getValue() < MIN_COPIES || entry.getValue() > MAX_COPIES) {
				problems.add(DeckProblem.of(DeckProblem.Code.COPIES_OUT_OF_RANGE, cardId));
			}
			total += entry.getValue();
		}
		if (total != MatchRules.DECK_SIZE) {
			problems.add(DeckProblem.of(DeckProblem.Code.WRONG_SIZE));
		}
		return List.copyOf(problems);
	}

	/**
	 * The copies of each card, entries naming the same card added up, in the order the cards first appear; a
	 * {@code null} entry counts as a card without an id. Long, so that absurd copies cannot overflow.
	 */
	static Map<String, Long> copiesByCard(List<DeckEntry> entries) {
		Map<String, Long> copies = new LinkedHashMap<>();
		for (DeckEntry entry : entries != null ? entries : List.<DeckEntry>of()) {
			String cardId = entry != null ? entry.card() : null;
			long count = entry != null ? entry.copies() : 0;
			copies.merge(cardId, count, Long::sum);
		}
		return copies;
	}

}
