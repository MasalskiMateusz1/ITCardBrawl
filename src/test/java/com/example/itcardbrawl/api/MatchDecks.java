package com.example.itcardbrawl.api;

import java.util.ArrayList;
import java.util.List;

import com.example.itcardbrawl.game.CardCatalog;
import com.example.itcardbrawl.game.CardInstance;
import com.example.itcardbrawl.game.DeckEntry;
import com.example.itcardbrawl.game.Match;
import com.example.itcardbrawl.game.MatchRules;
import com.example.itcardbrawl.game.MatchSide;
import com.example.itcardbrawl.game.MatchStore;

/**
 * Helpers for the tests that prove a match is played with the player's chosen deck: an edited starter deck and the
 * cards a player holds at the start of a match (hand and deck, without the second player bonus).
 */
final class MatchDecks {

	/** The card swapped out of a starter deck (one copy in both starters) and the one swapped in. */
	static final String SWAPPED_OUT = "neu-coffee";

	static final String SWAPPED_IN = "neu-daily-standup";

	private MatchDecks() {
	}

	/** The faction's starter deck with its {@link #SWAPPED_OUT} card replaced by one {@link #SWAPPED_IN}. */
	static List<DeckEntry> edited(CardCatalog catalog, String factionId) {
		List<DeckEntry> deck = new ArrayList<>();
		for (DeckEntry entry : catalog.deckEntries(factionId)) {
			deck.add(entry.card().equals(SWAPPED_OUT) ? new DeckEntry(SWAPPED_IN, entry.copies()) : entry);
		}
		return deck;
	}

	/** The deck entries expanded into card ids (copies repeated), sorted. */
	static List<String> cardIds(List<DeckEntry> deck) {
		List<String> ids = new ArrayList<>();
		deck.forEach(entry -> {
			for (int i = 0; i < entry.copies(); i++) {
				ids.add(entry.card());
			}
		});
		return ids.stream().sorted().toList();
	}

	/**
	 * The card ids (sorted) in the player's hand and deck of their current match. The second player bonus is numbered
	 * after both 30-card decks, so it is left out by its instance id.
	 */
	static List<String> heldCardIds(MatchStore store, String playerKey) {
		MatchStore.Entry entry = store.findByPlayer(playerKey).orElseThrow();
		Match match = entry.match();
		MatchSide side = entry.sideOf(playerKey).orElseThrow() == Match.Side.PLAYER ? match.player()
				: match.opponent();
		List<CardInstance> held = new ArrayList<>(side.hand());
		held.addAll(side.deck());
		return held.stream()
			.filter(card -> card.instanceId() <= 2 * MatchRules.DECK_SIZE)
			.map(card -> card.card().id())
			.sorted()
			.toList();
	}

}
