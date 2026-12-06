package com.example.itcardbrawl.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.Map;
import java.util.SplittableRandom;
import java.util.UUID;
import java.util.stream.IntStream;

import com.example.itcardbrawl.api.MatchView.EffectView;
import com.example.itcardbrawl.game.AbilityKeyword;
import com.example.itcardbrawl.game.ActiveEvent;
import com.example.itcardbrawl.game.BoardCharacter;
import com.example.itcardbrawl.game.CardCatalog;
import com.example.itcardbrawl.game.CardCatalogLoader;
import com.example.itcardbrawl.game.CardInstance;
import com.example.itcardbrawl.game.ChosenDeck;
import com.example.itcardbrawl.game.EffectScope;
import com.example.itcardbrawl.game.Faction;
import com.example.itcardbrawl.game.FxTimings;
import com.example.itcardbrawl.game.Language;
import com.example.itcardbrawl.game.LocalizedText;
import com.example.itcardbrawl.game.Match;
import com.example.itcardbrawl.game.Match.Side;
import com.example.itcardbrawl.game.Match.Status;
import com.example.itcardbrawl.game.MatchEvent;
import com.example.itcardbrawl.game.MatchResult;
import com.example.itcardbrawl.game.MatchRules;
import com.example.itcardbrawl.game.MatchSide;
import com.example.itcardbrawl.game.MatchEngine;
import com.example.itcardbrawl.game.Move;
import com.example.itcardbrawl.game.ComputerOpponent;
import com.example.itcardbrawl.game.MatchFactory;
import com.example.itcardbrawl.game.MoveReason;
import com.example.itcardbrawl.game.PositionEvaluator;

import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;

import tools.jackson.databind.json.JsonMapper;

class MatchViewTests {

	private static final CardCatalog CATALOG = CardCatalogLoader.load(JsonMapper.builder().build(),
			new ClassPathResource(CardCatalogLoader.CATALOG_LOCATION));

	private static final Faction FACTION = new Faction("test", new LocalizedText("Test", "Test"),
			new LocalizedText("Test", "Test"), true);

	private static final UUID ID = UUID.randomUUID();

	private final MatchLogFormatter formatter = new MatchLogFormatter();

	@Test
	void shortLogIsSentWholeWithUnchangedLogSize() {
		Match step = match(5);
		Match last = match(8);

		MatchView view = MatchView.of(last, List.of(step, last), Side.PLAYER, CATALOG, formatter, Language.PL, List.of());

		assertThat(view.log()).hasSize(8);
		assertThat(view.replay()).extracting(MatchView.ReplayStepView::logSize).containsExactly(5, 8);
	}

	@Test
	void longLogIsCappedToLastEntriesAndStepLogSizeIsShifted() {
		int total = MatchView.LOG_LIMIT + 30;
		Match step = match(total - 5);
		Match last = match(total);

		MatchView view = MatchView.of(last, List.of(step, last), Side.PLAYER, CATALOG, formatter, Language.EN, List.of());

		assertThat(view.log()).hasSize(MatchView.LOG_LIMIT);
		// The first entry sent is TurnStarted for turn 31 — the 30 oldest entries were skipped.
		assertThat(view.log().getFirst().text()).contains("31");
		assertThat(view.replay()).extracting(MatchView.ReplayStepView::logSize)
			.containsExactly(MatchView.LOG_LIMIT - 5, MatchView.LOG_LIMIT);
	}

	@Test
	void stepOlderThanSentLogHasLogSizeZero() {
		Match old = match(10);
		Match last = match(MatchView.LOG_LIMIT + 50);

		MatchView view = MatchView.of(last, List.of(old, last), Side.PLAYER, CATALOG, formatter, Language.PL, List.of());

		assertThat(view.replay().getFirst().logSize()).isZero();
	}

	@Test
	void everyComputerReplayStepLogSizeCoversItsReason() {
		MatchEngine engine = new MatchEngine();
		for (long seed = 0; seed < 10; seed++) {
			Match start = new MatchFactory(CATALOG, new SplittableRandom(seed)).create(starter("developers"));
			if (start.activeSide() == Side.PLAYER) {
				start = engine.apply(start, Side.PLAYER, new Move.EndTurn());
			}
			List<Match> replay = new ArrayList<>();
			replay.add(start);
			replay.addAll(new ComputerOpponent(engine, new PositionEvaluator(), new SplittableRandom(seed)).playTurnSteps(start));

			MatchView view = MatchView.of(replay.getLast(), replay, Side.PLAYER, CATALOG, formatter, Language.PL, List.of());

			List<Integer> logSizes = view.replay().stream().map(MatchView.ReplayStepView::logSize).toList();
			for (int i = 1; i < logSizes.size(); i++) {
				List<MatchView.LogEntryView> stepEntries = view.log().subList(logSizes.get(i - 1), logSizes.get(i));
				assertThat(stepEntries).as("ziarno %d, krok %d", seed, i).isNotEmpty();
				assertThat(stepEntries.getFirst().reason()).isTrue();
				assertThat(stepEntries.getFirst().text()).startsWith("Przeciwnik: ");
				assertThat(stepEntries.subList(1, stepEntries.size())).noneMatch(MatchView.LogEntryView::reason);
				assertThat(view.replay().get(i).reason()).as("ziarno %d, krok %d", seed, i)
					.isEqualTo(stepEntries.getFirst().text());
			}
		}
	}

	@Test
	void firstReplayStepHasNoReasonEvenWhenItsLogEndsWithAnEarlierOne() {
		MatchEngine engine = new MatchEngine();
		Match start = new MatchFactory(CATALOG, new SplittableRandom(3)).create(starter("developers"));
		ComputerOpponent opponent = new ComputerOpponent(engine, new PositionEvaluator(), new SplittableRandom(3));
		if (start.activeSide() == Side.PLAYER) {
			start = engine.apply(start, Side.PLAYER, new Move.EndTurn());
		}
		// A full computer turn, then the end of the player's turn: the starting step's log contains the previous
		// turn's reasons.
		Match playerTurn = opponent.playTurn(start);
		Match secondTurn = engine.apply(playerTurn, Side.PLAYER, new Move.EndTurn());
		assertThat(secondTurn.log()).anyMatch(MatchEvent.MoveExplained.class::isInstance);
		List<Match> replay = new ArrayList<>();
		replay.add(secondTurn);
		replay.addAll(opponent.playTurnSteps(secondTurn));

		MatchView view = MatchView.of(replay.getLast(), replay, Side.PLAYER, CATALOG, formatter, Language.PL, List.of());

		assertThat(view.replay().getFirst().reason()).isNull();
		assertThat(view.replay().subList(1, view.replay().size()))
			.allSatisfy(step -> assertThat(step.reason()).startsWith("Przeciwnik: "));
	}

	@Test
	void onlyMoveReasonsAreFlaggedAndSerializedAsReason() {
		CardInstance attacker = card(70, "dev-tech-lead");
		Match match = withLog(matchWithSides(List.of(), List.of(), List.of(), List.of(), List.of(), List.of()),
				List.of(new MatchEvent.TurnStarted(Side.OPPONENT, 2),
						new MatchEvent.MoveExplained(Side.OPPONENT, MoveReason.PRESSURE, attacker, null, 8),
						new MatchEvent.Attacked(Side.OPPONENT, attacker, null, 8, 0)));

		MatchView view = MatchView.of(match, List.of(), Side.PLAYER, CATALOG, formatter, Language.EN, List.of());
		DocumentContext json = JsonPath.parse(JsonMapper.builder().build().writeValueAsString(view));

		assertThat(view.log()).extracting(MatchView.LogEntryView::reason).containsExactly(false, true, false);
		List<Boolean> reasons = json.read("$.log[*].reason");
		assertThat(reasons).containsExactly(false, true, false);
		Map<String, Object> entry = json.read("$.log[1]");
		assertThat(entry).containsOnlyKeys("side", "text", "reason");
		assertThat((String) json.read("$.log[1].text")).isEqualTo("Opponent: pressures your HP — Tech Lead deals you 8 damage");
	}

	@Test
	void handTargetsAndPlayableMatchEngineLegalMoves() {
		CardInstance event = card(20, "tst-edge-case");
		BoardCharacter ownCharacter = character(30, "tst-manual");
		BoardCharacter enemyCharacter = character(31, "dev-tech-lead");
		Match match = matchWithSides(List.of(event), List.of(ownCharacter), List.of(enemyCharacter), List.of(),
				List.of(), List.of());
		List<Move> legalMoves = new MatchEngine().legalMoves(match, Side.PLAYER);

		MatchView view = MatchView.of(match, List.of(), Side.PLAYER, CATALOG, formatter, Language.PL, legalMoves);
		MatchView.HandCardView handCard = view.player().hand().getFirst();

		assertThat(handCard.requiresTarget()).isTrue();
		assertThat(handCard.playable()).isTrue();
		assertThat(handCard.effects()).singleElement().satisfies(effect -> {
			assertThat(effect.kind()).isEqualTo(com.example.itcardbrawl.game.EffectKind.DAMAGE);
			assertThat(effect.scope()).isEqualTo(EffectScope.TARGET);
			assertThat(effect.text()).contains("Zadaj");
		});
		assertThat(handCard.targets()).containsExactlyInAnyOrder(
				new MatchView.TargetView("CHARACTER", 30, null), new MatchView.TargetView("CHARACTER", 31, null),
				new MatchView.TargetView("PLAYER", null, Side.PLAYER),
				new MatchView.TargetView("PLAYER", null, Side.OPPONENT));
		assertThat(view.player().board().getFirst().canAttack()).isTrue();
		assertThat(view.player().board().getFirst().attackTargets()).containsExactlyInAnyOrder(
				new MatchView.TargetView("CHARACTER", 31, null),
				new MatchView.TargetView("PLAYER", null, Side.OPPONENT));
	}

	@Test
	void boardShowsEffectiveStatsTrapAndAttackTargets() {
		CardInstance ownAura = card(40, "neu-requirements-change");
		CardInstance enemyTrap = card(41, "tst-flaky-test");
		BoardCharacter ownCharacter = character(42, "dev-tech-lead");
		BoardCharacter enemyCharacter = character(43, "tst-manual");
		Match match = matchWithSides(List.of(), List.of(ownCharacter), List.of(enemyCharacter),
				List.of(new ActiveEvent(ownAura, 2)), List.of(new ActiveEvent(enemyTrap, 2, 42)), List.of());
		List<Move> legalMoves = new MatchEngine().legalMoves(match, Side.PLAYER);

		MatchView view = MatchView.of(match, List.of(), Side.PLAYER, CATALOG, formatter, Language.PL, legalMoves);
		MatchView.BoardCharacterView ownView = view.player().board().getFirst();
		MatchView.BoardCharacterView enemyView = view.opponent().board().getFirst();

		assertThat(ownView.attack()).isEqualTo(7);
		assertThat(ownView.baseAttack()).isEqualTo(7);
		assertThat(ownView.health()).isEqualTo(8);
		assertThat(ownView.keywords()).contains(AbilityKeyword.GUARD);
		assertThat(ownView.trapped()).isTrue();
		assertThat(ownView.canAttack()).isFalse();
		assertThat(ownView.attackTargets()).isEmpty();
		assertThat(enemyView.attackTargets()).isEmpty();
		assertThat(view.player().activeEvents().getFirst().effects()).isNotEmpty();
		assertThat(view.opponent().activeEvents().getFirst().targetName()).isEqualTo("Tech Lead");
	}

	@Test
	void boardShowsAuraModifiedStatsDifferentFromBaseStats() {
		CardInstance ownHealthAura = card(60, "tst-regression");
		CardInstance enemyAttackAura = card(61, "dev-legacy-refactor");
		BoardCharacter ownCharacter = character(62, "dev-tech-lead");
		Match match = matchWithSides(List.of(), List.of(ownCharacter), List.of(), List.of(new ActiveEvent(ownHealthAura, 2)),
				List.of(new ActiveEvent(enemyAttackAura, 2)), List.of());

		MatchView view = MatchView.of(match, List.of(), Side.PLAYER, CATALOG, formatter, Language.PL, List.of());
		MatchView.BoardCharacterView ownView = view.player().board().getFirst();

		// Attack −2 from the opponent's event, HP +2 from its own.
		assertThat(ownView.baseAttack()).isEqualTo(7);
		assertThat(ownView.attack()).isEqualTo(5);
		assertThat(ownView.baseHealth()).isEqualTo(8);
		assertThat(ownView.health()).isEqualTo(10);
	}

	@Test
	void lastEventIsLocalizedForBothSidesAndReplaySteps() {
		CardInstance playerEvent = card(50, "neu-daily-standup");
		CardInstance opponentEvent = card(51, "neu-coffee");
		Match initial = matchWithSides(List.of(), List.of(), List.of(), List.of(), List.of(), List.of());
		Match afterPlayerEvent = withLog(initial, List.of(new MatchEvent.CardPlayed(Side.PLAYER, playerEvent)));
		Match finalMatch = withLog(afterPlayerEvent,
				List.of(new MatchEvent.CardPlayed(Side.PLAYER, playerEvent),
						new MatchEvent.CardPlayed(Side.OPPONENT, opponentEvent)));

		MatchView polish = MatchView.of(finalMatch, List.of(afterPlayerEvent, finalMatch), Side.PLAYER, CATALOG, formatter,
				Language.PL, List.of());
		MatchView english = MatchView.of(finalMatch, List.of(afterPlayerEvent, finalMatch), Side.PLAYER, CATALOG, formatter,
				Language.EN, List.of());

		assertThat(polish.player().lastEvent().name()).isEqualTo("Daily standup");
		assertThat(polish.player().lastEvent().effects().getFirst().text()).contains("przeciwnikowi");
		assertThat(polish.opponent().lastEvent().name()).isEqualTo("Kawa z automatu");
		assertThat(polish.replay().getFirst().opponent().lastEvent()).isNull();
		assertThat(polish.replay().getLast().opponent().lastEvent().name()).isEqualTo("Kawa z automatu");
		assertThat(english.player().lastEvent().name()).isEqualTo("Daily standup");
		assertThat(english.player().lastEvent().effects().getFirst().text()).contains("opponent");
		assertThat(english.opponent().lastEvent().effects().getFirst().text()).contains("budget");
	}

	// The match-end JSON contract: HP below zero visible in current and replay, cause HP_DEPLETED.
	@Test
	void finishedMatchSerializesHpBelowZeroAndHpDepletedReason() {
		MatchSide winner = new MatchSide(FACTION, List.of(), List.of(), MatchRules.MAX_HP, 2, 4, List.of(), List.of(),
				List.of());
		MatchSide loser = new MatchSide(FACTION, List.of(), List.of(), -3, 0, 0, List.of(), List.of(), List.of());
		Match finished = new Match(ID, 3, Side.PLAYER, winner, loser, Status.FINISHED,
				new MatchResult(Side.PLAYER, MatchResult.EndReason.HP_DEPLETED), List.of());

		MatchView view = MatchView.of(finished, List.of(finished), Side.PLAYER, CATALOG, formatter, Language.PL, List.of());
		DocumentContext json = JsonPath.parse(JsonMapper.builder().build().writeValueAsString(view));

		assertThat((String) json.read("$.result.reason")).isEqualTo("HP_DEPLETED");
		assertThat((Integer) json.read("$.player.hp")).isEqualTo(MatchRules.MAX_HP);
		assertThat((Integer) json.read("$.opponent.hp")).isEqualTo(-3);
		assertThat((Integer) json.read("$.opponent.maxHp")).isEqualTo(MatchRules.MAX_HP);
		assertThat((String) json.read("$.replay[0].result.reason")).isEqualTo("HP_DEPLETED");
		assertThat((Integer) json.read("$.replay[0].opponent.hp")).isEqualTo(-3);
		assertThat((Integer) json.read("$.replay[0].player.maxHp")).isEqualTo(MatchRules.MAX_HP);
		// The budget contract: a budget field with current/max; the full list of keys rules out the former name.
		assertThat((Integer) json.read("$.player.budget.current")).isEqualTo(2);
		assertThat((Integer) json.read("$.player.budget.max")).isEqualTo(4);
		Map<String, Object> player = json.read("$.player");
		assertThat(player).containsOnlyKeys("faction", "hp", "maxHp", "budget", "deckCount", "hand", "board",
				"activeEvents", "graveyardCount", "lastEvent", "graveyard");
	}

	// The card data the SPA renders: cost and faction on the board and in active events, faction in the hand.
	@Test
	void boardEventsAndHandCarryCostAndCardFaction() {
		CardInstance neutralInHand = card(80, "neu-coffee");
		BoardCharacter ownCharacter = character(81, "dev-tech-lead");
		CardInstance neutralEvent = card(82, "neu-sprint-planning");
		Match match = matchWithSides(List.of(neutralInHand), List.of(ownCharacter), List.of(),
				List.of(new ActiveEvent(neutralEvent, 2)), List.of(), List.of());

		MatchView view = MatchView.of(match, List.of(), Side.PLAYER, CATALOG, formatter, Language.PL, List.of());

		assertThat(view.player().hand().getFirst().faction()).as("neutralna karta w ręce").isEqualTo("neutral");
		assertThat(view.player().board().getFirst().cost()).as("koszt postaci na stole").isEqualTo(10);
		assertThat(view.player().board().getFirst().faction()).as("frakcja postaci na stole").isEqualTo("developers");
		assertThat(view.player().activeEvents().getFirst().cost()).as("koszt aktywnego wydarzenia").isEqualTo(3);
		assertThat(view.player().activeEvents().getFirst().faction()).as("neutralne wydarzenie w talii frakcji")
			.isEqualTo("neutral");
	}

	// A destroyed character and an expired event land in their owner's graveyard, oldest first.
	@Test
	void destroyedCharacterAndExpiredEventShowInOwnersGraveyard() {
		BoardCharacter attacker = character(90, "dev-tech-lead");
		BoardCharacter defender = character(91, "tst-manual");
		CardInstance expiring = card(92, "neu-sprint-planning");
		Match match = matchWithSides(List.of(), List.of(attacker), List.of(defender), List.of(),
				List.of(new ActiveEvent(expiring, 1)), List.of());
		MatchEngine engine = new MatchEngine();
		Match afterAttack = engine.apply(match, Side.PLAYER, new Move.Attack(90, 91));
		Match afterTurn = engine.apply(afterAttack, Side.PLAYER, new Move.EndTurn());

		MatchView view = MatchView.of(afterTurn, List.of(), Side.PLAYER, CATALOG, formatter, Language.PL, List.of());
		DocumentContext json = JsonPath.parse(JsonMapper.builder().build().writeValueAsString(view));

		assertThat(view.player().graveyard()).as("cmentarz gracza").isEmpty();
		List<MatchView.GraveyardCardView> graveyard = view.opponent().graveyard();
		assertThat(graveyard).as("cmentarz przeciwnika")
			.extracting(MatchView.GraveyardCardView::instanceId, MatchView.GraveyardCardView::cardId,
					MatchView.GraveyardCardView::name, MatchView.GraveyardCardView::type,
					MatchView.GraveyardCardView::cost, MatchView.GraveyardCardView::faction)
			.containsExactly(
					tuple(91, "tst-manual", "Tester manualny", com.example.itcardbrawl.game.CardType.CHARACTER, 3,
							"testers"),
					tuple(92, "neu-sprint-planning", "Planowanie sprintu",
							com.example.itcardbrawl.game.CardType.EVENT, 3, "neutral"));
		MatchView.GraveyardCardView character = graveyard.get(0);
		assertThat(character.attack()).as("atak postaci z karty").isEqualTo(2);
		assertThat(character.health()).as("zdrowie postaci z karty").isEqualTo(5);
		assertThat(character.ability().keyword()).as("zdolność postaci").isEqualTo(AbilityKeyword.GUARD);
		assertThat(character.ability().text()).as("opis zdolności postaci").isNotBlank();
		assertThat(character.duration()).as("czas trwania postaci").isNull();
		assertThat(character.effects()).as("efekty postaci").isEmpty();
		assertThat(character.text()).as("tekst karty postaci")
			.isEqualTo("Przeklikał ścieżkę 47 razy. Za 48. razem znalazł buga.");
		MatchView.GraveyardCardView event = graveyard.get(1);
		assertThat(event.attack()).as("atak wydarzenia").isNull();
		assertThat(event.ability()).as("zdolność wydarzenia").isNull();
		assertThat(event.duration()).as("czas trwania wydarzenia").isEqualTo(2);
		assertThat(event.effects()).as("efekty wydarzenia").extracting(EffectView::text).hasSize(2)
			.allSatisfy(text -> assertThat(text).isNotBlank());
		assertThat(view.opponent().graveyardCount()).as("licznik cmentarza").isEqualTo(2);
		Map<String, Object> entry = json.read("$.opponent.graveyard[0]");
		assertThat(entry).as("klucze karty na cmentarzu").containsOnlyKeys("instanceId", "cardId", "name", "type",
				"cost", "faction", "attack", "health", "ability", "duration", "effects", "text");
	}

	// ---- Actions: what a move did, projected from its log fragment ----

	@Test
	void areaDamageHasOneHitPerCharacterIncludingKillsAndStaysOutOfTheLog() {
		CardInstance meeting = card(100, "neu-meeting"); // DAMAGE ALL_BOARDS 5
		BoardCharacter own = character(101, "dev-fullstack"); // 3 HP: dies
		BoardCharacter enemyGuard = character(102, "tst-manual"); // 5 HP: dies
		BoardCharacter enemyLead = character(103, "dev-tech-lead"); // 8 HP: survives
		Match before = matchWithSides(List.of(meeting), List.of(own), List.of(enemyGuard, enemyLead), List.of(),
				List.of(), List.of());

		MatchView view = moveView(before, new Move.PlayCard(100));

		assertThat(view.actions()).hasSize(4);
		assertThat(view.actions().get(0)).isInstanceOfSatisfying(ActionView.Play.class, play -> {
			assertThat(play.side()).isEqualTo(Side.PLAYER);
			assertThat(play.instanceId()).isEqualTo(100);
			assertThat(play.card().cardId()).isEqualTo("neu-meeting");
			assertThat(play.card().name()).isEqualTo("Spotkanie, które mogło być mailem");
			assertThat(play.card().type()).isEqualTo(com.example.itcardbrawl.game.CardType.EVENT);
			assertThat(play.card().effects()).singleElement().asString().isNotBlank();
			assertThat(play.card().ability()).isNull();
		});
		assertThat(view.actions().get(1)).isEqualTo(new ActionView.Effect(Side.PLAYER, 100,
				com.example.itcardbrawl.game.EffectKind.DAMAGE, EffectScope.ALL_BOARDS, 5,
				List.of(new ActionView.Hit(102, Side.OPPONENT, -5), new ActionView.Hit(103, Side.OPPONENT, -5),
						new ActionView.Hit(101, Side.PLAYER, -5)),
				FxTimings.AREA_MS));
		assertThat(view.actions().subList(2, 4)).containsExactly(new ActionView.Defeated(Side.OPPONENT, 102, 0),
				new ActionView.Defeated(Side.PLAYER, 101, 0));
		// The response's fxMs is the sum of its actions: the reveal and the area effect.
		assertThat(view.fxMs()).isEqualTo(FxTimings.PLAY_MS + FxTimings.AREA_MS);
		// The FX-only health changes are in the domain log, but not in the battle log.
		Match after = new MatchEngine().apply(before, Side.PLAYER, new Move.PlayCard(100));
		assertThat(after.log()).anyMatch(MatchEvent.CharacterHealthChanged.class::isInstance);
		assertThat(view.log()).hasSize((int) after.log().stream().filter(MatchEvent::visibleInLog).count())
			.noneMatch(entry -> entry.text().isBlank());
	}

	@Test
	void trapEffectHasOneHitWithDeltaZeroOnItsTarget() {
		CardInstance trap = card(110, "tst-flaky-test");
		BoardCharacter enemy = character(111, "dev-tech-lead");
		Match before = matchWithSides(List.of(trap), List.of(), List.of(enemy), List.of(), List.of(), List.of());

		MatchView view = moveView(before, new Move.PlayCard(110, new com.example.itcardbrawl.game.Target.Character(111)));

		assertThat(view.actions()).extracting(Object::getClass)
			.containsExactly(ActionView.Play.class, ActionView.Effect.class);
		assertThat(view.actions().get(1)).isEqualTo(new ActionView.Effect(Side.PLAYER, 110,
				com.example.itcardbrawl.game.EffectKind.TRAP, EffectScope.TARGET, 0,
				List.of(new ActionView.Hit(111, Side.OPPONENT, 0)), FxTimings.TRAP_MS));
		assertThat(((ActionView.Play) view.actions().getFirst()).card().duration()).isEqualTo(3);
	}

	@Test
	void healOnFullHealthTargetHasDeltaZero() {
		CardInstance heal = card(120, "dev-works-on-my-machine"); // HEAL TARGET 4
		BoardCharacter own = character(121, "dev-fullstack");
		Match before = matchWithSides(List.of(heal), List.of(own), List.of(), List.of(), List.of(), List.of());

		MatchView view = moveView(before, new Move.PlayCard(120, new com.example.itcardbrawl.game.Target.Character(121)));

		assertThat(view.actions().get(1)).isEqualTo(new ActionView.Effect(Side.PLAYER, 120,
				com.example.itcardbrawl.game.EffectKind.HEAL, EffectScope.TARGET, 4,
				List.of(new ActionView.Hit(121, Side.PLAYER, 0)), FxTimings.HEAL_TARGET_MS));
	}

	@Test
	void onPlayDamageAbilityHitsTheEnemyHero() {
		CardInstance lead = card(130, "dev-tech-lead"); // ON_PLAY_DAMAGE 4, cost 10
		Match before = matchWithSides(List.of(lead), List.of(), List.of(), List.of(), List.of(), List.of());

		MatchView view = moveView(before, new Move.PlayCard(130));

		assertThat(view.actions()).hasSize(2);
		assertThat(view.actions().get(0)).isInstanceOfSatisfying(ActionView.Play.class, play -> {
			assertThat(play.card().attack()).isEqualTo(7);
			assertThat(play.card().health()).isEqualTo(8);
			assertThat(play.card().faction()).isEqualTo("developers");
			// The revealed face carries the ability, so it can be read on the reveal.
			assertThat(play.card().ability().keyword()).isEqualTo(AbilityKeyword.ON_PLAY_DAMAGE);
			assertThat(play.card().ability().text()).isNotBlank();
		});
		assertThat(view.actions().get(1)).isEqualTo(new ActionView.Ability(Side.PLAYER, 130,
				AbilityKeyword.ON_PLAY_DAMAGE, List.of(new ActionView.Hit(null, Side.OPPONENT, -4)),
				FxTimings.ABILITY_MS));
	}

	@Test
	void attackActionCarriesBothDamagesFollowedByTheDefeat() {
		BoardCharacter attacker = character(140, "dev-tech-lead"); // 7/8
		BoardCharacter defender = character(141, "tst-manual"); // 2/5
		Match before = matchWithSides(List.of(), List.of(attacker), List.of(defender), List.of(), List.of(), List.of());

		MatchView view = moveView(before, new Move.Attack(140, 141));

		assertThat(view.actions()).containsExactly(
				new ActionView.Attack(Side.PLAYER, 140, 141, 7, 2, FxTimings.ATTACK_MS),
				new ActionView.Defeated(Side.OPPONENT, 141, 0));
	}

	// The end of the player's turn and the computer's: an expiring trap, draws for both sides (the opponent's
	// without its card), budget growth; each replay step gets only its own fragment, the response none.
	@Test
	void replayStepsCarryTheirFragmentsAndHideTheOpponentsDraw() {
		CardInstance trap = card(150, "tst-flaky-test");
		BoardCharacter trapped = character(151, "dev-tech-lead");
		CardInstance opponentTop = card(152, "dev-junior");
		CardInstance playerTop = card(153, "dev-fullstack");
		MatchSide player = new MatchSide(FACTION, List.of(playerTop), List.of(), MatchRules.MAX_HP, 3, 3,
				List.of(trapped), List.of(), List.of());
		MatchSide opponent = new MatchSide(FACTION, List.of(opponentTop), List.of(), MatchRules.MAX_HP, 3, 3,
				List.of(), List.of(), List.of(new ActiveEvent(trap, 1, 151)));
		List<MatchEvent> history = List.of(new MatchEvent.CardPlayed(Side.OPPONENT, trap),
				new MatchEvent.EffectApplied(Side.OPPONENT, trap, trap.card().effects().getFirst(), trapped.instance(),
						null));
		Match before = new Match(ID, 3, Side.PLAYER, player, opponent, Status.IN_PROGRESS, null, history);
		MatchEngine engine = new MatchEngine();
		Match afterPlayerEnd = engine.apply(before, Side.PLAYER, new Move.EndTurn());
		Match afterOpponentEnd = engine.apply(afterPlayerEnd, Side.OPPONENT, new Move.EndTurn());

		MatchView view = MatchView.of(afterOpponentEnd, List.of(afterPlayerEnd, afterOpponentEnd),
				before.log().size(), afterOpponentEnd.log().size(), 0,
				Side.PLAYER, Set.of(Side.PLAYER), CATALOG, formatter, Language.PL, List.of());

		assertThat(view.actions()).isEmpty();
		assertThat(view.fxMs()).isZero();
		assertThat(view.replay().get(0).actions()).containsExactly(
				new ActionView.Expired(Side.OPPONENT, 150, 151, true, FxTimings.TRAP_EXPIRED_MS),
				new ActionView.Draw(Side.OPPONENT, null, FxTimings.OPPONENT_DRAW_MS),
				new ActionView.Budget(Side.OPPONENT, 4, 4, 3, FxTimings.BUDGET_UP_MS));
		assertThat(view.replay().get(1).actions()).containsExactly(new ActionView.Draw(Side.PLAYER, 153, 0),
				new ActionView.Budget(Side.PLAYER, 4, 4, 3, FxTimings.BUDGET_UP_MS));
		// A step is shown for the sum of its actions, but at least REPLAY_STEP: 500 + 600 + 500, then max(700, 500).
		assertThat(view.replay()).extracting(MatchView.ReplayStepView::fxMs).containsExactly(1600,
				(int) MatchRules.REPLAY_STEP.toMillis());
		// The silent events do not shift logSize: it counts the visible entries of each step.
		assertThat(view.replay()).extracting(MatchView.ReplayStepView::logSize).containsExactly(
				(int) afterPlayerEnd.log().stream().filter(MatchEvent::visibleInLog).count(), view.log().size());
	}

	@Test
	void actionsSerializeWithTypeDiscriminator() {
		CardInstance heal = card(160, "dev-works-on-my-machine");
		BoardCharacter own = character(161, "dev-fullstack");
		Match before = matchWithSides(List.of(heal), List.of(own), List.of(), List.of(), List.of(), List.of());

		MatchView view = moveView(before, new Move.PlayCard(160, new com.example.itcardbrawl.game.Target.Character(161)));
		DocumentContext json = JsonPath.parse(JsonMapper.builder().build().writeValueAsString(view));

		List<String> types = json.read("$.actions[*].type");
		assertThat(types).containsExactly("PLAY", "EFFECT");
		Map<String, Object> play = json.read("$.actions[0]");
		assertThat(play).containsOnlyKeys("type", "side", "instanceId", "card", "durationMs");
		assertThat((Integer) json.read("$.actions[0].durationMs")).isEqualTo(1150);
		assertThat((Integer) json.read("$.actions[1].durationMs")).isEqualTo(1000);
		assertThat((Integer) json.read("$.fxMs")).isEqualTo(2150);
		Map<String, Object> face = json.read("$.actions[0].card");
		assertThat(face).containsOnlyKeys("cardId", "faction", "type", "name", "cost", "attack", "health", "ability", "text",
				"effects", "duration");
		Map<String, Object> effect = json.read("$.actions[1]");
		assertThat(effect).containsOnlyKeys("type", "side", "sourceInstanceId", "kind", "scope", "amount", "targets",
				"durationMs");
		Map<String, Object> hit = json.read("$.actions[1].targets[0]");
		assertThat(hit).containsOnlyKeys("instanceId", "side", "delta");
	}

	// Every row of the timing table, projected from one log: the actions carry the durations in log order.
	@Test
	void actionDurationsFollowTheTimingTable() {
		CardInstance sprint = card(200, "neu-sprint-planning"); // BUDGET_MAX SELF 1, RUSH OWN_BOARD; cost 3
		CardInstance forcePush = card(201, "dev-force-push"); // DAMAGE TARGET 3
		CardInstance bugReport = card(202, "tst-vague-bug-report"); // PLAYER_DAMAGE OPPONENT 4
		CardInstance trap = card(203, "tst-flaky-test"); // TRAP TARGET
		CardInstance heal = card(204, "dev-works-on-my-machine"); // HEAL TARGET 4
		CardInstance meeting = card(205, "neu-meeting"); // DAMAGE ALL_BOARDS 5
		CardInstance stackOverflow = card(206, "dev-stackoverflow"); // DRAW SELF 2
		CardInstance lead = card(207, "dev-tech-lead");
		BoardCharacter own = character(208, "dev-fullstack");
		BoardCharacter enemy = character(209, "tst-manual");
		CardInstance drawn = card(210, "dev-junior");
		Match base = matchWithSides(List.of(), List.of(own), List.of(enemy), List.of(), List.of(), List.of());
		List<MatchEvent> log = List.of(new MatchEvent.TurnStarted(Side.PLAYER, 1),
				// Budget: the turn-start growth raises current, BUDGET_MAX does not.
				new MatchEvent.BudgetChanged(Side.PLAYER, Side.PLAYER, 3, 4, 4),
				new MatchEvent.CardPlayed(Side.PLAYER, sprint),
				new MatchEvent.EffectApplied(Side.PLAYER, sprint, sprint.card().effects().get(0), null, null),
				new MatchEvent.BudgetChanged(Side.PLAYER, Side.PLAYER, 1, 1, 5),
				new MatchEvent.EffectApplied(Side.PLAYER, sprint, sprint.card().effects().get(1), null, null),
				new MatchEvent.EffectApplied(Side.PLAYER, forcePush, forcePush.card().effects().getFirst(),
						enemy.instance(), null),
				new MatchEvent.EffectApplied(Side.OPPONENT, bugReport, bugReport.card().effects().getFirst(), null,
						null),
				new MatchEvent.EffectApplied(Side.OPPONENT, trap, trap.card().effects().getFirst(), own.instance(), null),
				new MatchEvent.EffectApplied(Side.PLAYER, heal, heal.card().effects().getFirst(), own.instance(), null),
				new MatchEvent.EffectApplied(Side.PLAYER, meeting, meeting.card().effects().getFirst(), null, null),
				new MatchEvent.EffectApplied(Side.PLAYER, meeting,
						new com.example.itcardbrawl.game.Effect(com.example.itcardbrawl.game.EffectKind.HEAL,
								EffectScope.OWN_BOARD, 2),
						null, null),
				new MatchEvent.EffectApplied(Side.PLAYER, stackOverflow, stackOverflow.card().effects().getFirst(), null,
						null),
				new MatchEvent.AbilityTriggered(Side.PLAYER, lead, AbilityKeyword.ON_PLAY_DAMAGE, 4),
				new MatchEvent.Attacked(Side.PLAYER, own.instance(), enemy.instance(), 2, 2),
				new MatchEvent.CardDrawn(Side.OPPONENT, card(211, "tst-manual")),
				new MatchEvent.CardDrawn(Side.PLAYER, drawn),
				new MatchEvent.EventExpired(Side.OPPONENT, trap),
				new MatchEvent.EventExpired(Side.PLAYER, sprint),
				new MatchEvent.CharacterDefeated(Side.OPPONENT, enemy.instance()));
		Match match = withLog(base, log);

		MatchView view = MatchView.of(match, List.of(), 0, 0, 0,
				Side.PLAYER, Set.of(Side.PLAYER), CATALOG, formatter, Language.PL, List.of());

		assertThat(view.actions()).extracting(action -> action.getClass().getSimpleName(), ActionView::durationMs)
			.containsExactly(tuple("Budget", 500), // BUDGET with current up
					tuple("Play", 1150), // PLAY
					tuple("Effect", 0), // other EFFECT kinds (BUDGET_MAX)
					tuple("Budget", 0), // BUDGET otherwise
					tuple("Effect", 0), // other EFFECT kinds (RUSH)
					tuple("Effect", 750), // DAMAGE TARGET
					tuple("Effect", 750), // PLAYER_DAMAGE
					tuple("Effect", 850), // TRAP
					tuple("Effect", 1000), // HEAL TARGET
					tuple("Effect", 700), // DAMAGE area
					tuple("Effect", 700), // HEAL area
					tuple("Effect", 0), // other EFFECT kinds (DRAW)
					tuple("Ability", 750), // ABILITY
					tuple("Attack", 900), // ATTACK
					tuple("Draw", 600), // DRAW OPPONENT
					tuple("Draw", 0), // DRAW PLAYER
					tuple("Expired", 500), // EXPIRED trap
					tuple("Expired", 0), // EXPIRED otherwise
					tuple("Defeated", 0)); // DEFEATED
		assertThat(view.fxMs()).isEqualTo(view.actions().stream().mapToInt(ActionView::durationMs).sum())
			.isEqualTo(FxTimings.fragmentMs(log, 0, Side.PLAYER));
	}

	// The view's turn reports the card-play bonus on the player's turn only.
	@Test
	void turnCarriesTheBonusOnlyOnThePlayersTurn() {
		Match playerTurn = matchWithSides(List.of(), List.of(), List.of(), List.of(), List.of(), List.of());
		Match opponentTurn = new Match(ID, 3, Side.OPPONENT, playerTurn.player(), playerTurn.opponent(),
				Status.IN_PROGRESS, null, List.of());

		assertThat(MatchView.of(playerTurn, List.of(), 0, 0, 14,
				Side.PLAYER, Set.of(Side.PLAYER), CATALOG, formatter, Language.PL, List.of()).turn())
			.isEqualTo(new MatchView.TurnView(2, Side.PLAYER, 45, 14));
		assertThat(MatchView.of(opponentTurn, List.of(), 0, 0, 14,
				Side.PLAYER, Set.of(Side.PLAYER), CATALOG, formatter, Language.PL, List.of()).turn())
			.isEqualTo(new MatchView.TurnView(3, Side.OPPONENT, null, 0));
	}

	// A PvP viewer on side OPPONENT sees their own side as "player" and every side relative to themselves.
	@Test
	void viewerOnTheOpponentSideSeesTheMatchFromTheirSide() {
		Faction hostFaction = new Faction("host", new LocalizedText("Gospodarz", "Host"),
				new LocalizedText("Gospodarz", "Host"), true);
		BoardCharacter guestCharacter = character(320, "dev-tech-lead");
		MatchSide host = new MatchSide(hostFaction, List.of(), List.of(card(300, "tst-manual"), card(301, "tst-manual")),
				MatchRules.MAX_HP, MatchRules.BUDGET_CAP, MatchRules.BUDGET_CAP, List.of(), List.of(), List.of());
		MatchSide guest = side(List.of(card(310, "tst-edge-case")), List.of(guestCharacter), List.of());
		Match match = new Match(ID, 4, Side.OPPONENT, host, guest, Status.IN_PROGRESS, null,
				List.of(new MatchEvent.CardDrawn(Side.PLAYER, card(301, "tst-manual")),
						new MatchEvent.CardDrawn(Side.OPPONENT, card(310, "tst-edge-case")),
						new MatchEvent.TurnStarted(Side.OPPONENT, 4)));
		List<Move> legalMoves = new MatchEngine().legalMoves(match, Side.OPPONENT);

		MatchView view = MatchView.of(match, List.of(), 0, 0, 0, Side.OPPONENT, Set.of(Side.PLAYER, Side.OPPONENT),
				CATALOG, formatter, Language.PL, legalMoves);

		assertThat(view.player().faction().id()).isEqualTo("test");
		assertThat(view.player().hand()).extracting(MatchView.HandCardView::instanceId).containsExactly(310);
		assertThat(view.opponent().faction().id()).isEqualTo("host");
		assertThat(view.opponent().handCount()).isEqualTo(2);
		assertThat(view.player().board()).singleElement().satisfies(own -> {
			assertThat(own.canAttack()).as("własna postać widza może atakować").isTrue();
			assertThat(own.attackTargets()).contains(new MatchView.TargetView("PLAYER", null, Side.OPPONENT));
		});
		assertThat(view.turn()).isEqualTo(new MatchView.TurnView(4, Side.PLAYER,
				(int) MatchRules.TURN_LIMIT.toSeconds(), 0));
		assertThat(view.actions()).filteredOn(ActionView.Draw.class::isInstance)
			.as("dobór gospodarza ukryty, własny dobór widoczny")
			.containsExactly(new ActionView.Draw(Side.OPPONENT, null, FxTimings.OPPONENT_DRAW_MS),
					new ActionView.Draw(Side.PLAYER, 310, 0));
		assertThat(view.log()).extracting(MatchView.LogEntryView::side, MatchView.LogEntryView::text)
			.containsExactly(tuple(Side.OPPONENT, "Przeciwnik dobiera kartę"),
					tuple(Side.PLAYER, "Dobierasz: Przypadek brzegowy"),
					tuple(Side.PLAYER, "Twoja tura 4"));

		Match finished = new Match(ID, 4, Side.OPPONENT, host, guest, Status.FINISHED,
				new MatchResult(Side.OPPONENT, MatchResult.EndReason.HP_DEPLETED), List.of());
		MatchView finishedView = MatchView.of(finished, List.of(), 0, 0, 0, Side.OPPONENT,
				Set.of(Side.PLAYER, Side.OPPONENT), CATALOG, formatter, Language.PL, List.of());
		MatchView hostView = MatchView.of(finished, List.of(), 0, 0, 0, Side.PLAYER,
				Set.of(Side.PLAYER, Side.OPPONENT), CATALOG, formatter, Language.PL, List.of());

		assertThat(finishedView.result().winner()).as("zwycięzca względem widza").isEqualTo(Side.PLAYER);
		assertThat(hostView.result().winner()).isEqualTo(Side.OPPONENT);
		assertThat(hostView.turn().active()).isEqualTo(Side.OPPONENT);
	}

	// In PvP the other player's turn also carries the time limit, so the viewer can see their countdown.
	@Test
	void turnCarriesTheLimitOnEveryHumanTurn() {
		Match opponentTurn = new Match(ID, 3, Side.OPPONENT, side(List.of(), List.of(), List.of()),
				side(List.of(), List.of(), List.of()), Status.IN_PROGRESS, null, List.of());

		assertThat(MatchView.of(opponentTurn, List.of(), 0, 0, 7, Side.PLAYER, Set.of(Side.PLAYER, Side.OPPONENT),
				CATALOG, formatter, Language.PL, List.of()).turn())
			.isEqualTo(new MatchView.TurnView(3, Side.OPPONENT, (int) MatchRules.TURN_LIMIT.toSeconds(), 7));
	}

	// The view of the player's in-turn move: the actions start at the log size before the move.
	private MatchView moveView(Match before, Move move) {
		Match after = new MatchEngine().apply(before, Side.PLAYER, move);
		return MatchView.of(after, List.of(), 0, before.log().size(), 0,
				Side.PLAYER, Set.of(Side.PLAYER), CATALOG, formatter, Language.PL, List.of());
	}

	// A match whose log consists of consecutive TurnStarted entries (turn 1..logSize), sides without cards.
	private static Match match(int logSize) {
		MatchSide side = new MatchSide(FACTION, List.of(), List.of(), MatchRules.MAX_HP, 0, 0, List.of(), List.of(), List.of());
		List<MatchEvent> log = IntStream.rangeClosed(1, logSize)
			.<MatchEvent>mapToObj(turn -> new MatchEvent.TurnStarted(Side.PLAYER, turn))
			.toList();
		return new Match(ID, logSize, Side.PLAYER, side, side, Status.IN_PROGRESS, null, log);
	}

	private static MatchSide side(List<CardInstance> hand, List<BoardCharacter> board, List<ActiveEvent> activeEvents) {
		return new MatchSide(FACTION, List.of(), hand, MatchRules.MAX_HP, MatchRules.BUDGET_CAP, MatchRules.BUDGET_CAP, board, List.of(), activeEvents);
	}

	private static Match matchWithSides(List<CardInstance> hand, List<BoardCharacter> playerBoard,
			List<BoardCharacter> opponentBoard, List<ActiveEvent> playerEvents, List<ActiveEvent> opponentEvents,
			List<MatchEvent> log) {
		return new Match(ID, 2, Side.PLAYER, side(hand, playerBoard, playerEvents),
				side(List.of(), opponentBoard, opponentEvents), Status.IN_PROGRESS, null, log);
	}

	private static Match withLog(Match match, List<MatchEvent> log) {
		return new Match(match.id(), match.turnNumber(), match.activeSide(), match.player(), match.opponent(),
				match.status(), match.result(), log);
	}

	private static CardInstance card(int instanceId, String cardId) {
		return new CardInstance(instanceId, CATALOG.card(cardId).orElseThrow());
	}

	private static BoardCharacter character(int instanceId, String cardId) {
		return new BoardCharacter(card(instanceId, cardId), 0, false, false);
	}

	// The catalog starter deck of the faction.
	private static ChosenDeck starter(String factionId) {
		return ChosenDeck.starter(CATALOG, factionId);
	}

}
