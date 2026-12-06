package com.example.itcardbrawl.game;

import java.io.IOException;
import java.io.InputStream;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Stream;

import org.springframework.core.io.ClassPathResource;

import tools.jackson.databind.json.JsonMapper;

/**
 * Every card of the real catalog ({@code factions.json}) as a test parameter source, including cards that are in no
 * deck (e.g. {@code neu-daily-standup}), plus filters by card data. A test that uses a source passes it through
 * {@link #nonEmpty}, so an empty source fails instead of passing with zero cases.
 */
final class CatalogCards {

	/** The keyword abilities: they act on attack or at end of turn, not on play. */
	static final Set<AbilityKeyword> KEYWORDS = EnumSet.of(AbilityKeyword.GUARD, AbilityKeyword.RUSH,
			AbilityKeyword.OVERTIME);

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

	static Stream<Card> characters() {
		return all().filter(card -> card.type() == CardType.CHARACTER);
	}

	static Stream<Card> events() {
		return all().filter(card -> card.type() == CardType.EVENT);
	}

	static Stream<Card> withEffect(EffectKind kind) {
		return all().filter(card -> card.hasEffect(kind));
	}

	static Stream<Card> withAbility(AbilityKeyword keyword) {
		return all().filter(card -> card.ability() != null && card.ability().keyword() == keyword);
	}

	/** Cards with a modifier effect (ATTACK, HEALTH, GUARD, RUSH, TRAP) or a keyword ability (GUARD, RUSH, OVERTIME). */
	static Stream<Card> withModifierOrKeyword() {
		return all().filter(card -> card.effects() != null && card.effects().stream().anyMatch(e -> e.kind().modifier())
				|| card.ability() != null && KEYWORDS.contains(card.ability().keyword()));
	}

	/** The source as a list; throws when it is empty, so a test over it can't pass with zero cases. */
	static List<Card> nonEmpty(String source, Stream<Card> cards) {
		List<Card> list = cards.toList();
		if (list.isEmpty()) {
			throw new IllegalStateException("Źródło kart „%s” jest puste".formatted(source));
		}
		return list;
	}

}
