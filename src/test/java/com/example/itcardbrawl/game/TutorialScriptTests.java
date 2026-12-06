package com.example.itcardbrawl.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalStateException;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.SplittableRandom;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import com.example.itcardbrawl.game.Match.Side;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;

import tools.jackson.databind.json.JsonMapper;

class TutorialScriptTests {

	private static final CardCatalog CATALOG = CardCatalogLoader.load(JsonMapper.builder().build(),
			new ClassPathResource(CardCatalogLoader.CATALOG_LOCATION));

	private final TutorialScript script = new TutorialScript(CATALOG, new MatchEngine(), new SplittableRandom(5));

	private static Stream<CardInstance> cards(MatchSide side) {
		return Stream.of(side.board().stream().map(BoardCharacter::instance), side.hand().stream(),
				side.deck().stream(), side.graveyard().stream(), side.activeEvents().stream().map(ActiveEvent::instance))
			.flatMap(Function.identity());
	}

	private static List<String> ids(List<CardInstance> cards) {
		return cards.stream().map(card -> card.card().id()).toList();
	}

	@Test
	void stagedMatchStartsMidGameOnThePlayersTurn() {
		Match match = script.start();

		assertThat(match.status()).isEqualTo(Match.Status.IN_PROGRESS);
		assertThat(match.activeSide()).isEqualTo(Side.PLAYER);
		assertThat(match.turnNumber()).isEqualTo(TutorialScript.START_TURN);
		assertThat(match.log()).containsExactly(new MatchEvent.TurnStarted(Side.PLAYER, TutorialScript.START_TURN));
		assertThat(match.player().faction().id()).isEqualTo("developers");
		assertThat(match.opponent().faction().id()).isEqualTo("testers");
		assertThat(match.player().hp()).isEqualTo(26);
		assertThat(match.opponent().hp()).isEqualTo(24);
		assertThat(match.player().budgetCurrent()).isEqualTo(4);
		assertThat(match.player().budgetMax()).isEqualTo(4);
		assertThat(ids(match.player().hand())).containsExactly("dev-junior", "dev-force-push", "neu-coffee",
				"neu-rubber-duck", "dev-friday-hotfix");
		assertThat(ids(match.opponent().hand())).contains("tst-intern", "tst-flaky-test");
		assertThat(ids(match.player().deck().subList(0, 2))).as("stałe dobranie gracza")
			.containsExactly("dev-stackoverflow", "dev-backend");
	}

	@Test
	void stagedCharactersAreReadyToAttack() {
		Match match = script.start();

		assertThat(match.player().board()).extracting(character -> character.instance().card().id())
			.containsExactly("dev-fullstack");
		assertThat(Stream.concat(match.player().board().stream(), match.opponent().board().stream()))
			.as("postacie na stole są gotowe do ataku")
			.allSatisfy(character -> {
				assertThat(character.enteredThisTurn()).isFalse();
				assertThat(character.attacked()).isFalse();
				assertThat(character.damage()).isZero();
			});
		assertThat(new MatchEngine().legalMoves(match, Side.PLAYER)).as("pełnostackowiec może atakować")
			.anyMatch(move -> move instanceof Move.Attack attack
					&& attack.attackerId() == match.player().board().getFirst().instance().instanceId());
	}

	@Test
	void opponentBoardHasGuardAndOvertime() {
		Match match = script.start();

		assertThat(match.opponent().board())
			.extracting(character -> character.instance().card().ability().keyword())
			.as("Ochrona i Nadgodziny na stole przeciwnika")
			.containsExactlyInAnyOrder(AbilityKeyword.GUARD, AbilityKeyword.OVERTIME);
	}

	@Test
	void instanceIdsAreUniqueAcrossBothSides() {
		Match match = script.start();

		List<Integer> ids = Stream.concat(cards(match.player()), cards(match.opponent()))
			.map(CardInstance::instanceId).toList();
		assertThat(ids).as("numery egzemplarzy są unikalne").doesNotHaveDuplicates();
	}

	@Test
	void eachSideHoldsAtMostItsFactionDeckList() {
		Match match = script.start();

		for (MatchSide side : List.of(match.player(), match.opponent())) {
			Map<String, Long> used = cards(side)
				.collect(Collectors.groupingBy(card -> card.card().id(), Collectors.counting()));
			Map<String, Long> deckList = CATALOG.deck(side.faction().id()).stream()
				.collect(Collectors.groupingBy(Card::id, Collectors.counting()));
			assertThat(used.values().stream().mapToLong(Long::longValue).sum())
				.as("liczba kart strony %s", side.faction().id())
				.isLessThanOrEqualTo(MatchRules.DECK_SIZE);
			used.forEach((id, count) -> assertThat(count)
				.as("kopie karty %s w talii %s", id, side.faction().id())
				.isLessThanOrEqualTo(deckList.getOrDefault(id, 0L)));
		}
	}

	@Test
	void everyStartIsANewMatch() {
		assertThat(script.start().id()).isNotEqualTo(script.start().id());
	}

	@Test
	void unknownCardStopsStartup() {
		TutorialScript.Stage broken = new TutorialScript.Stage("developers", 26, 4, List.of("dev-fullstack"),
				List.of("dev-nonexistent"), List.of());

		assertThatIllegalStateException()
			.isThrownBy(() -> new TutorialScript(CATALOG, new MatchEngine(), new SplittableRandom(5), broken,
					TutorialScript.OPPONENT_STAGE, TutorialScript.ROUNDS))
			.withMessageContaining("dev-nonexistent");
	}

	@Test
	void unknownScriptedCardOrRoundWithoutEndTurnStopsStartup() {
		List<TutorialScript.Round> broken = List.of(new TutorialScript.Round(List.of(TutorialStep.BUDGET_AND_RUSH),
				List.of(TutorialScript.ScriptedMove.attackHero("tst-nonexistent", MoveReason.PRESSURE))));

		assertThatIllegalStateException()
			.isThrownBy(() -> new TutorialScript(CATALOG, new MatchEngine(), new SplittableRandom(5),
					TutorialScript.PLAYER_STAGE, TutorialScript.OPPONENT_STAGE, broken))
			.withMessageContaining("tst-nonexistent")
			.withMessageContaining("runda 1");
	}

	@Test
	void cardOutsideTheFactionDeckStopsStartup() {
		// A Testers card in the Developers' hand, and a third copy of a card the deck list holds twice.
		TutorialScript.Stage broken = new TutorialScript.Stage("developers", 26, 4, List.of("dev-fullstack"),
				List.of("tst-intern", "dev-junior", "dev-junior", "dev-junior"), List.of());

		assertThatIllegalStateException()
			.isThrownBy(() -> new TutorialScript(CATALOG, new MatchEngine(), new SplittableRandom(5), broken,
					TutorialScript.OPPONENT_STAGE, TutorialScript.ROUNDS))
			.withMessageContaining("tst-intern")
			.withMessageContaining("dev-junior");
	}

	// The SPA's step ids (the keys of its step texts) are kept by hand in game/match.ts; a step added here
	// without them would show no mentor text on the board.
	@Test
	void spaStepIdsEqualTheEnum() throws IOException {
		String source = Files.readString(Path.of("frontend/src/app/game/match.ts"));
		Matcher list = Pattern.compile("TUTORIAL_STEPS = \\[(.*?)\\] as const", Pattern.DOTALL).matcher(source);
		assertThat(list.find()).as("TUTORIAL_STEPS w frontend/src/app/game/match.ts").isTrue();
		List<String> spaSteps = Pattern.compile("'([A-Z_]+)'").matcher(list.group(1)).results()
			.map(match -> match.group(1))
			.toList();

		assertThat(spaSteps).as("kroki SPA odpowiadają TutorialStep, w tej samej kolejności")
			.containsExactlyElementsOf(Arrays.stream(TutorialStep.values()).map(Enum::name).toList());
	}

}
