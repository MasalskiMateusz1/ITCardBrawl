package com.example.itcardbrawl.game;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.random.RandomGenerator;

import org.springframework.stereotype.Component;

/**
 * Invites to matches between two players, in process memory (until the server restarts). A host has at most one live
 * invite; a code is single-use, unique among live invites and expires after {@link Invite#TTL}. Joining creates the
 * match ({@link MatchService#startPvp}) and consumes the code. All operations are serialized: invites are rare, and
 * joining must check and consume a code atomically.
 */
@Component
public class InviteService {

	public static final int CODE_LENGTH = 6;

	// No 0/O and 1/I, so a code read aloud or copied by hand stays unambiguous.
	static final String ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

	private final CardCatalog catalog;

	private final MatchService matchService;

	private final Clock clock;

	private final RandomGenerator random = new SecureRandom();

	private final Map<String, Invite> invites = new HashMap<>();

	public InviteService(CardCatalog catalog, MatchService matchService, Clock clock) {
		this.catalog = catalog;
		this.matchService = matchService;
		this.clock = clock;
	}

	/** A created (or already existing) invite. */
	public record Created(Invite invite, boolean isNew) {
	}

	/**
	 * Creates the host's invite. When the host already has a live invite, that one is returned unchanged
	 * ({@code isNew = false}).
	 *
	 * @throws IllegalArgumentException when the faction does not exist or is not playable
	 * @throws PvpMatchInProgressException when the host is in a PvP match in progress
	 */
	public synchronized Created create(Participant.Human host, String factionId) {
		catalog.faction(factionId).filter(Faction::playable)
			.orElseThrow(() -> new IllegalArgumentException("Nieznana lub niegrywalna frakcja: " + factionId));
		if (matchService.inPvp(host.playerKey())) {
			throw new PvpMatchInProgressException("Gracz jest w trakcie partii z innym graczem");
		}
		Optional<Invite> existing = current(host.playerKey());
		if (existing.isPresent()) {
			return new Created(existing.get(), false);
		}
		Instant now = clock.instant();
		Invite invite = new Invite(newCode(now), host, factionId, now.plus(Invite.TTL));
		invites.put(invite.code(), invite);
		matchService.openedInvite(host.playerKey());
		return new Created(invite, true);
	}

	/** The host's live invite. */
	public synchronized Optional<Invite> current(String hostKey) {
		Instant now = clock.instant();
		return invites.values().stream()
			.filter(invite -> invite.host().playerKey().equals(hostKey) && invite.liveAt(now))
			.findFirst();
	}

	/** The live invite with the code (case-insensitive). */
	public synchronized Optional<Invite> find(String code) {
		Invite invite = code == null ? null : invites.get(code.toUpperCase(Locale.ROOT));
		return invite != null && invite.liveAt(clock.instant()) ? Optional.of(invite) : Optional.empty();
	}

	/**
	 * The guest joins the invite with their faction: the match is created and the code is used up. A live invite of the
	 * guest is dropped too, since they are now playing.
	 *
	 * @return the new match, seen by the guest
	 * @throws InviteNotFoundException when there is no live invite with the code
	 * @throws OwnInviteException when the guest is the host
	 * @throws IllegalArgumentException when the faction does not exist or is not playable
	 * @throws PvpMatchInProgressException when the host or the guest is in a PvP match in progress
	 */
	public synchronized MatchOutcome join(String code, Participant.Human guest, String factionId) {
		Invite invite = find(code).orElseThrow(() -> new InviteNotFoundException("Nie ma takiego zaproszenia"));
		if (invite.host().playerKey().equals(guest.playerKey())) {
			throw new OwnInviteException("Nie można dołączyć do własnego zaproszenia");
		}
		MatchOutcome outcome = matchService.startPvp(invite.host(), invite.hostFactionId(), guest, factionId);
		invites.remove(invite.code());
		invites.values().removeIf(other -> other.host().playerKey().equals(guest.playerKey()));
		return outcome;
	}

	/**
	 * Cancels the host's live invite with the code.
	 *
	 * @return {@code false} when there is no such live invite of this host (nothing changes)
	 */
	public synchronized boolean cancel(String code, String hostKey) {
		Optional<Invite> invite = find(code).filter(found -> found.host().playerKey().equals(hostKey));
		invite.ifPresent(found -> invites.remove(found.code()));
		return invite.isPresent();
	}

	/**
	 * Drops the invites that have expired (they already stop working at {@link Invite#expiresAt()}; this only frees the
	 * memory and the codes).
	 *
	 * @return how many were dropped
	 */
	public synchronized int expire() {
		Instant now = clock.instant();
		int before = invites.size();
		invites.values().removeIf(invite -> !invite.liveAt(now));
		return before - invites.size();
	}

	// A code unique among the stored invites (an expired one still stored is replaced only after the sweep).
	private String newCode(Instant now) {
		while (true) {
			StringBuilder code = new StringBuilder(CODE_LENGTH);
			for (int i = 0; i < CODE_LENGTH; i++) {
				code.append(ALPHABET.charAt(random.nextInt(ALPHABET.length())));
			}
			Invite taken = invites.get(code.toString());
			if (taken == null) {
				return code.toString();
			}
			if (!taken.liveAt(now)) {
				invites.remove(taken.code());
				return code.toString();
			}
		}
	}

}
