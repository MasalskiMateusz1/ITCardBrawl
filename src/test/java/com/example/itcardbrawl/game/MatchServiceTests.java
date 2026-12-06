package com.example.itcardbrawl.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.SplittableRandom;
import java.util.UUID;
import java.util.random.RandomGenerator;

import com.example.itcardbrawl.game.Match.Side;
import com.example.itcardbrawl.game.Match.Status;
import com.example.itcardbrawl.game.MatchEvent.TurnEnded;
import com.example.itcardbrawl.game.MatchEvent.TurnStarted;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;

import tools.jackson.databind.json.JsonMapper;

class MatchServiceTests {

	private static final CardCatalog CATALOG = CardCatalogLoader.load(JsonMapper.builder().build(),
			new ClassPathResource(CardCatalogLoader.CATALOG_LOCATION));

	private static final String KEY = "github:gracz";

	private static final Instant NOW = Instant.parse("2026-01-01T12:00:00Z");

	private final MatchStore store = new MatchStore();

	private final MutableClock clock = new MutableClock(NOW);

	// Shuffling from the seed, while the choice of who starts (nextBoolean) is fixed by the test.
	private static RandomGenerator random(long seed, boolean playerStarts) {
		SplittableRandom delegate = new SplittableRandom(seed);
		return new RandomGenerator() {
			@Override
			public long nextLong() {
				return delegate.nextLong();
			}

			@Override
			public boolean nextBoolean() {
				return playerStarts;
			}
		};
	}

	private MatchService service(boolean playerStarts) {
		MatchEngine engine = new MatchEngine();
		return new MatchService(new MatchFactory(CATALOG, random(11, playerStarts)), engine,
				new ComputerOpponent(engine, new PositionEvaluator(), new SplittableRandom(13)),
				new TutorialScript(CATALOG, new MatchEngine(), new SplittableRandom(17)), store, clock);
	}

	@Test
	void startWithComputerFirstPlaysItsTurn() {
		Match match = service(false).start(KEY, starter("developers")).match();

		assertThat(match.status()).isEqualTo(Status.IN_PROGRESS);
		assertThat(match.activeSide()).isEqualTo(Side.PLAYER);
		assertThat(match.turnNumber()).isEqualTo(2);
		assertThat(match.log()).contains(new TurnEnded(Side.OPPONENT), new TurnStarted(Side.PLAYER, 2));
		assertThat(store.findCurrent(KEY)).containsSame(match);
	}

	@Test
	void startWithPlayerFirstLeavesTurnOne() {
		Match match = service(true).start(KEY, starter("developers")).match();

		assertThat(match.activeSide()).isEqualTo(Side.PLAYER);
		assertThat(match.turnNumber()).isEqualTo(1);
		assertThat(store.findCurrent(KEY)).containsSame(match);
	}

	@Test
	void staleTurnIsRejectedWithoutChangingState() {
		MatchService service = service(true);
		Match match = service.start(KEY, starter("developers")).match();

		assertThatThrownBy(() -> service.move(KEY, match.id(), match.turnNumber() + 1, new Move.EndTurn()))
			.isInstanceOf(StaleMoveException.class);

		assertThat(service.current(KEY).map(MatchOutcome::match)).containsSame(match);
	}

	@Test
	void foreignMatchIdIsRejectedWithoutChangingState() {
		MatchService service = service(true);
		Match match = service.start(KEY, starter("developers")).match();

		assertThatThrownBy(() -> service.move(KEY, UUID.randomUUID(), match.turnNumber(), new Move.EndTurn()))
			.isInstanceOf(StaleMoveException.class);

		assertThat(service.current(KEY).map(MatchOutcome::match)).containsSame(match);
	}

	@Test
	void illegalMoveIsRejectedWithoutChangingState() {
		MatchService service = service(true);
		Match match = service.start(KEY, starter("developers")).match();

		assertThatThrownBy(() -> service.move(KEY, match.id(), match.turnNumber(), new Move.PlayCard(-1)))
			.isInstanceOf(IllegalMoveException.class);

		assertThat(service.current(KEY).map(MatchOutcome::match)).containsSame(match);
	}

	@Test
	void endTurnRunsComputerTurn() {
		MatchService service = service(true);
		Match match = service.start(KEY, starter("developers")).match();

		Match after = service.move(KEY, match.id(), 1, new Move.EndTurn()).orElseThrow().match();

		assertThat(after.status()).isEqualTo(Status.IN_PROGRESS);
		assertThat(after.activeSide()).isEqualTo(Side.PLAYER);
		assertThat(after.turnNumber()).isEqualTo(3);
		assertThat(after.log()).contains(new TurnEnded(Side.PLAYER), new TurnStarted(Side.OPPONENT, 2),
				new TurnEnded(Side.OPPONENT), new TurnStarted(Side.PLAYER, 3));
		assertThat(service.current(KEY).map(MatchOutcome::match)).containsSame(after);
	}

	@Test
	void doubleEndTurnWithSameTurnIsStaleTheSecondTime() {
		MatchService service = service(true);
		Match match = service.start(KEY, starter("developers")).match();
		Match afterFirst = service.move(KEY, match.id(), 1, new Move.EndTurn()).orElseThrow().match();

		assertThatThrownBy(() -> service.move(KEY, match.id(), 1, new Move.EndTurn()))
			.isInstanceOf(StaleMoveException.class);

		assertThat(service.current(KEY).map(MatchOutcome::match)).containsSame(afterFirst);
	}

	@Test
	void startWithComputerFirstReturnsReplayFromStartingState() {
		MatchOutcome outcome = service(false).start(KEY, starter("developers"));

		assertThat(outcome.replay()).hasSizeGreaterThanOrEqualTo(2);
		Match first = outcome.replay().getFirst();
		assertThat(first.turnNumber()).isEqualTo(1);
		assertThat(first.activeSide()).isEqualTo(Side.OPPONENT);
		assertThat(outcome.replay().getLast()).isSameAs(outcome.match());
	}

	@Test
	void startWithPlayerFirstHasEmptyReplay() {
		assertThat(service(true).start(KEY, starter("developers")).replay()).isEmpty();
	}

	@Test
	void endTurnReplayStartsAfterPlayerEndsTurnAndEndsWithFinalState() {
		MatchService service = service(true);
		Match match = service.start(KEY, starter("developers")).match();

		MatchOutcome outcome = service.move(KEY, match.id(), 1, new Move.EndTurn()).orElseThrow();

		assertThat(outcome.replay()).hasSizeGreaterThanOrEqualTo(2);
		Match first = outcome.replay().getFirst();
		assertThat(first.activeSide()).isEqualTo(Side.OPPONENT);
		assertThat(first.turnNumber()).isEqualTo(2);
		assertThat(first.log()).contains(new TurnEnded(Side.PLAYER), new TurnStarted(Side.OPPONENT, 2))
			.doesNotContain(new TurnEnded(Side.OPPONENT));
		assertThat(outcome.replay().getLast()).isSameAs(outcome.match());
		assertThat(service.current(KEY).map(MatchOutcome::match)).containsSame(outcome.match());
	}

	@Test
	void playCardHasEmptyReplay() {
		MatchService service = service(true);
		Match match = service.start(KEY, starter("developers")).match();
		// The budget grows every turn - we end turns until the player can play a card.
		while (playCard(match) == null) {
			assertThat(match.status()).isEqualTo(Status.IN_PROGRESS);
			match = service.move(KEY, match.id(), match.turnNumber(), new Move.EndTurn()).orElseThrow().match();
		}
		Move.PlayCard play = playCard(match);

		MatchOutcome outcome = service.move(KEY, match.id(), match.turnNumber(), play).orElseThrow();

		assertThat(outcome.replay()).isEmpty();
		assertThat(outcome.match().player().hand()).extracting(CardInstance::instanceId)
			.doesNotContain(play.instanceId());
	}

	private static Move.PlayCard playCard(Match match) {
		return new MatchEngine().legalMoves(match, Side.PLAYER).stream()
			.filter(Move.PlayCard.class::isInstance)
			.map(Move.PlayCard.class::cast)
			.findFirst()
			.orElse(null);
	}

	@Test
	void moveWithoutMatchIsEmpty() {
		assertThat(service(true).move(KEY, UUID.randomUUID(), 1, new Move.EndTurn())).isEmpty();
	}

	// --- Turn time limit ---

	// The replay shown before the player's turn: Σ step fxMs (each at least REPLAY_STEP), the last step included.
	private static long replayMs(MatchOutcome outcome) {
		List<Match> replay = outcome.replay();
		long sum = 0;
		for (int i = 0; i < replay.size(); i++) {
			int base = i == 0 ? outcome.replayBaseLogSize() : replay.get(i - 1).log().size();
			int stepMs = FxTimings.stepMs(replay.get(i), base, Side.PLAYER);
			assertThat(stepMs).isGreaterThanOrEqualTo((int) MatchRules.REPLAY_STEP.toMillis());
			sum += stepMs;
		}
		return sum;
	}

	private static Instant deadlineAfter(Instant now, long replayMs) {
		return now.plusMillis(replayMs).plus(MatchRules.TURN_LIMIT).plus(MatchRules.TURN_GRACE);
	}

	private static Instant deadlineAfter(int replayMs) {
		return deadlineAfter(NOW, replayMs);
	}

	@Test
	void startWithPlayerFirstSetsDeadlineWithoutReplay() {
		MatchOutcome outcome = service(true).start(KEY, starter("developers"));

		assertThat(outcome.turnDeadline()).isEqualTo(deadlineAfter(0));
		assertThat(store.findByPlayer(KEY).orElseThrow().turnDeadline()).isEqualTo(deadlineAfter(0));
		assertThat(outcome.bonusSeconds()).isZero();
	}

	@Test
	void deadlineAccountsForReplaySteps() {
		MatchOutcome started = service(false).start(KEY, starter("developers"));

		assertThat(started.replay()).hasSizeGreaterThanOrEqualTo(2);
		assertThat(started.turnDeadline()).isEqualTo(deadlineAfter(NOW, replayMs(started)));

		MatchService service = service(true);
		Match match = service.start(KEY, starter("developers")).match();
		MatchOutcome ended = service.move(KEY, match.id(), 1, new Move.EndTurn()).orElseThrow();
		assertThat(ended.turnDeadline()).isEqualTo(deadlineAfter(NOW, replayMs(ended)));
	}

	// --- Card-play bonus ---

	private static final int HOTFIX = 1000; // dev-friday-hotfix: cost 4, an ATTACK modifier with no FX or draws

	private static final int READY_CHARACTER = 1100;

	// The player's turn 1 with a known hand, board and budget in place of the dealt ones.
	private Match seed(MatchService service, int hotfixes) {
		Match started = service.start(KEY, starter("developers")).match();
		List<CardInstance> hand = java.util.stream.IntStream.range(0, hotfixes)
			.mapToObj(i -> new CardInstance(HOTFIX + i, CATALOG.card("dev-friday-hotfix").orElseThrow()))
			.toList();
		MatchSide p = started.player();
		MatchSide player = new MatchSide(p.faction(), p.deck(), hand, p.hp(), 4 * hotfixes, MatchRules.BUDGET_CAP,
				List.of(new BoardCharacter(new CardInstance(READY_CHARACTER, CATALOG.card("dev-fullstack").orElseThrow()),
						0, false, false)),
				p.graveyard(), List.of());
		Match seeded = new Match(started.id(), started.turnNumber(), started.activeSide(), player, started.opponent(),
				started.status(), started.result(), started.log());
		store.updateByPlayer(KEY, entry -> entry.withMatch(seeded));
		return seeded;
	}

	private MatchOutcome playHotfix(MatchService service, Match match, int index) {
		return service.move(KEY, match.id(), match.turnNumber(), new Move.PlayCard(HOTFIX + index)).orElseThrow();
	}

	@Test
	void cardPlayAddsTheBonusToTheDeadline() {
		MatchService service = service(true);
		Match match = seed(service, 1);

		MatchOutcome outcome = playHotfix(service, match, 0);

		assertThat(outcome.turnDeadline()).isEqualTo(deadlineAfter(0).plus(MatchRules.CARD_PLAY_BONUS));
		assertThat(outcome.bonusSeconds()).isEqualTo(7);
		MatchStore.Entry stored = store.findByPlayer(KEY).orElseThrow();
		assertThat(stored.turnDeadline()).isEqualTo(outcome.turnDeadline());
		assertThat(stored.bonusSeconds()).isEqualTo(7);
	}

	@Test
	void attackAddsNoBonus() {
		MatchService service = service(true);
		Match match = seed(service, 0);
		Instant deadline = store.findByPlayer(KEY).orElseThrow().turnDeadline();

		MatchOutcome outcome = service.move(KEY, match.id(), match.turnNumber(), new Move.Attack(READY_CHARACTER, null))
			.orElseThrow();

		assertThat(outcome.match().opponent().hp()).isLessThan(MatchRules.MAX_HP);
		assertThat(outcome.turnDeadline()).isEqualTo(deadline);
		assertThat(outcome.bonusSeconds()).isZero();
	}

	@Test
	void endTurnAddsNoBonus() {
		MatchService service = service(true);
		Match match = service.start(KEY, starter("developers")).match();

		MatchOutcome outcome = service.move(KEY, match.id(), 1, new Move.EndTurn()).orElseThrow();

		assertThat(outcome.bonusSeconds()).isZero();
		assertThat(outcome.turnDeadline()).isEqualTo(deadlineAfter(NOW, replayMs(outcome)));
	}

	// The playable turn stops at TURN_CAP: 7 plays give 42 s, the 8th the last 3 s, the 9th nothing.
	@Test
	void bonusStopsAtTheTurnCap() {
		MatchService service = service(true);
		Match match = seed(service, 9);
		int[] expected = { 7, 14, 21, 28, 35, 42, 45, 45, 45 };

		for (int i = 0; i < 9; i++) {
			MatchOutcome outcome = playHotfix(service, match, i);
			match = outcome.match();

			assertThat(outcome.bonusSeconds()).as("zagranie %d", i + 1).isEqualTo(expected[i]);
			assertThat(outcome.turnDeadline()).as("zagranie %d", i + 1)
				.isEqualTo(deadlineAfter(0).plusSeconds(expected[i]));
		}
		assertThat(MatchRules.TURN_LIMIT.plusSeconds(expected[8])).isEqualTo(MatchRules.TURN_CAP);
	}

	@Test
	void newTurnResetsTheBonus() {
		MatchService service = service(true);
		Match match = seed(service, 1);
		match = playHotfix(service, match, 0).match();
		clock.advance(Duration.ofSeconds(20));

		MatchOutcome ended = service.move(KEY, match.id(), match.turnNumber(), new Move.EndTurn()).orElseThrow();

		assertThat(ended.match().status()).isEqualTo(Status.IN_PROGRESS);
		assertThat(ended.match().activeSide()).isEqualTo(Side.PLAYER);
		assertThat(ended.bonusSeconds()).isZero();
		assertThat(store.findByPlayer(KEY).orElseThrow().bonusSeconds()).isZero();
		assertThat(ended.turnDeadline()).isEqualTo(deadlineAfter(clock.instant(), replayMs(ended)));
	}

	@Test
	void currentBeforeDeadlineChangesNothing() {
		MatchService service = service(true);
		Match match = service.start(KEY, starter("developers")).match();
		clock.advance(MatchRules.TURN_LIMIT.plus(MatchRules.TURN_GRACE));

		MatchOutcome outcome = service.current(KEY).orElseThrow();

		assertThat(outcome.match()).isSameAs(match);
		assertThat(outcome.replay()).isEmpty();
		assertThat(outcome.turnDeadline()).isEqualTo(deadlineAfter(0));
	}

	@Test
	void currentAfterDeadlineEndsThePlayerTurnWithComputerTurn() {
		MatchService service = service(true);
		service.start(KEY, starter("developers"));
		clock.advance(MatchRules.TURN_LIMIT.plus(MatchRules.TURN_GRACE).plusMillis(1));

		MatchOutcome outcome = service.current(KEY).orElseThrow();

		Match after = outcome.match();
		assertThat(after.turnNumber()).isEqualTo(3);
		assertThat(after.activeSide()).isEqualTo(Side.PLAYER);
		assertThat(after.log()).contains(new TurnEnded(Side.PLAYER), new TurnStarted(Side.OPPONENT, 2),
				new TurnEnded(Side.OPPONENT), new TurnStarted(Side.PLAYER, 3));
		assertThat(outcome.replay()).hasSizeGreaterThanOrEqualTo(2);
		assertThat(outcome.replay().getLast()).isSameAs(after);
		assertThat(outcome.turnDeadline()).isEqualTo(deadlineAfter(clock.instant(), replayMs(outcome)));
		assertThat(store.findCurrent(KEY)).containsSame(after);

		// A second read within the new deadline has nothing more to replay.
		assertThat(service.current(KEY).orElseThrow().replay()).isEmpty();
	}

	@Test
	void moveAfterDeadlineEndsTheTurnAndIsStale() {
		MatchService service = service(true);
		Match match = service.start(KEY, starter("developers")).match();
		clock.advance(Duration.ofMinutes(5));

		assertThatThrownBy(() -> service.move(KEY, match.id(), 1, new Move.EndTurn()))
			.isInstanceOf(StaleMoveException.class);

		Match stored = store.findCurrent(KEY).orElseThrow();
		assertThat(stored.turnNumber()).isEqualTo(3);
		assertThat(stored.activeSide()).isEqualTo(Side.PLAYER);
		assertThat(stored.log()).containsOnlyOnce(new TurnEnded(Side.PLAYER));
	}

	@Test
	void currentReplaysTheComputerTurnOnceAfterAMoveRejectedPastTheDeadline() {
		MatchService service = service(true);
		Match match = service.start(KEY, starter("developers")).match();
		clock.advance(Duration.ofMinutes(5));
		assertThatThrownBy(() -> service.move(KEY, match.id(), 1, new Move.EndTurn()))
			.isInstanceOf(StaleMoveException.class);

		MatchOutcome first = service.current(KEY).orElseThrow();
		assertThat(first.replay()).hasSizeGreaterThan(1);
		assertThat(first.replay().getFirst().activeSide()).isEqualTo(Side.OPPONENT);
		assertThat(first.replay().getLast()).isEqualTo(first.match());
		assertThat(first.match().turnNumber()).isEqualTo(3);

		MatchOutcome second = service.current(KEY).orElseThrow();
		assertThat(second.replay()).isEmpty();
		assertThat(second.match()).isEqualTo(first.match());
	}

	@Test
	void finishedMatchHasNoDeadline() {
		MatchService service = service(true);
		Match match = service.start(KEY, starter("developers")).match();
		store.updateByPlayer(KEY, entry -> entry.withMatch(new Match(match.id(), match.turnNumber(), match.activeSide(),
				match.player(), match.opponent(), Status.FINISHED, new MatchResult(Side.PLAYER,
						MatchResult.EndReason.HP_DEPLETED), match.log())));
		clock.advance(Duration.ofMinutes(5));

		Match current = service.current(KEY).orElseThrow().match();

		assertThat(current.status()).isEqualTo(Status.FINISHED);
		assertThat(current.turnNumber()).isEqualTo(1);
	}

	@Test
	void currentExactlyAtTheDeadlineChangesNothingAndOneMillisecondLaterEndsTheTurn() {
		MatchService service = service(true);
		Match match = service.start(KEY, starter("developers")).match();
		MatchStore.Entry started = store.find(match.id()).orElseThrow();
		clock.advance(Duration.between(clock.instant(), started.turnDeadline()));

		MatchOutcome atDeadline = service.current(KEY).orElseThrow();

		assertThat(atDeadline.match()).as("w chwili terminu tura jeszcze trwa").isSameAs(match);
		assertThat(atDeadline.version()).isEqualTo(started.version());
		assertThat(store.find(match.id()).orElseThrow().version()).isEqualTo(started.version());

		clock.advance(Duration.ofMillis(1));
		MatchOutcome after = service.current(KEY).orElseThrow();

		assertThat(after.match().turnNumber()).as("milisekundę po terminie tura się kończy")
			.isGreaterThan(match.turnNumber());
		assertThat(after.match().log()).contains(new TurnEnded(Side.PLAYER));
		assertThat(after.version()).isGreaterThan(started.version());
	}

	@Test
	void threeTimeoutsInARowAbandonAComputerMatch() {
		MatchService service = service(true);
		Match match = service.start(KEY, starter("developers")).match();

		for (int timeout = 1; timeout <= 2; timeout++) {
			Match before = store.find(match.id()).orElseThrow().match();
			advancePastTheStoredDeadline(match.id());
			MatchOutcome ended = service.expire(match.id()).orElseThrow();
			assertThat(ended.match().status()).as("przekroczenie %d", timeout).isEqualTo(Status.IN_PROGRESS);
			assertThat(ended.match().activeSide()).as("po turze komputera znów gracz").isEqualTo(Side.PLAYER);
			assertThat(ended.match().turnNumber()).isEqualTo(before.turnNumber() + 2);
			assertThat(ended.replay()).as("tura komputera do odtworzenia").isNotEmpty();
		}
		Match before = store.find(match.id()).orElseThrow().match();
		advancePastTheStoredDeadline(match.id());

		MatchOutcome abandoned = service.expire(match.id()).orElseThrow();

		assertThat(abandoned.match().status()).isEqualTo(Status.FINISHED);
		assertThat(abandoned.match().result())
			.isEqualTo(new MatchResult(Side.OPPONENT, MatchResult.EndReason.ABANDONED));
		assertThat(abandoned.match().turnNumber()).as("komputer już nie gra").isEqualTo(before.turnNumber());
		assertThat(abandoned.replay()).as("bez tury komputera po porzuceniu").isEmpty();
		assertThat(abandoned.turnDeadline()).isNull();
		assertThat(store.find(match.id()).orElseThrow().turnDeadline()).isNull();
		assertThat(abandoned.match().log().getLast()).isEqualTo(new MatchEvent.MatchEnded(Side.PLAYER,
				new MatchResult(Side.OPPONENT, MatchResult.EndReason.ABANDONED)));
	}

	// Just past the stored deadline of the match's current turn.
	private void advancePastTheStoredDeadline(UUID matchId) {
		Instant deadline = store.find(matchId).orElseThrow().turnDeadline();
		clock.advance(Duration.between(clock.instant(), deadline).plusMillis(1));
	}

	// The player's turn 1 with an OVERTIME character on the board and the opponent at 1 HP.
	private Match seedOvertimeKill(MatchService service) {
		Match started = service.start(KEY, starter("developers")).match();
		MatchSide p = started.player();
		MatchSide o = started.opponent();
		MatchSide player = new MatchSide(p.faction(), p.deck(), p.hand(), p.hp(), p.budgetCurrent(), p.budgetMax(),
				List.of(new BoardCharacter(new CardInstance(READY_CHARACTER, CATALOG.card("neu-devops").orElseThrow()),
						0, false, false)),
				p.graveyard(), p.activeEvents());
		MatchSide opponent = new MatchSide(o.faction(), o.deck(), o.hand(), 1, o.budgetCurrent(), o.budgetMax(),
				o.board(), o.graveyard(), o.activeEvents());
		Match seeded = new Match(started.id(), started.turnNumber(), started.activeSide(), player, opponent,
				started.status(), started.result(), started.log());
		store.updateByPlayer(KEY, entry -> entry.withMatch(seeded));
		return seeded;
	}

	@Test
	void endTurnFinishingTheMatchCarriesTheEndOfTurnFragmentAsTheMove() {
		MatchService service = service(true);
		Match match = seedOvertimeKill(service);

		MatchOutcome outcome = service.move(KEY, match.id(), match.turnNumber(), new Move.EndTurn()).orElseThrow();

		assertThat(outcome.match().status()).isEqualTo(Status.FINISHED);
		assertThat(outcome.replay()).isEmpty();
		assertThat(outcome.turnDeadline()).isNull();
		assertThat(outcome.moveBaseLogSize()).isEqualTo(match.log().size());
		assertThat(outcome.match().log().subList(outcome.moveBaseLogSize(), outcome.match().log().size()))
			.contains(new MatchEvent.AbilityTriggered(Side.PLAYER, match.player().board().getFirst().instance(),
					AbilityKeyword.OVERTIME, 1));
		assertThat(FxTimings.fragmentMs(outcome.match().log(), outcome.moveBaseLogSize(), Side.PLAYER)).isPositive();
	}

	@Test
	void currentAfterDeadlineFinishingTheMatchCarriesTheEndOfTurnFragment() {
		MatchService service = service(true);
		Match match = seedOvertimeKill(service);
		clock.advance(Duration.ofMinutes(10));

		MatchOutcome outcome = service.current(KEY).orElseThrow();

		assertThat(outcome.match().status()).isEqualTo(Status.FINISHED);
		assertThat(outcome.replay()).isEmpty();
		assertThat(outcome.turnDeadline()).isNull();
		assertThat(outcome.moveBaseLogSize()).isEqualTo(match.log().size());
		assertThat(FxTimings.fragmentMs(outcome.match().log(), outcome.moveBaseLogSize(), Side.PLAYER)).isPositive();
		// A later read carries no move.
		MatchOutcome again = service.current(KEY).orElseThrow();
		assertThat(again.moveBaseLogSize()).isEqualTo(again.match().log().size());
	}

	@Test
	void currentAfterAMoveRejectedPastTheDeadlineFinishingTheMatchCarriesTheEndOfTurnFragmentOnce() {
		MatchService service = service(true);
		Match match = seedOvertimeKill(service);
		clock.advance(Duration.ofMinutes(10));
		assertThatThrownBy(() -> service.move(KEY, match.id(), match.turnNumber(), new Move.EndTurn()))
			.isInstanceOf(StaleMoveException.class);

		MatchOutcome outcome = service.current(KEY).orElseThrow();

		assertThat(outcome.match().status()).isEqualTo(Status.FINISHED);
		assertThat(outcome.replay()).isEmpty();
		assertThat(outcome.turnDeadline()).isNull();
		assertThat(outcome.moveBaseLogSize()).isEqualTo(match.log().size());
		assertThat(outcome.match().log().subList(outcome.moveBaseLogSize(), outcome.match().log().size()))
			.contains(new MatchEvent.AbilityTriggered(Side.PLAYER, match.player().board().getFirst().instance(),
					AbilityKeyword.OVERTIME, 1));
		assertThat(FxTimings.fragmentMs(outcome.match().log(), outcome.moveBaseLogSize(), Side.PLAYER)).isPositive();
		// A later read carries no move.
		MatchOutcome again = service.current(KEY).orElseThrow();
		assertThat(again.moveBaseLogSize()).isEqualTo(again.match().log().size());
	}

	// --- Membership: the caller acts as their own side ---

	private static final String GUEST = "google:gosc";

	// A two-player match with the host on PLAYER and the guest on OPPONENT, the host to move.
	private Match savePvp() {
		Match match = new MatchFactory(CATALOG, random(11, true)).create(starter("developers"));
		store.save(MatchStore.Entry.of(match, MatchMode.PVP,
				java.util.Map.of(Side.PLAYER, new Participant.Human(KEY, null, null), Side.OPPONENT,
						new Participant.Human(GUEST, null, null)),
				deadlineAfter(0)));
		return match;
	}

	@Test
	void eachPlayerActsAsTheirOwnSideWithoutTheComputer() {
		MatchService service = service(true);
		Match match = savePvp();

		assertThat(service.sideIn(match.id(), GUEST)).contains(Side.OPPONENT);
		assertThatThrownBy(() -> service.move(GUEST, match.id(), 1, new Move.EndTurn()))
			.as("gość nie może zakończyć tury gospodarza").isInstanceOf(IllegalMoveException.class);

		MatchOutcome hostEnded = service.move(KEY, match.id(), 1, new Move.EndTurn()).orElseThrow();

		assertThat(hostEnded.viewer()).isEqualTo(Side.PLAYER);
		assertThat(hostEnded.replay()).as("bez tury komputera").isEmpty();
		assertThat(hostEnded.match().activeSide()).isEqualTo(Side.OPPONENT);
		assertThat(hostEnded.moveBaseLogSize()).as("koniec tury jako fragment ruchu").isEqualTo(match.log().size());
		int guestFxMs = FxTimings.fragmentMs(hostEnded.match().log(), match.log().size(), Side.OPPONENT);
		assertThat(guestFxMs).as("wzrost budżetu drugiego gracza jest animowany").isPositive();
		assertThat(hostEnded.turnDeadline()).as("limit tury drugiego gracza po animacji końca tury")
			.isEqualTo(deadlineAfter(guestFxMs));

		MatchOutcome guestView = service.current(GUEST).orElseThrow();
		assertThat(guestView.viewer()).isEqualTo(Side.OPPONENT);
		assertThat(guestView.humanSides()).containsExactlyInAnyOrder(Side.PLAYER, Side.OPPONENT);

		MatchOutcome guestEnded = service.move(GUEST, match.id(), 2, new Move.EndTurn()).orElseThrow();
		assertThat(guestEnded.match().activeSide()).isEqualTo(Side.PLAYER);
		assertThat(guestEnded.match().turnNumber()).isEqualTo(3);
		assertThat(store.findCurrent(KEY)).containsSame(guestEnded.match());
	}

	// The host's turn 1 of a PvP match with an OVERTIME character on the host's board (the guest keeps full HP).
	private Match seedPvpOvertime() {
		Match match = savePvp();
		MatchSide p = match.player();
		Match seeded = new Match(match.id(), match.turnNumber(), match.activeSide(),
				new MatchSide(p.faction(), p.deck(), p.hand(), p.hp(), p.budgetCurrent(), p.budgetMax(),
						List.of(new BoardCharacter(
								new CardInstance(READY_CHARACTER, CATALOG.card("neu-devops").orElseThrow()), 0, false,
								false)),
						p.graveyard(), p.activeEvents()),
				match.opponent(), match.status(), match.result(), match.log());
		store.update(match.id(), entry -> entry.withMatch(seeded));
		return seeded;
	}

	// The end-of-turn fragment of the outcome holds the host's OVERTIME, and the guest's deadline allows for its
	// playback on the guest's screen.
	private static void assertPvpEndOfTurnFragment(MatchOutcome outcome, Match before, Instant endedAt) {
		assertThat(outcome.replay()).as("bez tury komputera").isEmpty();
		assertThat(outcome.match().activeSide()).isEqualTo(Side.OPPONENT);
		assertThat(outcome.moveBaseLogSize()).as("fragment końca tury").isEqualTo(before.log().size());
		assertThat(outcome.match().log().subList(outcome.moveBaseLogSize(), outcome.match().log().size()))
			.contains(new MatchEvent.AbilityTriggered(Side.PLAYER, before.player().board().getFirst().instance(),
					AbilityKeyword.OVERTIME, 1));
		int guestFxMs = FxTimings.fragmentMs(outcome.match().log(), outcome.moveBaseLogSize(), Side.OPPONENT);
		assertThat(guestFxMs).isGreaterThanOrEqualTo(FxTimings.ABILITY_MS);
		assertThat(outcome.turnDeadline()).as("limit gościa liczony po animacji końca tury")
			.isEqualTo(deadlineAfter(endedAt, guestFxMs));
	}

	@Test
	void pvpEndTurnCarriesTheEndOfTurnFragmentAsTheMove() {
		MatchService service = service(true);
		Match match = seedPvpOvertime();

		MatchOutcome outcome = service.move(KEY, match.id(), match.turnNumber(), new Move.EndTurn()).orElseThrow();

		assertPvpEndOfTurnFragment(outcome, match, NOW);
	}

	@Test
	void pvpTurnExpiredBySweepCarriesTheEndOfTurnFragment() {
		MatchService service = service(true);
		Match match = seedPvpOvertime();
		clock.advance(Duration.ofMinutes(10));

		MatchOutcome outcome = service.expire(match.id()).orElseThrow();

		assertPvpEndOfTurnFragment(outcome, match, NOW.plus(Duration.ofMinutes(10)));
	}

	@Test
	void pvpTurnExpiredOnReadCarriesTheEndOfTurnFragment() {
		MatchService service = service(true);
		Match match = seedPvpOvertime();
		clock.advance(Duration.ofMinutes(10));

		MatchOutcome outcome = service.current(GUEST).orElseThrow();

		assertThat(outcome.viewer()).isEqualTo(Side.OPPONENT);
		assertPvpEndOfTurnFragment(outcome, match, NOW.plus(Duration.ofMinutes(10)));
	}

	@Test
	void pvpMoveRejectedPastTheDeadlineKeepsTheEndOfTurnFragmentForTheNextReadOnce() {
		MatchService service = service(true);
		Match match = seedPvpOvertime();
		clock.advance(Duration.ofMinutes(10));
		assertThatThrownBy(() -> service.move(KEY, match.id(), match.turnNumber(), new Move.EndTurn()))
			.isInstanceOf(StaleMoveException.class);

		MatchOutcome outcome = service.current(KEY).orElseThrow();

		assertThat(outcome.viewer()).isEqualTo(Side.PLAYER);
		assertPvpEndOfTurnFragment(outcome, match, NOW.plus(Duration.ofMinutes(10)));
		MatchOutcome again = service.current(KEY).orElseThrow();
		assertThat(again.moveBaseLogSize()).as("fragment pokazany tylko raz").isEqualTo(again.match().log().size());
		assertThat(service.current(GUEST).orElseThrow().moveBaseLogSize()).as("drugi gracz dostał go w pushu")
			.isEqualTo(again.match().log().size());
	}

	// --- Two-player matches, resign ---

	private static final Participant.Human HOST = new Participant.Human(KEY, "Gospodarz", "https://example.com/h.png");

	private static final Participant.Human GUEST_PLAYER = new Participant.Human(GUEST, "Gość", null);

	@Test
	void startPvpSeatsHostAndGuestWithTheirFactions() {
		MatchOutcome outcome = service(true).startPvp(HOST, starter("developers"), GUEST_PLAYER, starter("developers"));

		assertThat(outcome.viewer()).as("wynik widziany przez gościa").isEqualTo(Side.OPPONENT);
		assertThat(outcome.mode()).isEqualTo(MatchMode.PVP);
		assertThat(outcome.participants()).containsEntry(Side.PLAYER, HOST).containsEntry(Side.OPPONENT, GUEST_PLAYER);
		assertThat(outcome.match().player().faction().id()).isEqualTo("developers");
		assertThat(outcome.match().opponent().faction().id()).as("ta sama frakcja jest dozwolona")
			.isEqualTo("developers");
		assertThat(outcome.replay()).as("bez tury komputera").isEmpty();
		assertThat(outcome.turnDeadline()).isEqualTo(deadlineAfter(0));
		assertThat(store.findCurrent(KEY)).containsSame(outcome.match());
		assertThat(store.findCurrent(GUEST)).containsSame(outcome.match());
	}

	@Test
	void computerMatchDoesNotReplaceAPvpMatchInProgress() {
		MatchService service = service(true);
		MatchOutcome pvp = service.startPvp(HOST, starter("developers"), GUEST_PLAYER, starter("testers"));

		assertThatThrownBy(() -> service.start(KEY, starter("developers")))
			.isInstanceOf(PvpMatchInProgressException.class);
		assertThatThrownBy(() -> service.startPvp(GUEST_PLAYER, starter("developers"),
				new Participant.Human("github:trzeci", null, null), starter("testers")))
			.isInstanceOf(PvpMatchInProgressException.class);
		assertThat(store.findCurrent(KEY)).containsSame(pvp.match());

		service.resign(GUEST, pvp.match().id()).orElseThrow();

		assertThat(service.start(KEY, starter("developers")).mode()).as("zakończona partia PvP nie blokuje")
			.isEqualTo(MatchMode.COMPUTER);
	}

	// --- Tutorial ---

	@Test
	void tutorialReplacesTheComputerMatchAndStartsOnThePlayersTurn() {
		MatchService service = service(false);
		Match computer = service.start(KEY, starter("developers")).match();

		MatchOutcome outcome = service.startTutorial(HOST);

		assertThat(outcome.mode()).isEqualTo(MatchMode.TUTORIAL);
		assertThat(outcome.tutorial()).isEqualTo(TutorialProgress.start());
		assertThat(outcome.viewer()).isEqualTo(Side.PLAYER);
		assertThat(outcome.match().activeSide()).isEqualTo(Side.PLAYER);
		assertThat(outcome.replay()).as("gracz zaczyna, bez tury komputera").isEmpty();
		assertThat(outcome.turnDeadline()).as("tury ze scenariusza samouczka nie mają terminu").isNull();
		assertThat(outcome.participants()).containsEntry(Side.PLAYER, HOST)
			.containsEntry(Side.OPPONENT, new Participant.Computer());
		assertThat(store.findCurrent(KEY)).containsSame(outcome.match());
		assertThat(store.find(computer.id())).as("poprzednia partia z komputerem usunięta").isEmpty();
		assertThat(store.findByPlayer(KEY).orElseThrow().tutorial()).isEqualTo(TutorialProgress.start());
	}

	@Test
	void tutorialMoveAdvancesTheStepAndIsKeptInTheOutcome() {
		MatchService service = service(true);
		Match match = service.startTutorial(HOST).match();
		int junior = match.player().hand().stream().filter(card -> card.card().id().equals("dev-junior")).findFirst()
			.orElseThrow().instanceId();

		MatchOutcome played = service.move(KEY, match.id(), match.turnNumber(), new Move.PlayCard(junior))
			.orElseThrow();

		assertThat(played.mode()).isEqualTo(MatchMode.TUTORIAL);
		assertThat(played.tutorial()).as("zagranie Juniora kończy pierwszy krok")
			.isEqualTo(TutorialProgress.start().withStep(1));
		assertThat(played.seenBy(Side.OPPONENT).tutorial()).isEqualTo(played.tutorial());
		assertThat(store.findByPlayer(KEY).orElseThrow().tutorial()).isEqualTo(played.tutorial());
	}

	@Test
	void tutorialRejectsMovesOutsideTheStep() {
		MatchService service = service(true);
		Match match = service.startTutorial(HOST).match();

		assertThatThrownBy(() -> service.move(KEY, match.id(), match.turnNumber(), new Move.EndTurn()))
			.as("koniec tury poza krokiem końca tury")
			.isInstanceOf(IllegalMoveException.class)
			.hasMessage("Ten ruch nie jest teraz dostępny w samouczku");
		assertThat(store.findCurrent(KEY)).containsSame(match);
	}

	@Test
	void computerMatchStillUsesTheComputerOpponent() {
		MatchService service = service(true);
		Match match = service.start(KEY, starter("developers")).match();

		MatchOutcome ended = service.move(KEY, match.id(), match.turnNumber(), new Move.EndTurn()).orElseThrow();

		assertThat(ended.tutorial()).isNull();
		Match computerTurn = new ComputerOpponent(new MatchEngine(), new PositionEvaluator(), new SplittableRandom(13))
			.playTurn(ended.replay().getFirst());
		assertThat(ended.match()).as("turę gra zwykły komputer").isEqualTo(computerTurn);
	}

	@Test
	void tutorialDoesNotReplaceAPvpMatchInProgress() {
		MatchService service = service(true);
		MatchOutcome pvp = service.startPvp(HOST, starter("developers"), GUEST_PLAYER, starter("testers"));

		assertThatThrownBy(() -> service.startTutorial(HOST)).isInstanceOf(PvpMatchInProgressException.class);
		assertThat(store.findCurrent(KEY)).containsSame(pvp.match());
	}

	@Test
	void resignOnTheOpponentsTurnInPvpFinishesForTheOtherSide() {
		MatchService service = service(true);
		Match match = service.startPvp(HOST, starter("developers"), GUEST_PLAYER, starter("testers")).match();
		assertThat(match.activeSide()).as("tura gospodarza").isEqualTo(Side.PLAYER);

		MatchOutcome resigned = service.resign(GUEST, match.id()).orElseThrow();

		assertThat(resigned.viewer()).isEqualTo(Side.OPPONENT);
		assertThat(resigned.match().status()).isEqualTo(Status.FINISHED);
		assertThat(resigned.match().result()).isEqualTo(new MatchResult(Side.PLAYER, MatchResult.EndReason.RESIGNED));
		assertThat(resigned.turnDeadline()).isNull();
		assertThat(resigned.moveBaseLogSize()).as("fragment ruchu to koniec partii").isEqualTo(match.log().size());
		assertThatThrownBy(() -> service.resign(KEY, match.id())).isInstanceOf(IllegalMoveException.class);
	}

	@Test
	void resignAgainstTheComputerFinishesForTheComputer() {
		MatchService service = service(false);
		Match match = service.start(KEY, starter("developers")).match();

		MatchOutcome resigned = service.resign(KEY, match.id()).orElseThrow();

		assertThat(resigned.match().result())
			.isEqualTo(new MatchResult(Side.OPPONENT, MatchResult.EndReason.RESIGNED));
		assertThat(resigned.replay()).isEmpty();
	}

	@Test
	void resignOfAnotherMatchIsStale() {
		MatchService service = service(true);
		Match match = service.start(KEY, starter("developers")).match();

		assertThatThrownBy(() -> service.resign(KEY, UUID.randomUUID())).isInstanceOf(StaleMoveException.class);
		assertThat(service.resign("github:nikt", match.id())).isEmpty();
		assertThat(store.findCurrent(KEY)).containsSame(match);
	}

	// The catalog starter deck of the faction.
	private static ChosenDeck starter(String factionId) {
		return ChosenDeck.starter(CATALOG, factionId);
	}

}
