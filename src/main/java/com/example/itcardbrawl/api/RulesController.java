package com.example.itcardbrawl.api;

import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

import com.example.itcardbrawl.api.MatchView.CardFaceView;
import com.example.itcardbrawl.game.AbilityKeyword;
import com.example.itcardbrawl.game.CardCatalog;
import com.example.itcardbrawl.game.Language;
import com.example.itcardbrawl.game.MatchRules;

import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The game rules for the rules screen: every number comes from {@link MatchRules} and every keyword definition from
 * {@link AbilityKeyword}, so the SPA renders them without literals of its own.
 */
@RestController
@RequestMapping(path = "/api", produces = MediaType.APPLICATION_JSON_VALUE)
public class RulesController {

	/**
	 * The order the rules screen lists the keywords in (Rules.dc.html): the creature keywords first, then the on-play
	 * ones. Every {@link AbilityKeyword} appears once; a new keyword not placed here is appended in enum order.
	 */
	static final List<AbilityKeyword> KEYWORD_ORDER = keywordOrder(AbilityKeyword.GUARD, AbilityKeyword.RUSH,
			AbilityKeyword.OVERTIME, AbilityKeyword.ON_PLAY_DAMAGE, AbilityKeyword.HEAL);

	private final CardCatalog catalog;

	public RulesController(CardCatalog catalog) {
		this.catalog = catalog;
	}

	@GetMapping("/rules")
	public RulesView rules(Locale locale) {
		Language language = Language.from(locale);
		return new RulesView(MatchRules.MAX_HP, MatchRules.DECK_SIZE, MatchRules.BUDGET_CAP, MatchRules.HAND_LIMIT,
				MatchRules.BOARD_LIMIT, MatchRules.STARTING_HAND, (int) MatchRules.TURN_LIMIT.toSeconds(),
				catalog.secondPlayerBonus().map(card -> card.name().in(language)).orElse(null),
				KEYWORD_ORDER.stream().map(keyword -> KeywordRuleView.of(keyword, language)).toList(),
				catalog.rulesExample().map(card -> CardFaceView.of(card, language)).orElse(null),
				MatchRules.STARTING_BUDGET, MatchRules.BUDGET_PER_TURN, MatchRules.DRAW_PER_TURN);
	}

	private static List<AbilityKeyword> keywordOrder(AbilityKeyword... first) {
		Set<AbilityKeyword> ordered = new LinkedHashSet<>(Arrays.asList(first));
		ordered.addAll(Arrays.asList(AbilityKeyword.values()));
		return List.copyOf(ordered);
	}

	/**
	 * {@code secondPlayerBonus} is the localized name of the card the non-starting side gets ({@code null} when none
	 * is configured); {@code exampleCard} the card the rules screen explains a card's anatomy on ({@code null} when
	 * none is configured).
	 */
	public record RulesView(int maxHp, int deckSize, int budgetCap, int handLimit, int boardLimit, int startingHand,
			int turnSeconds, String secondPlayerBonus, List<KeywordRuleView> keywords, CardFaceView exampleCard,
			int startingBudget, int budgetPerTurn, int drawPerTurn) {
	}

	/** {@code name} is the keyword's localized label, {@code description} its amount-free rule. */
	public record KeywordRuleView(AbilityKeyword keyword, String name, String description) {

		static KeywordRuleView of(AbilityKeyword keyword, Language language) {
			return new KeywordRuleView(keyword, keyword.label().in(language), keyword.rule().in(language));
		}

	}

}
