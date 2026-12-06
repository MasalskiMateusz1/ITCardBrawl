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

	/**
	 * The catalog starter deck of a playable faction, named after the faction (Polish name): the computer's deck, and
	 * a ready deck for the tutorial and tests.
	 *
	 * @throws IllegalArgumentException when the faction does not exist or is not playable
	 */
	public static ChosenDeck starter(CardCatalog catalog, String factionId) {
		Faction faction = catalog.faction(factionId)
			.filter(Faction::playable)
			.orElseThrow(() -> new IllegalArgumentException("Nieznana lub niegrywalna frakcja: " + factionId));
		return new ChosenDeck(faction, faction.name().in(Language.PL), catalog.deck(faction.id()));
	}

}
