package com.example.itcardbrawl.api;

import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;

/** {@link MatchPublisher} over the STOMP broker's user destinations, which are keyed by the player key. */
@Component
public class StompMatchPublisher implements MatchPublisher {

	static final String MATCH_QUEUE = "/queue/match";

	static final String ERROR_QUEUE = "/queue/errors";

	private final SimpMessagingTemplate messaging;

	public StompMatchPublisher(SimpMessagingTemplate messaging) {
		this.messaging = messaging;
	}

	@Override
	public void publish(String playerKey, MatchPush push) {
		messaging.convertAndSendToUser(playerKey, MATCH_QUEUE, push);
	}

	@Override
	public void error(String playerKey, MatchError error) {
		messaging.convertAndSendToUser(playerKey, ERROR_QUEUE, error);
	}

}
