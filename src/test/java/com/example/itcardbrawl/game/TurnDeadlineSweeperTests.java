package com.example.itcardbrawl.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.SplittableRandom;
import java.util.random.RandomGenerator;

import com.example.itcardbrawl.game.Match.Side;
import com.example.itcardbrawl.game.Match.Status;
import com.example.itcardbrawl.game.MatchResult.EndReason;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;

import tools.jackson.databind.json.JsonMapper;

/** The server-side sweep against a fixed clock: expired turns, abandonment after timeouts in a row, expired invites. */
class TurnDeadlineSweeperTests {

	private static final CardCatalog CATALOG = CardCatalogLoader.load(JsonMapper.builder().build(),
			new ClassPathResource(CardCatalogLoader.CATALOG_LOCATION));

	private static final Participant.Human HOST = new Participant.Human("github:gospodarz", "Gospodarz", null);

	private static final Participant.Human GUEST = new Participant.Human("google:gosc", "Gość", null);

	// Past the deadline of a turn that starts without a replay to show first.
	private static final Duration PAST_DEADLINE = MatchRules.TURN_LIMIT.plus(MatchRules.TURN_GRACE).plusSeconds(1);

	private final MatchStore store = new MatchStore();

	private final MutableClock clock = new MutableClock(Instant.parse("2026-01-01T12:00:00Z"));

	private final List<TurnTimedOut> events = new ArrayList<>();

	// The player (host) always starts; shuffling from a fixed seed.
	private final MatchService service = new MatchService(new MatchFactory(CATALOG, playerStarts()), new MatchEngine(),
			new ComputerOpponent(new MatchEngine(), new PositionEvaluator(), new SplittableRandom(13)),
			new TutorialScript(CATALOG, new MatchEngine(), new SplittableRandom(17)), store, clock,
			event -> {
				if (event instanceof TurnTimedOut timeout) {
					events.add(timeout);
				}
			});

	private final InviteService invites = new InviteService(service, clock);

	private final TurnDeadlineSweeper sweeper = new TurnDeadlineSweeper(store, service, invites,
			new RematchService(service, store, clock, event -> {}));

	private static RandomGenerator playerStarts() {
		SplittableRandom delegate = new SplittableRandom(11);
		return new RandomGenerator() {
			@Override
			public long nextLong() {
				return delegate.nextLong();
			}

			@Override
			public boolean nextBoolean() {
				return true;
			}
		};
	}

	@Test
	void turnBeforeItsDeadlineIsLeftAlone() {
		Match match = service.startPvp(HOST, starter("developers"), GUEST, starter("testers")).match();
		clock.advance(PAST_DEADLINE.minusSeconds(2));

		sweeper.sweep();

		assertThat(store.findCurrent(HOST.playerKey())).containsSame(match);
		assertThat(events).isEmpty();
	}

	@Test
	void expiredPvpTurnIsEndedAndPublishedForBothPlayers() {
		Match match = service.startPvp(HOST, starter("developers"), GUEST, starter("testers")).match();
		clock.advance(PAST_DEADLINE);

		sweeper.sweep();

		Match after = current();
		assertThat(after.activeSide()).as("tura przechodzi na gościa").isEqualTo(Side.OPPONENT);
		assertThat(after.turnNumber()).isEqualTo(match.turnNumber() + 1);
		assertThat(events).hasSize(1);
		TurnTimedOut event = (TurnTimedOut) events.getFirst();
		assertThat(event.causedBy()).as("zmianę wykrył sweep, nie żądanie gracza").isNull();
		assertThat(event.outcome().match()).isSameAs(after);
		// The end of the host's turn reaches both players as the outcome's actions; the guest's limit starts after
		// its playback on the guest's screen.
		assertThat(event.outcome().moveBaseLogSize()).as("koniec tury jako akcje").isEqualTo(match.log().size());
		int guestFxMs = FxTimings.fragmentMs(after.log(), match.log().size(), Side.OPPONENT);
		assertThat(store.find(match.id()).orElseThrow().turnDeadline())
			.as("limit tury gościa liczony od teraz, po animacji końca tury")
			.isEqualTo(clock.instant().plusMillis(guestFxMs).plus(MatchRules.TURN_LIMIT).plus(MatchRules.TURN_GRACE));
		assertThat(event.outcome().playerKeys()).containsValues(HOST.playerKey(), GUEST.playerKey());

		sweeper.sweep();
		assertThat(events).as("tura gościa jeszcze trwa").hasSize(1);
	}

	@Test
	void threeTimeoutsInARowAbandonTheMatch() {
		Match match = service.startPvp(HOST, starter("developers"), GUEST, starter("testers")).match();

		hostTimesOut();
		guestEndsTurn();
		hostTimesOut();
		guestEndsTurn();
		assertThat(current().status()).as("dwa przekroczenia z rzędu to jeszcze nie porzucenie")
			.isEqualTo(Status.IN_PROGRESS);
		assertThat(entry().timeouts(Side.PLAYER)).as("licznik gospodarza").isEqualTo(2);
		assertThat(entry().timeouts(Side.OPPONENT)).as("ruchy gościa nie liczą się do licznika gospodarza").isZero();
		hostTimesOut();

		Match after = current();
		assertThat(after.status()).isEqualTo(Status.FINISHED);
		assertThat(after.result()).isEqualTo(new MatchResult(Side.OPPONENT, EndReason.ABANDONED));
		assertThat(after.log().getLast())
			.isEqualTo(new MatchEvent.MatchEnded(Side.PLAYER, new MatchResult(Side.OPPONENT, EndReason.ABANDONED)));
		assertThat(store.find(match.id()).orElseThrow().turnDeadline()).isNull();
		TurnTimedOut last = (TurnTimedOut) events.getLast();
		assertThat(last.outcome().match().result().reason()).isEqualTo(EndReason.ABANDONED);
		assertThat(last.outcome().moveBaseLogSize()).as("fragment ruchu to koniec partii")
			.isEqualTo(after.log().size() - 1);
	}

	@Test
	void endingTheTurnYourselfResetsTheCount() {
		service.startPvp(HOST, starter("developers"), GUEST, starter("testers"));

		hostTimesOut();
		guestEndsTurn();
		hostTimesOut();
		guestEndsTurn();
		hostEndsTurn();
		guestEndsTurn();
		hostTimesOut();
		guestEndsTurn();
		hostTimesOut();

		assertThat(current().status()).as("ręczny koniec tury zeruje licznik").isEqualTo(Status.IN_PROGRESS);
		assertThat(store.findByPlayer(HOST.playerKey()).orElseThrow().timeouts(Side.PLAYER)).isEqualTo(2);
		assertThat(store.findByPlayer(HOST.playerKey()).orElseThrow().timeouts(Side.OPPONENT)).isZero();

		// After the reset the count starts again from zero: the third timeout since then abandons the match.
		guestEndsTurn();
		hostTimesOut();

		assertThat(current().status()).as("trzecie przekroczenie od wyzerowania").isEqualTo(Status.FINISHED);
		assertThat(current().result()).isEqualTo(new MatchResult(Side.OPPONENT, EndReason.ABANDONED));
	}

	@Test
	void playingCardsDoesNotResetTheCount() {
		service.startPvp(HOST, starter("developers"), GUEST, starter("testers"));

		hostPlaysACardAndAttacks();
		hostTimesOutPastTheStoredDeadline();
		guestEndsTurn();
		hostPlaysACardAndAttacks();
		hostTimesOutPastTheStoredDeadline();
		guestEndsTurn();
		hostPlaysACardAndAttacks();
		assertThat(current().status()).as("dwa przekroczenia to jeszcze nie porzucenie").isEqualTo(Status.IN_PROGRESS);
		assertThat(entry().timeouts(Side.PLAYER)).as("zagrania nie zerują licznika").isEqualTo(2);
		hostTimesOutPastTheStoredDeadline();

		Match after = current();
		assertThat(after.status()).as("trzy tury z zagraniami, ale bez końca tury, to porzucenie")
			.isEqualTo(Status.FINISHED);
		assertThat(after.result()).isEqualTo(new MatchResult(Side.OPPONENT, EndReason.ABANDONED));
	}

	@Test
	void readAfterTheDeadlineNoticesTheThirdTimeout() {
		Match match = service.startPvp(HOST, starter("developers"), GUEST, starter("testers")).match();
		hostTimesOut();
		guestEndsTurn();
		hostTimesOut();
		guestEndsTurn();
		advancePastTheStoredDeadline();

		MatchOutcome outcome = service.current(GUEST.playerKey()).orElseThrow();

		assertThat(outcome.viewer()).isEqualTo(Side.OPPONENT);
		assertThat(outcome.match().status()).as("odczyt czekającego gracza kończy partię").isEqualTo(Status.FINISHED);
		assertThat(outcome.match().result()).as("gospodarz przegrywa")
			.isEqualTo(new MatchResult(Side.OPPONENT, EndReason.ABANDONED));
		assertThat(store.find(match.id()).orElseThrow().match()).isSameAs(outcome.match());
		assertThat(events).filteredOn(event -> GUEST.playerKey().equals(event.causedBy()))
			.as("jedno zdarzenie wywołane odczytem gościa")
			.singleElement()
			.satisfies(event -> assertThat(event.outcome().match().result().reason()).isEqualTo(EndReason.ABANDONED));
	}

	@Test
	void moveAfterTheDeadlineNoticesTheThirdTimeout() {
		Match match = service.startPvp(HOST, starter("developers"), GUEST, starter("testers")).match();
		hostTimesOut();
		guestEndsTurn();
		hostTimesOut();
		guestEndsTurn();
		advancePastTheStoredDeadline();
		Match late = current();

		assertThatThrownBy(() -> service.move(HOST.playerKey(), late.id(), late.turnNumber(), new Move.EndTurn()))
			.isInstanceOf(StaleMoveException.class);

		Match stored = store.find(match.id()).orElseThrow().match();
		assertThat(stored.status()).as("spóźniony ruch zapisuje porzucenie").isEqualTo(Status.FINISHED);
		assertThat(stored.result()).isEqualTo(new MatchResult(Side.OPPONENT, EndReason.ABANDONED));
		TurnTimedOut last = events.getLast();
		assertThat(last.causedBy()).as("zmianę wykrył ruch gospodarza").isEqualTo(HOST.playerKey());
		assertThat(last.outcome().match().result().reason()).isEqualTo(EndReason.ABANDONED);
		MatchOutcome next = service.current(HOST.playerKey()).orElseThrow();
		assertThat(next.match().status()).as("kolejny odczyt gospodarza widzi koniec partii").isEqualTo(Status.FINISHED);
		assertThat(next.match().result()).isEqualTo(new MatchResult(Side.OPPONENT, EndReason.ABANDONED));
	}

	@Test
	void finishedMatchIsNotTouchedBySweep() {
		Match match = service.startPvp(HOST, starter("developers"), GUEST, starter("testers")).match();
		Instant oldDeadline = entry().turnDeadline();
		service.resign(GUEST.playerKey(), match.id()).orElseThrow();
		MatchStore.Entry finished = entry();
		assertThat(finished.match().status()).isEqualTo(Status.FINISHED);
		clock.advance(Duration.between(clock.instant(), oldDeadline).plus(PAST_DEADLINE));

		sweeper.sweep();

		assertThat(entry()).as("sweep nie zapisuje zakończonej partii").isSameAs(finished);
		assertThat(entry().version()).isEqualTo(finished.version());
		assertThat(events).isEmpty();
	}

	@Test
	void expiredTurnAgainstTheComputerIsFollowedByTheComputerTurn() {
		Match match = service.start(HOST, starter("developers")).match();
		clock.advance(PAST_DEADLINE);

		sweeper.sweep();

		Match after = current();
		assertThat(after.activeSide()).isEqualTo(Side.PLAYER);
		assertThat(after.turnNumber()).isEqualTo(match.turnNumber() + 2);
		TurnTimedOut event = (TurnTimedOut) events.getFirst();
		assertThat(event.outcome().replay()).as("tura komputera do odtworzenia").isNotEmpty();
		assertThat(event.outcome().playerKeys()).containsOnlyKeys(Side.PLAYER);
	}

	@Test
	void expiredInvitesAreDropped() {
		Invite invite = invites.create(HOST, starter("developers")).invite();
		clock.advance(Invite.TTL.minusSeconds(1));
		sweeper.sweep();
		assertThat(invites.find(invite.code())).contains(invite);

		clock.advance(Duration.ofSeconds(1));
		assertThat(invites.find(invite.code())).as("kod przestaje działać w chwili wygaśnięcia").isEmpty();
		sweeper.sweep();
		assertThat(invites.expire()).as("sweep już usunął wygasłe zaproszenie").isZero();
	}

	private Match current() {
		return store.findCurrent(HOST.playerKey()).orElseThrow();
	}

	private void hostTimesOut() {
		assertThat(current().activeSide()).isEqualTo(Side.PLAYER);
		clock.advance(PAST_DEADLINE);
		sweeper.sweep();
	}

	private MatchStore.Entry entry() {
		return store.findByPlayer(HOST.playerKey()).orElseThrow();
	}

	// Just past the stored deadline of the current turn, whatever extended it (card-play bonus, playback).
	private void advancePastTheStoredDeadline() {
		clock.advance(Duration.between(clock.instant(), entry().turnDeadline()).plusMillis(1));
	}

	private void hostTimesOutPastTheStoredDeadline() {
		assertThat(current().activeSide()).isEqualTo(Side.PLAYER);
		advancePastTheStoredDeadline();
		sweeper.sweep();
	}

	// The host plays a card and, when one of their characters can attack, attacks; the turn is not ended.
	private void hostPlaysACardAndAttacks() {
		Match match = current();
		assertThat(match.activeSide()).isEqualTo(Side.PLAYER);
		Move.PlayCard play = legalMove(match, Move.PlayCard.class);
		assertThat(play).as("gospodarz ma kartę do zagrania w turze %d", match.turnNumber()).isNotNull();
		match = service.move(HOST.playerKey(), match.id(), match.turnNumber(), play).orElseThrow().match();
		Move.Attack attack = legalMove(match, Move.Attack.class);
		if (attack != null) {
			service.move(HOST.playerKey(), match.id(), match.turnNumber(), attack).orElseThrow();
		}
	}

	private static <M extends Move> M legalMove(Match match, Class<M> type) {
		return new MatchEngine().legalMoves(match, Side.PLAYER)
			.stream()
			.filter(type::isInstance)
			.map(type::cast)
			.findFirst()
			.orElse(null);
	}

	private void hostEndsTurn() {
		Match match = current();
		service.move(HOST.playerKey(), match.id(), match.turnNumber(), new Move.EndTurn()).orElseThrow();
	}

	private void guestEndsTurn() {
		Match match = current();
		assertThat(match.activeSide()).isEqualTo(Side.OPPONENT);
		service.move(GUEST.playerKey(), match.id(), match.turnNumber(), new Move.EndTurn()).orElseThrow();
	}

	// The catalog starter deck of the faction.
	private static ChosenDeck starter(String factionId) {
		return ChosenDeck.starter(CATALOG, factionId);
	}

}
