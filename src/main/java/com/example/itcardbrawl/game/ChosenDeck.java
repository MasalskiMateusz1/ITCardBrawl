package com.example.itcardbrawl.game;

import java.util.List;

/**
 * A resolved, immutable snapshot of the deck a player picked for a match: its faction, name and the expanded cards
 * (copies repeated). Match code works with this snapshot only, never with stored decks.
 */
public record ChosenDeck(Faction faction, String name, List<Card> cards) {

	public ChosenDeck {
		cards = List.copyOf(cards);
	}

}
