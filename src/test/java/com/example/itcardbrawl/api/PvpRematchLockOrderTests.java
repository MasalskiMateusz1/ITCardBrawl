package com.example.itcardbrawl.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;

import java.lang.management.ManagementFactory;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import com.example.itcardbrawl.game.CardCatalog;
import com.example.itcardbrawl.game.ChosenDeck;
import com.example.itcardbrawl.game.MatchOutcome;
import com.example.itcardbrawl.game.MatchService;
import com.example.itcardbrawl.game.MutableClock;
import com.example.itcardbrawl.game.Participant;
import com.example.itcardbrawl.game.RematchService;
import com.example.itcardbrawl.game.SeededRandom;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.messaging.support.AbstractSubscribableChannel;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;

/**
 * Lock order between {@link MatchUpdates} and {@link RematchService}. {@code RematchService} fires its changes while
 * holding its lock (the {@link MatchService} monitor), and those changes take the match's publish lock in
 * {@code MatchUpdates}; so a publish must never take the rematch lock (rendering a finished match reads the rematch
 * state) while it holds the match's publish lock. A finished match's first push is held at the publisher (the publish
 * lock taken) while the other player offers a rematch; both must then finish.
 *
 * <p>Its own context: a regression deadlocks the {@code MatchService} monitor for good, which must not stall other
 * tests' contexts. The test reports the deadlock from {@code ThreadMXBean} instead of hanging.
 */
@SpringBootTest
class PvpRematchLockOrderTests {

	private static final long SEED = 20261204L;

	/** How long the test waits on a latch or thread, so a regression fails instead of hanging the build. */
	private static final Duration GATE_TIMEOUT = Duration.ofSeconds(10);

	@Autowired
	@Qualifier("clientInboundChannel")
	private AbstractSubscribableChannel inbound;

	@Autowired
	@Qualifier("clientOutboundChannel")
	private AbstractSubscribableChannel outbound;

	@Autowired
	private ApplicationEventPublisher events;

	@Autowired
	private MatchService matchService;

	@Autowired
	private RematchService rematches;

	@Autowired
	private SeededRandom random;

	@Autowired
	private CardCatalog catalog;

	@MockitoSpyBean
	private MatchUpdates updates;

	@MockitoSpyBean
	private MatchPublisher publisher;

	private final List<ChannelStompClient> clients = new ArrayList<>();

	@TestConfiguration
	static class LockOrderConfig {

		// A fixed clock: no deadline passes during the test.
		@Bean
		@Primary
		MutableClock testClock() {
			return new MutableClock(Instant.parse("2026-01-01T12:00:00Z"));
		}

		// Reseeded right before the match is dealt.
		@Bean
		@Primary
		SeededRandom seededGameRandom() {
			return new SeededRandom(0);
		}

	}

	@AfterEach
	void stopCapturing() {
		clients.forEach(ChannelStompClient::close);
	}

	@Test
	void rematchOfferedWhileTheFinishedMatchIsBeingPublishedDoesNotDeadlock() throws Exception {
		// The first push of the resign is held at the publisher, i.e. with the match's publish lock taken.
		AtomicBoolean first = new AtomicBoolean(true);
		CountDownLatch entered = new CountDownLatch(1);
		CountDownLatch release = new CountDownLatch(1);
		doAnswer(invocation -> {
			if (first.getAndSet(false)) {
				entered.countDown();
				if (!release.await(GATE_TIMEOUT.toMillis(), TimeUnit.MILLISECONDS)) {
					throw new IllegalStateException("Bramka publikacji nie została zwolniona");
				}
			}
			return invocation.callRealMethod();
		}).when(publisher).publish(any(), any());
		CountDownLatch resigned = new CountDownLatch(1);
		doAnswer(invocation -> {
			try {
				return invocation.callRealMethod();
			}
			finally {
				resigned.countDown();
			}
		}).when(updates).moved(any(), any(), any(), any());

		ChannelStompClient host = connected("player-" + UUID.randomUUID());
		ChannelStompClient guest = connected("player-" + UUID.randomUUID());
		random.reseed(SEED);
		Participant.Human guestPlayer = new Participant.Human(guest.playerKey(), "Bartek", null);
		MatchOutcome started = matchService.startPvp(new Participant.Human(host.playerKey(), "Ala", null),
				starter("developers"), guestPlayer, starter("testers"));
		UUID matchId = started.match().id();

		host.send("/app/match.resign", "{\"matchId\":\"" + matchId + "\",\"requestId\":\"give-up\"}", "pl");
		assertThat(entered.await(GATE_TIMEOUT.toMillis(), TimeUnit.MILLISECONDS))
			.as("pierwszy push rezygnacji dociera do wydawcy (seed %d)", SEED).isTrue();

		// The guest offers a rematch: RematchService takes its lock and fires the change, which waits for the
		// match's publish lock held by the gated push.
		AtomicReference<Throwable> offerFailure = new AtomicReference<>();
		Thread offer = new Thread(() -> {
			try {
				rematches.offer(matchId, guestPlayer, starter("testers"), false);
			}
			catch (Throwable ex) {
				offerFailure.set(ex);
			}
		}, "rematch-offer");
		offer.setDaemon(true);
		offer.start();
		long waitUntil = System.nanoTime() + GATE_TIMEOUT.toNanos();
		while (offer.getState() != Thread.State.BLOCKED && offer.isAlive() && System.nanoTime() < waitUntil) {
			Thread.onSpinWait();
		}
		assertThat(offer.getState()).as("oferta rewanżu czeka na blokadę publikacji partii (seed %d)", SEED)
			.isEqualTo(Thread.State.BLOCKED);

		release.countDown();
		offer.join(GATE_TIMEOUT.toMillis());
		assertThat(ManagementFactory.getThreadMXBean().findMonitorDeadlockedThreads())
			.as("brak zakleszczenia między publikacją a ofertą rewanżu (seed %d)", SEED).isNull();
		assertThat(offer.isAlive()).as("oferta rewanżu kończy się (seed %d)", SEED).isFalse();
		assertThat(resigned.await(GATE_TIMEOUT.toMillis(), TimeUnit.MILLISECONDS))
			.as("publikacja rezygnacji kończy się (seed %d)", SEED).isTrue();
		assertThat(offerFailure.get()).as("oferta rewanżu bez błędu (seed %d)", SEED).isNull();
	}

	/** A player's STOMP session, subscribed to match pushes. */
	private ChannelStompClient connected(String principalName) throws Exception {
		ChannelStompClient client = new ChannelStompClient(inbound, outbound, events);
		clients.add(client);
		client.connect("github", principalName, "Gracz");
		client.subscribe("/user/queue/match");
		return client;
	}

	// The catalog starter deck of the faction.
	private ChosenDeck starter(String factionId) {
		return ChosenDeck.starter(catalog, factionId);
	}

}
