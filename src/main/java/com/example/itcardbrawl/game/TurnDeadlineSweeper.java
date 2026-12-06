package com.example.itcardbrawl.game;

import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Ends expired player turns and drops expired invites without waiting for a request, so a turn ends on time even when
 * nobody's tab asks for it (both players are told through {@link TurnTimedOut}). Runs every
 * {@value #DELAY_MS} ms when scheduling is enabled ({@code itcardbrawl.deadline-sweep.enabled}, see
 * {@code config.SchedulingConfig}); tests disable the trigger and call {@link #sweep()} after moving the clock.
 * Requests still check the deadline lazily as a fallback.
 */
@Component
public class TurnDeadlineSweeper {

	static final long DELAY_MS = 500;

	private static final Logger log = LoggerFactory.getLogger(TurnDeadlineSweeper.class);

	private final MatchStore store;

	private final MatchService matchService;

	private final InviteService invites;

	private final RematchService rematches;

	public TurnDeadlineSweeper(MatchStore store, MatchService matchService, InviteService invites, RematchService rematches) {
		this.rematches = rematches;
		this.store = store;
		this.matchService = matchService;
		this.invites = invites;
	}

	@Scheduled(fixedDelay = DELAY_MS)
	public void sweep() {
		// Only matches with a running player turn; expire re-checks the deadline atomically, so a match that changed
		// since the snapshot is left as it is.
		for (UUID matchId : store.timedMatchIds()) {
			try {
				matchService.expire(matchId);
			}
			catch (RuntimeException ex) {
				// One broken match must not stop the sweep for the others.
				log.error("Nie udało się zakończyć tury po upływie limitu czasu w partii {}", matchId, ex);
			}
		}
		invites.expire();
		rematches.expire();
	}

}
