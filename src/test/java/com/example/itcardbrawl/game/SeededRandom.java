package com.example.itcardbrawl.game;

import java.util.SplittableRandom;
import java.util.random.RandomGenerator;

/**
 * A {@link RandomGenerator} a test can reseed, so the {@link MatchFactory} it is injected into deals reproducible
 * decks and starting sides; a failing deal is reproduced from its {@link #seed()}. Every call is synchronized on this
 * instance: enough for {@link MatchFactory}, whose callers already start matches one at a time.
 */
public final class SeededRandom implements RandomGenerator {

	private long seed;

	private SplittableRandom delegate;

	public SeededRandom(long seed) {
		reseed(seed);
	}

	/** Restarts the sequence from {@code seed}. */
	public synchronized void reseed(long seed) {
		this.seed = seed;
		this.delegate = new SplittableRandom(seed);
	}

	/** The seed the current sequence started from. */
	public synchronized long seed() {
		return seed;
	}

	@Override
	public synchronized long nextLong() {
		return delegate.nextLong();
	}

	@Override
	public synchronized int nextInt() {
		return delegate.nextInt();
	}

	@Override
	public synchronized int nextInt(int bound) {
		return delegate.nextInt(bound);
	}

	@Override
	public synchronized int nextInt(int origin, int bound) {
		return delegate.nextInt(origin, bound);
	}

	@Override
	public synchronized long nextLong(long bound) {
		return delegate.nextLong(bound);
	}

	@Override
	public synchronized long nextLong(long origin, long bound) {
		return delegate.nextLong(origin, bound);
	}

	@Override
	public synchronized boolean nextBoolean() {
		return delegate.nextBoolean();
	}

	@Override
	public synchronized double nextDouble() {
		return delegate.nextDouble();
	}

	@Override
	public synchronized String toString() {
		return "SeededRandom[seed=" + seed + "]";
	}

}
