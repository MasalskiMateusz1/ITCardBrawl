package com.example.itcardbrawl.game;

import java.io.Serial;

/** The player is already in a PvP match in progress, so they cannot start or join another match. */
public class PvpMatchInProgressException extends RuntimeException {

	@Serial
	private static final long serialVersionUID = 1L;

	public PvpMatchInProgressException(String message) {
		super(message);
	}

}
