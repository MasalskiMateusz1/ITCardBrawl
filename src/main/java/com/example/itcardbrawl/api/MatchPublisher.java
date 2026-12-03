package com.example.itcardbrawl.api;

/** Pushes match updates and move errors to a single player (all of their WebSocket sessions). */
public interface MatchPublisher {

	/** Sends {@code push} to {@code /user/{playerKey}/queue/match}. */
	void publish(String playerKey, MatchPush push);

	/** Sends {@code error} to {@code /user/{playerKey}/queue/errors}. */
	void error(String playerKey, MatchError error);

}
