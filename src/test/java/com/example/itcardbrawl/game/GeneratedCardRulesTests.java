package com.example.itcardbrawl.game;

import static com.example.itcardbrawl.game.MatchStates.FACTION;
import static com.example.itcardbrawl.game.MatchStates.text;
import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import com.example.itcardbrawl.game.CardLimitsTests.Hit;

import org.junit.jupiter.api.Named;
import org.junit.jupiter.api.TestInfo;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

/**
 * Generated cards for every effect combination the catalog allows but no catalog card uses yet: every (kind, scope)
 * pair with {@link EffectKind#acceptsScope}, minus the pairs of the catalog's effects, plus a negative {@code HEALTH}
 * on every allowed scope while no catalog card has one. The set is computed from the data, so it shrinks by itself
 * when a real card adopts a combination.
 * <p>
 * Each generated card runs through the same checks as a catalog card, reused from {@link CardRulesTests} (the
 * reference position, {@link ExpectedOutcome}, the modifier reveals) and {@link CardLimitsTests} (the killing hit and
 * the heal cap, where the kind and scope make them apply). A source that comes out empty gives one case skipped by an
 * assumption that says why, never a pass with zero cases.
 */
class GeneratedCardRulesTests {

	/** The amount of a generated effect, when its kind accepts it (see {@link #generatedAmount}). */
	private static final int AMOUNT = 2;

	// ---- Source ----

	/** A generated combination: its case name ("KIND SCOPE", plus the amount when it has one) and its card. */
	record Generated(String name, Card card) {
	}

	static List<Generated> generated() {
		List<Effect> catalogEffects = CatalogCards.events().flatMap(card -> card.effects().stream()).toList();
		Set<String> used = catalogEffects.stream()
			.map(effect -> effect.kind() + " " + effect.scope())
			.collect(Collectors.toSet());

		List<Generated> result = new ArrayList<>();
		for (EffectKind kind : EffectKind.values()) {
			for (EffectScope scope : EffectScope.values()) {
				if (kind.acceptsScope(scope) && !used.contains(kind + " " + scope)) {
					result.add(generate(kind, scope, generatedAmount(kind)));
				}
			}
		}
		boolean negativeHealthUsed = catalogEffects.stream()
			.anyMatch(effect -> effect.kind() == EffectKind.HEALTH && effect.amount() < 0);
		if (!negativeHealthUsed) {
			for (EffectScope scope : EffectScope.values()) {
				if (EffectKind.HEALTH.acceptsScope(scope)) {
					result.add(generate(EffectKind.HEALTH, scope, -AMOUNT));
				}
			}
		}
		return result;
	}

	// 2 where the kind accepts it (a heal of 2 on a character wounded by 1 also shows the character's cap), otherwise
	// the kind's largest amount (0 for GUARD, RUSH and TRAP).
	private static int generatedAmount(EffectKind kind) {
		return kind.acceptsAmount(AMOUNT) ? AMOUNT : kind.maxAmount();
	}

	/** Cost 1 and one effect; duration 0 for an immediate kind and 1 for a modifier (the catalog rule). */
	private static Generated generate(EffectKind kind, EffectScope scope, int amount) {
		String id = "gen-%s-%s%s".formatted(kind, scope, amount < 0 ? "-neg" : "").toLowerCase(Locale.ROOT);
		String name = amount == 0 ? "%s %s".formatted(kind, scope) : "%s %s %+d".formatted(kind, scope, amount);
		Card card = new Card(id, FACTION.id(), text(name), CardType.EVENT, 1, text(name), null, null, null,
				kind.modifier() ? 1 : 0, List.of(new Effect(kind, scope, amount)));
		return new Generated(name, card);
	}

	static Stream<Arguments> generatedCards() {
		return casesOrSkipped(generated(),
				"każda dozwolona kombinacja (rodzaj, zasięg) ma już kartę w katalogu — brak kart do wygenerowania");
	}

	static Stream<Arguments> generatedModifiers() {
		return casesOrSkipped(generated().stream().filter(g -> g.card().effects().getFirst().kind().modifier()).toList(),
				"każdy dozwolony modyfikator (rodzaj, zasięg) ma już kartę w katalogu — brak modyfikatorów do wygenerowania");
	}

	// Today every DAMAGE combination has a catalog card, so no generated card hits a player: one skipped case.
	static Stream<Arguments> generatedPlayerDamageHits() {
		return hitsOrSkipped(CardLimitsTests.playerDamageHitsOf(cards()),
				"żadna wygenerowana kombinacja nie zadaje obrażeń graczowi");
	}

	static Stream<Arguments> generatedPlayerHeals() {
		return hitsOrSkipped(CardLimitsTests.playerHealsOf(cards()), "żadna wygenerowana kombinacja nie leczy gracza");
	}

	private static List<Card> cards() {
		return generated().stream().map(Generated::card).toList();
	}

	private static Stream<Arguments> casesOrSkipped(List<Generated> generated, String whyEmpty) {
		if (generated.isEmpty()) {
			return skipped(whyEmpty);
		}
		return generated.stream().map(g -> Arguments.of(Named.of(g.name(), g.card())));
	}

	private static Stream<Arguments> hitsOrSkipped(List<Hit> hits, String whyEmpty) {
		if (hits.isEmpty()) {
			return skipped(whyEmpty);
		}
		return hits.stream().map(hit -> Arguments.of(Named.of(CardLimitsTests.nameOf(hit), hit)));
	}

	// One case without a card; the test skips it by an assumption that names the reason.
	private static Stream<Arguments> skipped(String whyEmpty) {
		return Stream.of(Arguments.of(Named.of("pominięte: " + whyEmpty, null)));
	}

	// The skipped case's display name carries the reason.
	private static void assumeGenerated(Object testCase, TestInfo info) {
		assumeTrue(testCase != null, info.getDisplayName());
	}

	// ---- Checks ----

	@ParameterizedTest(name = "{0}")
	@MethodSource("generatedCards")
	void eachGeneratedCardDoesExactlyWhatItsDataSays(Card card, TestInfo info) {
		assumeGenerated(card, info);
		Effect effect = card.effects().getFirst();
		assertThat(effect.kind().acceptsScope(effect.scope()) && effect.kind().acceptsAmount(effect.amount()))
			.as("%s: zasięg i wartość dozwolone dla rodzaju", card.id())
			.isTrue();

		CardRulesTests.assertDoesExactlyWhatItsDataSays(card);
	}

	@ParameterizedTest(name = "{0}")
	@MethodSource("generatedModifiers")
	void eachGeneratedModifierShowsInTheMoveThatRevealsIt(Card card, TestInfo info) {
		assumeGenerated(card, info);
		CardRulesTests.assertModifiersAndKeywordsShow(card);
	}

	@ParameterizedTest(name = "{0}")
	@MethodSource("generatedPlayerDamageHits")
	void aGeneratedKillingHitEndsTheMatchForTheHitSideAndStopsTheCard(Hit hit, TestInfo info) {
		assumeGenerated(hit, info);
		CardLimitsTests.assertKillingHitEndsTheMatch(hit);
	}

	@ParameterizedTest(name = "{0}")
	@MethodSource("generatedPlayerHeals")
	void aGeneratedHealStopsAt30(Hit heal, TestInfo info) {
		assumeGenerated(heal, info);
		CardLimitsTests.assertHealingStopsAt30(heal);
	}

}
