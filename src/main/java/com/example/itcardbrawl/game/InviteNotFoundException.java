package com.example.itcardbrawl.game;

import java.io.Serial;

/** There is no live invite with the given code (it never existed, was used, cancelled or has expired). */
public class InviteNotFoundException extends RuntimeException {

	@Serial
	private static final long serialVersionUID = 1L;

	public InviteNotFoundException(String message) {
		super(message);
	}

}
