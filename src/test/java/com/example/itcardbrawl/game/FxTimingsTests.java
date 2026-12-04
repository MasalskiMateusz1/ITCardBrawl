package com.example.itcardbrawl.game;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import com.example.itcardbrawl.game.Match.Side;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;

import tools.jackson.databind.json.JsonMapper;

/**
 * {@link FxTimings} against literal milliseconds. Other tests (e.g. the PvP agreement check on the stored turn
 * deadline) compute their expected values with {@code FxTimings}, so a wrong duration there would move the expected
 * and the actual value together; these literals pin it.
 */
class FxTimingsTests {

	private static final CardCatalog CATALOG = CardCatalogLoader.load(JsonMapper.builder().build(),
			new ClassPathResource(CardCatalogLoader.CATALOG_LOCATION));

	private static final CardInstance TECH_LEAD = new CardInstance(1, CATALOG.card("dev-tech-lead").orElseThrow());

	// A play, the opponent's draw, a budget gain and an end of turn: only the first three have FX.
	private static final List<MatchEvent> LOG = List.of(new MatchEvent.CardPlayed(Side.PLAYER, TECH_LEAD),
			new MatchEvent.CardDrawn(Side.OPPONENT, TECH_LEAD),
			new MatchEvent.BudgetChanged(Side.PLAYER, Side.PLAYER, 2, 3, 3), new MatchEvent.TurnEnded(Side.PLAYER));

	@Test
	void fragmentSumsTheActionsShownToTheViewer() {
		assertThat(FxTimings.fragmentMs(LOG, 0, Side.PLAYER)).as("zagranie + dobranie rywala + wzrost budżetu")
			.isEqualTo(1150 + 600 + 500);
		assertThat(FxTimings.fragmentMs(LOG, 0, Side.OPPONENT)).as("własne dobranie bez efektu")
			.isEqualTo(1150 + 500);
	}

	@Test
	void fragmentStartsAtTheGivenLogSizeAndClampsIt() {
		assertThat(FxTimings.fragmentMs(LOG, 1, Side.PLAYER)).as("od drugiego zdarzenia").isEqualTo(600 + 500);
		assertThat(FxTimings.fragmentMs(LOG, LOG.size(), Side.PLAYER)).as("pusty fragment").isZero();
		assertThat(FxTimings.fragmentMs(LOG, -3, Side.PLAYER)).as("ujemny początek od zera")
			.isEqualTo(1150 + 600 + 500);
		assertThat(FxTimings.fragmentMs(LOG, LOG.size() + 5, Side.PLAYER)).as("początek za logiem").isZero();
	}

}
