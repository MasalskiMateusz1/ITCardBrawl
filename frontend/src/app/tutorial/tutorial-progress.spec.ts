import { computed } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TUTORIAL_STORAGE_KEY, TutorialProgress } from './tutorial-progress';

describe('TutorialProgress', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('is not done until marked, then done under its key', () => {
    const progress = TestBed.inject(TutorialProgress);
    expect(progress.done()).toBe(false);

    progress.markDone();

    expect(progress.done()).toBe(true);
    expect(localStorage.getItem(TUTORIAL_STORAGE_KEY)).toBe('done');
    expect(TUTORIAL_STORAGE_KEY).toBe('itcardbrawl.tutorial');
  });

  it('is a signal: a computed over it follows markDone', () => {
    const progress = TestBed.inject(TutorialProgress);
    const offer = computed(() => !progress.done());
    expect(offer()).toBe(true);

    progress.markDone();

    expect(offer()).toBe(false);
  });

  it('ignores any other stored value', () => {
    localStorage.setItem(TUTORIAL_STORAGE_KEY, 'yes');

    expect(TestBed.inject(TutorialProgress).done()).toBe(false);
  });

  it('treats unavailable storage as not done and marks nothing', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage unavailable');
    });
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage unavailable');
    });
    const progress = TestBed.inject(TutorialProgress);

    expect(progress.done()).toBe(false);
    expect(() => progress.markDone()).not.toThrow();
    expect(setItem).toHaveBeenCalledWith(TUTORIAL_STORAGE_KEY, 'done');
  });
});
