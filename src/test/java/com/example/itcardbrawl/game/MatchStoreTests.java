package com.example.itcardbrawl.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;

import com.example.itcardbrawl.game.Match.Side;
import com.example.itcardbrawl.game.Match.Status;
import com.example.itcardbrawl.game.MatchStore.Entry;
import com.example.itcardbrawl.game.MatchStore.PendingReplay;

import org.junit.jupiter.api.Test;

class MatchStoreTests {

	private static final String KEY = "github:gracz";

	private static final String OTHER_KEY = "google:inny";

	private static final Faction FACTION = new Faction("test", new LocalizedText("Test", "Test"),
			new LocalizedText("Test", "Test"), true);

	@Test
	void parallelUpdatesDoNotLoseChanges() throws Exception {
		MatchStore store = new MatchStore();
		Match match = match(0);
		store.save(entry(match));
		int updatesPerThread = 5_000;
		CountDownLatch start = new CountDownLatch(1);
		Runnable worker = () -> {
			try {
				start.await();
			}
			catch (InterruptedException ex) {
				Thread.currentThread().interrupt();
				return;
			}
			for (int i = 0; i < updatesPerThread; i++) {
				store.update(match.id(), MatchStoreTests::nextTurn);
			}
		};

		try (ExecutorService executor = Executors.newFixedThreadPool(2)) {
			Future<?> first = executor.submit(worker);
			Future<?> second = executor.submit(worker);
			start.countDown();
			first.get();
			second.get();
		}

		assertThat(store.findCurrent(KEY)).get().extracting(Match::turnNumber).isEqualTo(2 * updatesPerThread);
	}

	@Test
	void exceptionInChangeKeepsPreviousMatchAndPropagates() {
		MatchStore store = new MatchStore();
		Match before = match(3);
		store.save(entry(before));

		assertThatThrownBy(() -> store.update(before.id(), m -> {
			throw new IllegalMoveException("Odrzucony ruch");
		})).isInstanceOf(IllegalMoveException.class);

		assertThat(store.findCurrent(KEY)).containsSame(before);
	}

	@Test
	void updateReturnsNewStateAndStoresIt() {
		MatchStore store = new MatchStore();
		Match match = match(1);
		store.save(entry(match));

		Match updated = store.update(match.id(), MatchStoreTests::nextTurn).orElseThrow().match();

		assertThat(updated.turnNumber()).isEqualTo(2);
		assertThat(store.findCurrent(KEY)).containsSame(updated);
		assertThat(store.find(match.id())).get().extracting(Entry::match).isSameAs(updated);
	}

	@Test
	void changeByMatchIdIsRetriedOnTheNewStateWhenAnotherWriteWins() {
		MatchStore store = new MatchStore();
		Match match = match(1);
		store.save(entry(match));
		AtomicInteger calls = new AtomicInteger();

		Match updated = store.update(match.id(), e -> {
			if (calls.incrementAndGet() == 1) {
				// Another write to the same match wins the race while the first attempt is still computing.
				store.update(match.id(), concurrent -> concurrent.withMatch(withTurn(concurrent.match(), 10)));
			}
			return nextTurn(e);
		}).orElseThrow().match();

		assertThat(calls).as("zmiana liczona ponownie na nowym stanie").hasValue(2);
		assertThat(updated.turnNumber()).isEqualTo(11);
		assertThat(store.find(match.id())).get().extracting(Entry::match).isSameAs(updated);
	}

	@Test
	void versionGrowsWithEachStoredChangeAndStaysWhenNothingChanges() {
		MatchStore store = new MatchStore();
		Match match = match(1);
		store.save(entry(match));
		assertThat(store.find(match.id())).get().extracting(Entry::version).as("nowa partia ma wersję 0")
			.isEqualTo(0L);

		Entry changed = store.update(match.id(), MatchStoreTests::nextTurn).orElseThrow();
		Entry unchanged = store.update(match.id(), current -> current).orElseThrow();
		Entry changedAgain = store.update(match.id(), e -> e.withBonus(5)).orElseThrow();

		assertThat(changed.version()).as("zmiana podbija wersję").isEqualTo(1L);
		assertThat(unchanged).as("brak zmiany nie zapisuje nowej wersji").isSameAs(changed);
		assertThat(changedAgain.version()).as("kolejna zmiana podbija wersję").isEqualTo(2L);
		assertThat(store.find(match.id())).containsSame(changedAgain);
	}

	@Test
	void updateWithoutMatchIsEmptyAndDoesNotCallChange() {
		MatchStore store = new MatchStore();

		assertThat(store.update(UUID.randomUUID(), m -> {
			throw new AssertionError("Zmiana nie powinna zostać wywołana");
		})).isEmpty();
		assertThat(store.updateByPlayer(KEY, m -> {
			throw new AssertionError("Zmiana nie powinna zostać wywołana");
		})).isEmpty();
		assertThat(store.findCurrent(KEY)).isEmpty();
	}

	@Test
	void updateMustKeepTheMatchId() {
		MatchStore store = new MatchStore();
		Match match = match(1);
		store.save(entry(match));

		assertThatThrownBy(() -> store.update(match.id(), e -> e.withMatch(match(2))))
			.isInstanceOf(IllegalStateException.class);
		assertThat(store.findCurrent(KEY)).containsSame(match);
	}

	@Test
	void updateKeepsDeadlineAlongsideMatch() {
		MatchStore store = new MatchStore();
		Instant deadline = Instant.parse("2026-01-01T12:00:00Z");
		Match match = match(1);
		store.save(Entry.computer(match, human(KEY), deadline));

		Entry updated = store.update(match.id(), MatchStoreTests::nextTurn).orElseThrow();

		assertThat(updated.turnDeadline()).isEqualTo(deadline);
		assertThat(store.findByPlayer(KEY)).containsSame(updated);
	}

	@Test
	void oneMatchIsReachableFromBothPlayers() {
		MatchStore store = new MatchStore();
		Match match = match(1);
		store.save(pvp(match));

		Entry byHost = store.findByPlayer(KEY).orElseThrow();
		Entry byGuest = store.findByPlayer(OTHER_KEY).orElseThrow();

		assertThat(byHost).isSameAs(byGuest);
		assertThat(byHost.sideOf(KEY)).contains(Side.PLAYER);
		assertThat(byHost.sideOf(OTHER_KEY)).contains(Side.OPPONENT);
		assertThat(byHost.sideOf("github:obcy")).isEmpty();
		assertThat(byHost.humanSides()).containsExactlyInAnyOrder(Side.PLAYER, Side.OPPONENT);

		Entry updated = store.updateByPlayer(OTHER_KEY, MatchStoreTests::nextTurn).orElseThrow();

		assertThat(store.findByPlayer(KEY)).containsSame(updated);
		assertThat(store.find(match.id())).containsSame(updated);
	}

	@Test
	void computerMatchHasOneHumanSide() {
		Entry entry = entry(match(1));

		assertThat(entry.mode()).isEqualTo(MatchMode.COMPUTER);
		assertThat(entry.humanSides()).containsExactly(Side.PLAYER);
		assertThat(entry.isHumanTurn()).isTrue();
		assertThat(entry.isHumanTurn(withActive(entry.match(), Side.OPPONENT))).isFalse();
		assertThat(entry.playerKeys()).containsExactly(KEY);
	}

	@Test
	void tutorialEntryCarriesItsProgressThroughEveryCopy() {
		Entry entry = Entry.tutorial(match(1), human(KEY), null);
		TutorialProgress moved = TutorialProgress.start().withStep(2).withCompletedRounds(1);

		assertThat(entry.mode()).isEqualTo(MatchMode.TUTORIAL);
		assertThat(entry.humanSides()).containsExactly(Side.PLAYER);
		assertThat(entry.tutorial()).isEqualTo(TutorialProgress.start());
		Entry changed = entry.withTutorial(moved);
		assertThat(List.of(changed.withMatch(match(1)), changed.nextTurn(match(2), null),
				changed.withPendingReplay(Side.PLAYER, new PendingReplay(List.of(), 0, PendingReplay.NO_PENDING_MOVE)),
				changed.withTimeouts(Side.PLAYER, 1), changed.withBonus(7)))
			.as("każda kopia zachowuje postęp samouczka")
			.extracting(Entry::tutorial)
			.containsOnly(moved);
		assertThat(entry(match(1)).tutorial()).as("partia z komputerem nie ma postępu samouczka").isNull();
	}

	@Test
	void tutorialProgressIsRequiredExactlyInATutorial() {
		assertThatThrownBy(() -> Entry.of(match(1), MatchMode.TUTORIAL,
				Map.of(Side.PLAYER, human(KEY), Side.OPPONENT, new Participant.Computer()), null))
			.isInstanceOf(IllegalArgumentException.class);
		assertThatThrownBy(() -> entry(match(1)).withTutorial(TutorialProgress.start()))
			.isInstanceOf(IllegalArgumentException.class);
		assertThatThrownBy(() -> Entry.tutorial(match(1), human(KEY), null).withTutorial(null))
			.isInstanceOf(IllegalArgumentException.class);
	}

	@Test
	void newMatchReplacesThePlayersPreviousOne() {
		MatchStore store = new MatchStore();
		Match first = match(1);
		Match second = match(1);
		store.save(entry(first));

		store.save(entry(second));

		assertThat(store.findCurrent(KEY)).containsSame(second);
		assertThat(store.find(first.id())).as("poprzednia partia bez graczy jest usuwana").isEmpty();
		assertThat(store.update(first.id(), MatchStoreTests::nextTurn)).isEmpty();
	}

	@Test
	void previousPvpMatchStaysWhileTheOtherPlayerIsStillInIt() {
		MatchStore store = new MatchStore();
		Match shared = match(1);
		store.save(pvp(shared));

		Match own = match(1);
		store.save(entry(own));

		assertThat(store.findCurrent(KEY)).containsSame(own);
		assertThat(store.findCurrent(OTHER_KEY)).containsSame(shared);
		assertThat(store.find(shared.id())).isPresent();
	}

	@Test
	void timedMatchIdsListOnlyPlayerTurnsWithADeadline() {
		MatchStore store = new MatchStore();
		Instant deadline = Instant.parse("2026-01-01T12:00:00Z");
		Match running = match(1);
		store.save(Entry.pvp(running, human("github:a"), human("google:b"), deadline));
		Match finished = withStatus(match(1), Status.FINISHED);
		store.save(Entry.pvp(finished, human("github:c"), human("google:d"), deadline));
		Match withoutDeadline = match(1);
		store.save(Entry.pvp(withoutDeadline, human("github:e"), human("google:f"), null));
		Match computerTurn = withActive(match(1), Side.OPPONENT);
		store.save(Entry.computer(computerTurn, human("github:g"), deadline));

		assertThat(store.timedMatchIds()).as("tylko trwająca tura gracza z limitem czasu")
			.containsExactly(running.id());
	}

	@Test
	void pendingReplayIsKeptPerViewer() {
		Entry entry = pvp(match(1));
		PendingReplay pending = new PendingReplay(List.of(entry.match()), 0, PendingReplay.NO_PENDING_MOVE);

		Entry withPending = entry.withPendingReplay(Side.OPPONENT, pending);

		assertThat(withPending.pendingReplay(Side.OPPONENT)).contains(pending);
		assertThat(withPending.pendingReplay(Side.PLAYER)).isEmpty();
		assertThat(withPending.withPendingReplay(Side.OPPONENT,
				new PendingReplay(List.of(), 0, PendingReplay.NO_PENDING_MOVE)).pendingReplay(Side.OPPONENT)).isEmpty();
	}

	private static Participant.Human human(String key) {
		return new Participant.Human(key, null, null);
	}

	private static Entry entry(Match match) {
		return Entry.computer(match, human(KEY), null);
	}

	private static Entry pvp(Match match) {
		return Entry.of(match, MatchMode.PVP, Map.of(Side.PLAYER, human(KEY), Side.OPPONENT, human(OTHER_KEY)), null);
	}

	private static Entry nextTurn(Entry entry) {
		return entry.withMatch(withTurn(entry.match(), entry.match().turnNumber() + 1));
	}

	private static Match withTurn(Match match, int turnNumber) {
		return new Match(match.id(), turnNumber, match.activeSide(), match.player(), match.opponent(), match.status(),
				match.result(), match.log());
	}

	private static Match withActive(Match match, Side active) {
		return new Match(match.id(), match.turnNumber(), active, match.player(), match.opponent(), match.status(),
				match.result(), match.log());
	}

	private static Match withStatus(Match match, Status status) {
		MatchResult result = status == Status.FINISHED ? new MatchResult(Side.PLAYER, MatchResult.EndReason.RESIGNED)
				: null;
		return new Match(match.id(), match.turnNumber(), match.activeSide(), match.player(), match.opponent(), status,
				result, match.log());
	}

	private static Match match(int turnNumber) {
		MatchSide side = new MatchSide(FACTION, List.of(), List.of(), MatchRules.MAX_HP, 0, 0, List.of(), List.of(), List.of());
		return new Match(UUID.randomUUID(), turnNumber, Side.PLAYER, side, side, Status.IN_PROGRESS, null, List.of());
	}

}
