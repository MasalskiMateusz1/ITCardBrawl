package com.example.itcardbrawl.game;

/**
 * Where a tutorial match is in its script ({@link TutorialScript}). It lives on {@link MatchStore.Entry}, next to the
 * deadline, so it changes atomically with the match.
 *
 * @param step the index of the current player step in the script
 * @param completedRounds how many scripted rounds the player has completed
 * @param done the script is over and its farewell has been seen: the match goes on as a plain computer match
 */
public record TutorialProgress(int step, int completedRounds, boolean done) {

	public TutorialProgress {
		if (step < 0 || completedRounds < 0) {
			throw new IllegalArgumentException(
					"Postęp samouczka nie może być ujemny: krok " + step + ", rundy " + completedRounds);
		}
	}

	/** The start of the script: the first step, no round completed. */
	public static TutorialProgress start() {
		return new TutorialProgress(0, 0, false);
	}

	/** The script is still running (its steps restrict the player's moves). */
	public boolean running() {
		return !done;
	}

	public TutorialProgress withStep(int next) {
		return new TutorialProgress(next, completedRounds, done);
	}

	public TutorialProgress withCompletedRounds(int next) {
		return new TutorialProgress(step, next, done);
	}

	/** The script is over and its farewell has been seen. */
	public TutorialProgress finished() {
		return new TutorialProgress(step, completedRounds, true);
	}

}
