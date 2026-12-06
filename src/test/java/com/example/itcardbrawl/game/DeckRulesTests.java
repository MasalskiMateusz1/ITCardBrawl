package com.example.itcardbrawl.game;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.core.io.ClassPathResource;

import tools.jackson.databind.json.JsonMapper;

/** The deck rules against the real catalog: every problem code, a legal custom deck and both starter decks. */
class DeckRulesTests {

	private static final CardCatalog CATALOG = CardCatalogLoader.load(JsonMapper.builder().build(),
			new ClassPathResource(CardCatalogLoader.CATALOG_LOCATION));

	@ParameterizedTest
	@ValueSource(strings = { "developers", "testers" })
	void starterDecksAreLegal(String factionId) {
		assertThat(DeckRules.check(CATALOG, factionId, CATALOG.deckEntries(factionId)))
			.as("talia startowa '%s' jest poprawna", factionId).isEmpty();
	}

	@Test
	void customDeckFromTheFactionAndNeutralPoolIsLegal() {
		// The neutral card that no starter deck holds takes a neutral card's place.
		List<DeckEntry> deck = replace(starter(), "neu-coffee", new DeckEntry("neu-daily-standup", 1));

		assertThat(DeckRules.check(CATALOG, "developers", deck)).as("własna talia z puli frakcji i neutralnej")
			.isEmpty();
	}

	@ParameterizedTest
	@ValueSource(strings = { "ghost", "neutral" })
	void unknownOrUnplayableFactionIsReported(String factionId) {
		assertThat(DeckRules.check(CATALOG, factionId, starter()))
			.as("frakcja '%s' nie jest grywalna", factionId)
			.contains(DeckProblem.of(DeckProblem.Code.UNKNOWN_FACTION));
	}

	@Test
	void unknownCardIsReported() {
		List<DeckEntry> deck = replace(starter(), "neu-coffee", new DeckEntry("ghost", 1));

		assertThat(DeckRules.check(CATALOG, "developers", deck)).as("nieistniejąca karta")
			.containsExactly(DeckProblem.of(DeckProblem.Code.UNKNOWN_CARD, "ghost"));
	}

	@Test
	void entryWithoutCardIsAnUnknownCard() {
		List<DeckEntry> deck = new ArrayList<>(starter());
		deck.set(deck.indexOf(new DeckEntry("neu-coffee", 1)), null);
		deck.add(new DeckEntry("neu-daily-standup", 1));

		assertThat(DeckRules.check(CATALOG, "developers", deck)).as("pusta pozycja talii")
			.contains(DeckProblem.of(DeckProblem.Code.UNKNOWN_CARD, null));
	}

	@Test
	void cardOfAnotherFactionIsReported() {
		List<DeckEntry> deck = replace(starter(), "neu-coffee", new DeckEntry("tst-intern", 1));

		assertThat(DeckRules.check(CATALOG, "developers", deck)).as("karta obcej frakcji")
			.containsExactly(DeckProblem.of(DeckProblem.Code.FOREIGN_CARD, "tst-intern"));
	}

	@Test
	void threeCopiesAreReported() {
		List<DeckEntry> deck = replace(starter(), "dev-junior", new DeckEntry("dev-junior", 3));
		deck = replace(deck, "neu-coffee", null);

		assertThat(DeckRules.check(CATALOG, "developers", deck)).as("3 kopie karty")
			.containsExactly(DeckProblem.of(DeckProblem.Code.COPIES_OUT_OF_RANGE, "dev-junior"));
	}

	@Test
	void zeroCopiesAreReported() {
		List<DeckEntry> deck = new ArrayList<>(starter());
		deck.add(new DeckEntry("neu-daily-standup", 0));

		assertThat(DeckRules.check(CATALOG, "developers", deck)).as("0 kopii karty")
			.containsExactly(DeckProblem.of(DeckProblem.Code.COPIES_OUT_OF_RANGE, "neu-daily-standup"));
	}

	@Test
	void entriesOfTheSameCardAddUp() {
		List<DeckEntry> deck = replace(starter(), "neu-coffee", new DeckEntry("dev-junior", 1));

		assertThat(DeckRules.check(CATALOG, "developers", deck)).as("dwie pozycje tej samej karty to 3 kopie")
			.containsExactly(DeckProblem.of(DeckProblem.Code.COPIES_OUT_OF_RANGE, "dev-junior"));
	}

	@Test
	void deckOf29CardsIsReported() {
		List<DeckEntry> deck = replace(starter(), "neu-coffee", null);

		assertThat(DeckRules.check(CATALOG, "developers", deck)).as("29 kart")
			.containsExactly(DeckProblem.of(DeckProblem.Code.WRONG_SIZE));
	}

	@Test
	void deckOf31CardsIsReported() {
		List<DeckEntry> deck = new ArrayList<>(starter());
		deck.add(new DeckEntry("neu-daily-standup", 1));

		assertThat(DeckRules.check(CATALOG, "developers", deck)).as("31 kart")
			.containsExactly(DeckProblem.of(DeckProblem.Code.WRONG_SIZE));
	}

	@Test
	void moreEntriesThanCardsAreOnlyTheWrongSize() {
		List<DeckEntry> deck = new ArrayList<>();
		for (int i = 0; i <= MatchRules.DECK_SIZE; i++) {
			deck.add(new DeckEntry("ghost-" + i, 1));
		}

		assertThat(DeckRules.check(CATALOG, "developers", deck)).as("31 nieznanych pozycji: bez problemu na każdą")
			.containsExactly(DeckProblem.of(DeckProblem.Code.WRONG_SIZE));
	}

	@Test
	void missingEntriesAreAnEmptyDeck() {
		assertThat(DeckRules.check(CATALOG, "developers", null)).as("brak pozycji")
			.containsExactly(DeckProblem.of(DeckProblem.Code.WRONG_SIZE));
	}

	@Test
	void poolIsTheFactionThenTheNeutralCards() {
		List<Card> pool = CATALOG.pool("developers");

		assertThat(pool).as("pula: karty frakcji, potem neutralne")
			.containsExactlyElementsOf(concat(CATALOG.cardsOf("developers"), CATALOG.cardsOf("neutral")));
		assertThat(CATALOG.pool("neutral")).as("brak puli dla frakcji niegrywalnej").isEmpty();
		assertThat(CATALOG.pool("ghost")).as("brak puli dla nieistniejącej frakcji").isEmpty();
	}

	private static List<DeckEntry> starter() {
		return CATALOG.deckEntries("developers");
	}

	// The deck with the entry of the card replaced by another entry, or removed when the replacement is null.
	private static List<DeckEntry> replace(List<DeckEntry> deck, String cardId, DeckEntry replacement) {
		List<DeckEntry> result = new ArrayList<>();
		for (DeckEntry entry : deck) {
			if (!entry.card().equals(cardId)) {
				result.add(entry);
			}
			else if (replacement != null) {
				result.add(replacement);
			}
		}
		assertThat(result).as("talia startowa zawiera kartę '%s'", cardId).isNotEqualTo(deck);
		return result;
	}

	@SafeVarargs
	private static List<Card> concat(List<Card>... lists) {
		return Arrays.stream(lists).flatMap(List::stream).toList();
	}

}
