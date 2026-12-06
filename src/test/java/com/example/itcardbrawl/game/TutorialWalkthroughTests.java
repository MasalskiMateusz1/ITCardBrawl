package com.example.itcardbrawl.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.SplittableRandom;
import java.util.stream.Stream;

import com.example.itcardbrawl.api.MatchLogFormatter;
import com.example.itcardbrawl.api.MatchView;
import com.example.itcardbrawl.api.MatchViewRenderer;
import com.example.itcardbrawl.api.TutorialView;
import com.example.itcardbrawl.game.Match.Side;
import com.example.itcardbrawl.game.Match.Status;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;

import tools.jackson.databind.json.JsonMapper;

/**
 * The whole tutorial through {@link MatchService} and the {@link MatchViewRenderer}, with a fixed clock: the player
 * always makes the first move the rendered view allows.
 */
class TutorialWalkthroughTests {

	private static final CardCatalog CATALOG = CardCatalogLoader.load(JsonMapper.builder().build(),
			new ClassPathResource(CardCatalogLoader.CATALOG_LOCATION));

	private static final String KEY = "github:uczen";

	private static final Participant.Human PLAYER = new Participant.Human(KEY, "Uczeń", null);

	private static final Participant.Human GUEST = new Participant.Human("google:gosc", "Gość", null);

	// Far past any deadline, replay included.
	private static final Duration PAST_DEADLINE = Duration.ofMinutes(10);

	private final MatchStore store = new MatchStore();

	private final MutableClock clock = new MutableClock(Instant.parse("2026-01-01T12:00:00Z"));

	private final MatchEngine engine = new MatchEngine();

	private final TutorialScript script = new TutorialScript(CATALOG, engine, new SplittableRandom(17));

	private final MatchService service = new MatchService(new MatchFactory(CATALOG, new SplittableRandom(11)), engine,
			new ComputerOpponent(engine, new PositionEvaluator(), new SplittableRandom(13)), script, store, clock);

	private final MatchViewRenderer renderer = new MatchViewRenderer(CATALOG, new MatchLogFormatter(), engine,
			new RematchService(service, store, CATALOG, clock, event -> {
			}), script);

	// The moves the view offers: every playable card with each of its targets, every attack with each target.
	private static List<Move> offered(MatchView view) {
		List<Move> moves = new ArrayList<>();
		for (MatchView.HandCardView card : view.player().hand()) {
			if (!card.playable()) {
				continue;
			}
			if (card.targets().isEmpty()) {
				moves.add(new Move.PlayCard(card.instanceId()));
			}
			for (MatchView.TargetView target : card.targets()) {
				moves.add(new Move.PlayCard(card.instanceId(), target.kind().equals("CHARACTER")
						? new Target.Character(target.instanceId()) : new Target.Player(target.side())));
			}
		}
		for (MatchView.BoardCharacterView character : view.player().board()) {
			if (!character.canAttack()) {
				continue;
			}
			for (MatchView.TargetView target : character.attackTargets()) {
				moves.add(new Move.Attack(character.instanceId(),
						target.kind().equals("CHARACTER") ? target.instanceId() : null));
			}
		}
		return moves;
	}

	private MatchView view(MatchOutcome outcome) {
		return renderer.render(outcome, Language.EN);
	}

	private MatchOutcome move(MatchOutcome outcome, Move move) {
		return service.move(KEY, outcome.match().id(), outcome.match().turnNumber(), move).orElseThrow();
	}

	private static int handCard(Match match, String cardId) {
		return match.player().hand().stream().filter(card -> card.card().id().equals(cardId)).findFirst()
			.orElseThrow().instanceId();
	}

	private static int boardCharacter(MatchSide side, String cardId) {
		return side.board().stream().filter(character -> character.instance().card().id().equals(cardId)).findFirst()
			.orElseThrow().instance().instanceId();
	}

	// The opponent's move reasons in a replay (the log fragment after the player's end of turn), as "REASON card".
	private static List<String> opponentReasons(MatchOutcome outcome) {
		List<MatchEvent> log = outcome.match().log();
		return log.subList(outcome.replayBaseLogSize(), log.size()).stream()
			.filter(MatchEvent.MoveExplained.class::isInstance).map(MatchEvent.MoveExplained.class::cast)
			.filter(reason -> reason.side() == Side.OPPONENT)
			.map(reason -> reason.reason() + (reason.card() == null ? "" : " " + reason.card().card().id())
					+ (reason.target() == null ? "" : " -> " + reason.target().card().id()))
			.toList();
	}

	private List<String> scripted(int round) {
		List<String> reasons = new ArrayList<>(script.opponentMoves(round).stream()
			.map(move -> move.reason() + " " + move.cardId()
					+ (move.targetCardId() == null ? "" : " -> " + move.targetCardId()))
			.toList());
		reasons.add(MoveReason.END_NO_GAIN.name());
		return reasons;
	}

	@Test
	void wholeLessonPlaysThroughEveryStepAndHandsOverToTheComputer() {
		MatchOutcome outcome = service.startTutorial(PLAYER);
		List<String> steps = new ArrayList<>();
		List<List<String>> opponentRounds = new ArrayList<>();
		Match handOver = null;
		for (int guard = 0; guard < 40; guard++) {
			MatchView view = view(outcome);
			TutorialView tutorial = view.tutorial();
			assertThat(tutorial).as("samouczek trwa do pożegnania").isNotNull();
			String step = tutorial.step();
			if (steps.isEmpty() || !steps.getLast().equals(step)) {
				steps.add(step);
			}
			List<Move> moves = offered(view);
			assertThat(Set.copyOf(moves)).as("widok oferuje dokładnie ruchy kroku %s", step)
				.isEqualTo(Set.copyOf(script.allowedMoves(outcome.match(), outcome.tutorial(),
						engine.legalMoves(outcome.match(), Side.PLAYER))));
			assertThat(!moves.isEmpty() || tutorial.endTurnAllowed()).as("krok %s ma dozwolony ruch", step).isTrue();
			if (step.equals(TutorialStep.FAREWELL.name())) {
				assertThat(tutorial.endTurnAllowed()).isTrue();
				assertThat(Set.copyOf(moves)).as("pożegnanie nie ogranicza ruchów")
					.isEqualTo(Set.copyOf(engine.legalMoves(outcome.match(), Side.PLAYER)));
				outcome = move(outcome, new Move.EndTurn());
				break;
			}
			if (!moves.isEmpty()) {
				assertThat(tutorial.endTurnAllowed()).as("krok %s nie pozwala kończyć tury", step).isFalse();
				outcome = move(outcome, moves.getFirst());
				continue;
			}
			int completed = outcome.tutorial().completedRounds();
			outcome = move(outcome, new Move.EndTurn());
			if (completed + 1 < script.rounds()) {
				opponentRounds.add(opponentReasons(outcome));
			}
			else {
				handOver = outcome.replay().getFirst();
			}
		}

		List<String> expectedSteps = new ArrayList<>();
		TutorialScript.ROUNDS.forEach(round -> round.steps().forEach(step -> expectedSteps.add(step.name())));
		expectedSteps.add(TutorialStep.FAREWELL.name());
		assertThat(steps).as("każdy krok po kolei, potem pożegnanie").isEqualTo(expectedSteps);

		assertThat(opponentRounds).as("żaden ruch przeciwnika ze scenariusza nie został pominięty")
			.containsExactly(scripted(1), scripted(2));

		assertThat(handOver).as("przekazanie zwykłemu komputerowi").isNotNull();
		assertThat(handOver.player().hp()).as("gracz kończy scenariusz z przewagą HP")
			.isGreaterThan(handOver.opponent().hp());
		assertCoverage(handOver.log());

		assertThat(outcome.match().status()).isEqualTo(Status.IN_PROGRESS);
		assertThat(outcome.tutorial().done()).as("koniec tury po pożegnaniu kończy samouczek").isTrue();
		assertThat(view(outcome).tutorial()).as("po pożegnaniu widok nie ma samouczka").isNull();
	}

	private static void assertCoverage(List<MatchEvent> log) {
		List<MatchEvent.CardPlayed> played = log.stream().filter(MatchEvent.CardPlayed.class::isInstance)
			.map(MatchEvent.CardPlayed.class::cast).filter(event -> event.side() == Side.PLAYER).toList();
		List<MatchEvent.EffectApplied> effects = log.stream().filter(MatchEvent.EffectApplied.class::isInstance)
			.map(MatchEvent.EffectApplied.class::cast).toList();
		List<MatchEvent.AbilityTriggered> abilities = log.stream()
			.filter(MatchEvent.AbilityTriggered.class::isInstance).map(MatchEvent.AbilityTriggered.class::cast)
			.toList();

		assertThat(played).as("gracz zagrywa postać z Szarżą").anyMatch(event -> event.card().card().ability() != null
				&& event.card().card().ability().keyword() == AbilityKeyword.RUSH);
		assertThat(abilities).as("gracz leczy się zagraniem postaci")
			.anyMatch(event -> event.side() == Side.PLAYER && event.keyword() == AbilityKeyword.HEAL);
		assertThat(effects).as("gracz zagrywa wydarzenie z celem")
			.anyMatch(event -> event.side() == Side.PLAYER && event.effect().scope() == EffectScope.TARGET
					&& event.targetCharacter() != null);
		assertThat(played).as("gracz zagrywa wydarzenie trwające kilka tur")
			.anyMatch(event -> event.card().card().type() == CardType.EVENT && event.card().card().duration() > 0);
		assertThat(effects).as("gracz zwiększa budżet")
			.anyMatch(event -> event.side() == Side.PLAYER && event.effect().kind() == EffectKind.BUDGET_GAIN);
		assertThat(log).as("gracz atakuje postać z Ochroną")
			.anyMatch(event -> event instanceof MatchEvent.Attacked attack && attack.side() == Side.PLAYER
					&& attack.target() != null && attack.target().card().ability() != null
					&& attack.target().card().ability().keyword() == AbilityKeyword.GUARD);
		assertThat(played).as("gracz wystawia własną Ochronę")
			.anyMatch(event -> event.card().card().ability() != null
					&& event.card().card().ability().keyword() == AbilityKeyword.GUARD);
		assertThat(abilities).as("przeciwnik pokazuje obrażenia przy zagraniu")
			.anyMatch(event -> event.side() == Side.OPPONENT && event.keyword() == AbilityKeyword.ON_PLAY_DAMAGE);
		assertThat(abilities).as("przeciwnik pokazuje Nadgodziny")
			.anyMatch(event -> event.side() == Side.OPPONENT && event.keyword() == AbilityKeyword.OVERTIME);
		assertThat(effects).as("przeciwnik pokazuje pułapkę")
			.anyMatch(event -> event.side() == Side.OPPONENT && event.effect().kind() == EffectKind.TRAP);
	}

	@Test
	void disallowedPlayAttackAndEndTurnAreRejected() {
		MatchOutcome outcome = service.startTutorial(PLAYER);
		Match match = outcome.match();
		List<Move> legal = engine.legalMoves(match, Side.PLAYER);
		Move coffee = new Move.PlayCard(handCard(match, "neu-coffee"));
		Move attack = new Move.Attack(boardCharacter(match.player(), "dev-fullstack"),
				boardCharacter(match.opponent(), "tst-manual"));
		assertThat(legal).as("oba ruchy są zgodne z zasadami").contains(coffee, attack);

		for (Move move : List.of(coffee, attack, new Move.EndTurn())) {
			assertThatThrownBy(() -> move(outcome, move)).as("ruch %s poza krokiem", move)
				.isInstanceOf(IllegalMoveException.class)
				.hasMessage("Ten ruch nie jest teraz dostępny w samouczku");
		}
		assertThat(store.findCurrent(KEY)).containsSame(match);
		assertThat(store.findByPlayer(KEY).orElseThrow().tutorial()).isEqualTo(TutorialProgress.start());
	}

	@Test
	void timedOutTurnMakesTheOpponentPassAndRepeatsTheStepUntilAbandoned() {
		MatchOutcome started = service.startTutorial(PLAYER);
		MatchOutcome outcome = move(started, new Move.PlayCard(handCard(started.match(), "dev-junior")));
		TutorialProgress midRound = outcome.tutorial();
		assertThat(script.step(midRound)).isEqualTo(TutorialStep.ATTACK_GUARD);

		for (int timeout = 1; timeout < MatchRules.ABANDON_AFTER_TIMEOUTS; timeout++) {
			clock.advance(PAST_DEADLINE);
			outcome = service.expire(outcome.match().id()).orElseThrow();

			assertThat(opponentReasons(outcome)).as("przeciwnik tylko kończy turę")
				.containsExactly(MoveReason.END_NO_GAIN.name());
			assertThat(outcome.match().log().subList(outcome.replayBaseLogSize(), outcome.match().log().size()))
				.as("przeciwnik niczego nie zagrywa ani nie atakuje")
				.noneMatch(event -> event.side() == Side.OPPONENT
						&& (event instanceof MatchEvent.CardPlayed || event instanceof MatchEvent.Attacked));
			assertThat(outcome.match().activeSide()).isEqualTo(Side.PLAYER);
			assertThat(outcome.tutorial()).as("ten sam krok wraca").isEqualTo(midRound);
			assertThat(view(outcome).tutorial().step()).isEqualTo(TutorialStep.ATTACK_GUARD.name());
		}

		clock.advance(PAST_DEADLINE);
		outcome = service.expire(outcome.match().id()).orElseThrow();

		assertThat(outcome.match().status()).isEqualTo(Status.FINISHED);
		assertThat(outcome.match().result())
			.isEqualTo(new MatchResult(Side.OPPONENT, MatchResult.EndReason.ABANDONED));
	}

	@Test
	void timeoutOnTheEndTurnStepCompletesTheRound() {
		MatchOutcome outcome = service.startTutorial(PLAYER);
		while (script.step(outcome.tutorial()) != TutorialStep.END_TURN) {
			outcome = move(outcome, offered(view(outcome)).getFirst());
		}

		clock.advance(PAST_DEADLINE);
		outcome = service.expire(outcome.match().id()).orElseThrow();

		assertThat(opponentReasons(outcome)).as("przeciwnik gra rundę ze scenariusza").isEqualTo(scripted(1));
		assertThat(outcome.tutorial().completedRounds()).isEqualTo(1);
		assertThat(script.step(outcome.tutorial())).isEqualTo(TutorialStep.OPPONENT_KEYWORDS);
	}

	@Test
	void stepWithoutAnAllowedMoveIsSkipped() {
		// Drifted board: no Full-stack, so after the Junior no character survives an attack on the Guard.
		Match staged = script.start();
		Match drifted = withPlayer(staged, staged.player().hand(), List.of());
		store.save(tutorialEntry(drifted));

		MatchOutcome outcome = move(service.current(KEY).orElseThrow(),
				new Move.PlayCard(handCard(drifted, "dev-junior")));

		assertThat(script.step(outcome.tutorial())).as("atak na Ochronę jest pominięty")
			.isEqualTo(TutorialStep.TARGETED_EVENT);
		assertThat(offered(view(outcome))).as("widok nigdy nie ma pustego kroku").isNotEmpty();
	}

	@Test
	void roundWithoutAnyAllowedMoveLeavesOnlyTheEndOfTheTurn() {
		// Drifted board: no Full-stack and no targeted event, so nothing of the round is possible after the Junior.
		Match staged = script.start();
		Match drifted = withPlayer(staged, staged.player().hand().stream()
			.filter(card -> !card.card().id().equals("dev-force-push")).toList(), List.of());
		store.save(tutorialEntry(drifted));

		MatchOutcome outcome = move(service.current(KEY).orElseThrow(),
				new Move.PlayCard(handCard(drifted, "dev-junior")));

		assertThat(script.step(outcome.tutorial())).isEqualTo(TutorialStep.END_TURN);
		TutorialView tutorial = view(outcome).tutorial();
		assertThat(tutorial.step()).isEqualTo(TutorialStep.END_TURN.name());
		assertThat(tutorial.endTurnAllowed()).as("koniec tury jest zawsze osiągalny").isTrue();
		assertThat(tutorial.highlights()).extracting(TutorialView.HighlightView::kind).contains("END_TURN");
	}

	@Test
	void tutorialIsNullForComputerAndPvpViews() {
		MatchOutcome computer = service.start(PLAYER, "developers");
		assertThat(view(computer).tutorial()).as("partia z komputerem").isNull();

		MatchOutcome pvp = service.startPvp(PLAYER, "developers", GUEST, "testers");
		assertThat(view(pvp).tutorial()).as("partia PvP").isNull();
		assertThat(view(pvp.seenBy(Side.PLAYER)).tutorial()).isNull();
	}

	@Test
	void highlightsNeverReferToTheOpponentsHandOrDeck() {
		MatchOutcome outcome = service.startTutorial(PLAYER);
		for (int i = 0; i < 4; i++) {
			Match match = outcome.match();
			Set<Integer> hidden = new HashSet<>();
			Stream.concat(match.opponent().hand().stream(), match.opponent().deck().stream())
				.forEach(card -> hidden.add(card.instanceId()));
			TutorialView tutorial = view(outcome).tutorial();
			assertThat(tutorial.highlights()).as("wyróżnienia kroku %s", tutorial.step())
				.isNotEmpty()
				.allSatisfy(highlight -> assertThat(highlight.instanceId()).isNotIn(hidden));
			outcome = move(outcome, offered(view(outcome)).getFirst());
		}
	}

	private static Match withPlayer(Match match, List<CardInstance> hand, List<BoardCharacter> board) {
		MatchSide side = match.player();
		MatchSide player = new MatchSide(side.faction(), side.deck(), hand, side.hp(), side.budgetCurrent(),
				side.budgetMax(), board, side.graveyard(), side.activeEvents());
		return new Match(match.id(), match.turnNumber(), match.activeSide(), player, match.opponent(), match.status(),
				match.result(), match.log());
	}

	private MatchStore.Entry tutorialEntry(Match match) {
		return MatchStore.Entry.tutorial(match, PLAYER, clock.instant().plus(MatchRules.TURN_LIMIT));
	}

}
