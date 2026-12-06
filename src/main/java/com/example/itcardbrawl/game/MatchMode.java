package com.example.itcardbrawl.game;

/**
 * Who plays a match: one human against the computer, two humans against each other, or one human against the computer
 * in the guided tutorial ({@link TutorialScript}), which starts from a staged position and carries
 * {@link TutorialProgress}. Only {@link #PVP} counts as a match between players; a tutorial is a computer match in
 * every other respect.
 */
public enum MatchMode {
	COMPUTER,
	PVP,
	TUTORIAL
}
