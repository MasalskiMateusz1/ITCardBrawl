package com.example.itcardbrawl.game;

import java.util.List;

/**
 * A catalog faction. A non-playable faction (e.g. "Neutral") is only a pool of cards added to the playable decks.
 * {@code showcase} names the cards the faction select screen shows for a playable faction: the first in full, the
 * rest compact. It may be empty; its cards must exist and belong to the faction or to a non-playable pool.
 */
public record Faction(String id, LocalizedText name, LocalizedText description, boolean playable,
		List<String> showcase) {

	public Faction {
		showcase = showcase != null ? List.copyOf(showcase) : List.of();
	}

	/** A faction without showcase cards. */
	public Faction(String id, LocalizedText name, LocalizedText description, boolean playable) {
		this(id, name, description, playable, List.of());
	}

}
