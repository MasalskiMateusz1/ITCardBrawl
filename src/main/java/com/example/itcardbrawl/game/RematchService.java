package com.example.itcardbrawl.game;

import java.time.Clock;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.UUID;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

@Component
public class RematchService {
	public enum State { OFFERED, CANCELLED, EXPIRED }
	public enum Reason { LEFT, WITHDRAWN, EXPIRED }
	/** {@code factionId} and {@code deckName} describe the requester's deck (both null in a LEFT view without an offer). */
	public record View(State state, boolean byMe, String factionId, String deckName, Reason reason) {}
	public record Changed(MatchOutcome outcome, String exceptKey) {}
	public record Started(List<String> playerKeys) {}
	private record Offer(MatchOutcome original, Participant.Human requester, ChosenDeck deck, Instant expires,
			State state, Reason reason) {
		Offer end(Reason why) {
			return new Offer(original, requester, deck, expires,
					why == Reason.EXPIRED ? State.EXPIRED : State.CANCELLED, why);
		}
	}

	private final Map<UUID, Offer> offers = new HashMap<>();
	private final MatchService matches;
	private final MatchStore store;
	private final Clock clock;
	private final ApplicationEventPublisher events;

	public RematchService(MatchService matches, MatchStore store, Clock clock, ApplicationEventPublisher events) {
		this.matches = matches;
		this.store = store;
		this.clock = clock;
		this.events = events;
	}

	public View view(UUID id, String key) {
		synchronized (matches) {
			live(id);
			Offer offer = offers.get(id);
			if (offer == null) {
				return null;
			}
			ChosenDeck deck = offer.deck();
			return new View(offer.state(), offer.requester().playerKey().equals(key),
					deck == null ? null : deck.faction().id(), deck == null ? null : deck.name(), offer.reason());
		}
	}

	public MatchOutcome offer(UUID id, Participant.Human caller, ChosenDeck deck, boolean accept) {
		synchronized (matches) {
			MatchOutcome original = finished(id, caller.playerKey());
			if (original.playerKeys().values().stream().anyMatch(matches::inPvp)) {
				throw new PvpMatchInProgressException("Gracz jest w trakcie innej partii");
			}
			Offer existing = live(id);
			Offer last = offers.get(id);
			if (last != null && last.reason() == Reason.LEFT) {
				throw new PvpMatchInProgressException("Gracz opuścił zakończoną partię");
			}
			boolean incoming = existing != null && !existing.requester().playerKey().equals(caller.playerKey());
			if (accept && !incoming) {
				throw new NoSuchElementException();
			}
			if (incoming) {
				offers.remove(id);
				MatchOutcome next;
				try {
					next = matches.startPvp(existing.requester(), existing.deck(), caller, deck);
				}
				catch (RuntimeException ex) {
					if (store.find(id).isPresent()) {
						offers.put(id, existing);
					}
					throw ex;
				}
				events.publishEvent(new Changed(next, caller.playerKey()));
				return next;
			}
			if (existing == null) {
				change(id, new Offer(original, caller, deck, clock.instant().plus(Invite.TTL), State.OFFERED, null));
			}
			return original;
		}
	}

	public void cancel(UUID id, String key, boolean leaving) {
		synchronized (matches) {
			MatchOutcome original = finished(id, key);
			Offer offer = live(id);
			if (leaving || (offer != null && !offer.requester().playerKey().equals(key))) {
				left(id, original, key);
			} else if (offer != null) {
				change(id, offer.end(Reason.WITHDRAWN));
			}
		}
	}

	private void left(UUID id, MatchOutcome original, String key) {
		Offer previous = offers.get(id);
		if (previous != null && previous.reason() == Reason.LEFT) {
			return;
		}
		// In a LEFT view, byMe identifies the member who stayed and receives the departure notice.
		Participant.Human remaining = (Participant.Human) original.participants().values().stream()
				.filter(p -> p instanceof Participant.Human h && !h.playerKey().equals(key)).findFirst().orElseThrow();
		change(id, new Offer(original, remaining, previous == null ? null : previous.deck(), clock.instant(),
				State.CANCELLED, Reason.LEFT));
	}

	@EventListener
	public void started(Started event) {
		synchronized (matches) {
			for (UUID id : List.copyOf(offers.keySet())) {
				Offer offer = live(id);
				if (offer != null && event.playerKeys().stream()
						.anyMatch(offer.original().playerKeys().values()::contains)) {
					String departing = event.playerKeys().stream().filter(offer.original().playerKeys().values()::contains)
							.findFirst().orElseThrow();
					left(id, offer.original(), departing);
				}
				if (store.find(id).isEmpty()) {
					offers.remove(id);
				}
			}
		}
	}

	public void expire() {
		synchronized (matches) {
			offers.keySet().forEach(this::live);
		}
	}

	private Offer live(UUID id) {
		Offer offer = offers.get(id);
		if (offer == null || offer.state() != State.OFFERED) {
			return null;
		}
		if (!clock.instant().isBefore(offer.expires())) {
			change(id, offer.end(Reason.EXPIRED));
			return null;
		}
		return offer;
	}

	private void change(UUID id, Offer offer) {
		offers.put(id, offer);
		events.publishEvent(new Changed(offer.original(), null));
	}

	private MatchOutcome finished(UUID id, String key) {
		MatchStore.Entry entry = store.find(id).orElseThrow();
		Match.Side viewer = entry.sideOf(key).orElseThrow();
		if (entry.mode() != MatchMode.PVP || entry.match().status() != Match.Status.FINISHED) {
			throw new PvpMatchInProgressException("Rewanż wymaga zakończonej partii PvP");
		}
		return new MatchOutcome(entry.match(), viewer, entry.mode(), entry.sides(), entry.humanSides(),
				List.of(), null, 0, entry.match().log().size(), 0, entry.version(), entry.tutorial());
	}
}
