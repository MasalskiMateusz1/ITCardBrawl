package com.example.itcardbrawl.game;

import java.io.Serial;

/** A player tried to join their own invite; the SPA tells them to send the link to a friend instead. */
public class OwnInviteException extends RuntimeException {

	@Serial
	private static final long serialVersionUID = 1L;

	public OwnInviteException(String message) {
		super(message);
	}

}
