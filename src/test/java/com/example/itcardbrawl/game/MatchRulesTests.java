package com.example.itcardbrawl.game;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/**
 * Pins the rule constants to the numbers of the product documents, so changing a rule is a deliberate, visible edit
 * of this test and not a silent shift of every test that reads {@link MatchRules}.
 */
class MatchRulesTests {

	@Test
	void constantsMatchThePrdBusinessLogic() {
		assertThat(MatchRules.MAX_HP).as("MAX_HP według PRD, Business Logic (prd.md:118-124)").isEqualTo(30);
		assertThat(MatchRules.BUDGET_CAP).as("BUDGET_CAP według PRD, Business Logic (prd.md:118-124)").isEqualTo(10);
		assertThat(MatchRules.STARTING_BUDGET).as("STARTING_BUDGET według PRD, Business Logic (prd.md:118-124)").isEqualTo(1);
		assertThat(MatchRules.BUDGET_PER_TURN).as("BUDGET_PER_TURN według PRD, Business Logic (prd.md:118-124)").isEqualTo(1);
		assertThat(MatchRules.DECK_SIZE).as("DECK_SIZE według PRD, Business Logic (prd.md:118-124)").isEqualTo(30);
	}

	@Test
	void abandonThresholdMatchesPrdFr009() {
		assertThat(MatchRules.ABANDON_AFTER_TIMEOUTS).as("ABANDON_AFTER_TIMEOUTS według PRD, FR-009").isEqualTo(3);
	}

	@Test
	void tableLimitsMatchTheFirstFullMatchDecisions() {
		String source = "decyzji first-full-match (context/archive/2026-11-20-first-full-match/)";
		assertThat(MatchRules.HAND_LIMIT).as("HAND_LIMIT według %s", source).isEqualTo(10);
		assertThat(MatchRules.BOARD_LIMIT).as("BOARD_LIMIT według %s", source).isEqualTo(5);
		assertThat(MatchRules.DRAW_PER_TURN).as("DRAW_PER_TURN według %s", source).isEqualTo(1);
		assertThat(MatchRules.STARTING_HAND).as("STARTING_HAND według %s", source).isEqualTo(5);
	}

}
