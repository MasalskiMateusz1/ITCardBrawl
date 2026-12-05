package com.example.itcardbrawl.game;

import java.io.IOException;
import java.io.InputStream;
import java.util.stream.Stream;

import org.springframework.core.io.ClassPathResource;

import tools.jackson.databind.json.JsonMapper;

/**
 * Every card of the real catalog ({@code factions.json}) as a test parameter source, including cards that are in no
 * deck (e.g. {@code neu-daily-standup}).
 */
final class CatalogCards {

	private CatalogCards() {
	}

	static Stream<Card> all() {
		try (InputStream in = new ClassPathResource(CardCatalogLoader.CATALOG_LOCATION).getInputStream()) {
			CatalogData data = JsonMapper.builder().build().readValue(in, CatalogData.class);
			// Validate the data the same way the application does before handing the cards out.
			new CardCatalog(data.factions(), data.cards(), data.decks(), data.secondPlayerBonus());
			return data.cards().stream();
		}
		catch (IOException ex) {
			throw new IllegalStateException(ex);
		}
	}

}
