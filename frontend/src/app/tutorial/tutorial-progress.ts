import { Injectable, signal } from '@angular/core';

export const TUTORIAL_STORAGE_KEY = 'itcardbrawl.tutorial';
const DONE = 'done';

/**
 * The single place that reads and writes "the tutorial is done or skipped", per browser in
 * localStorage. `done` is a signal read from storage once, like LanguageService, so computeds that
 * read it follow `markDone()`. Unavailable storage (e.g. privacy mode) counts as not done, and
 * marking is a no-op.
 */
@Injectable({ providedIn: 'root' })
export class TutorialProgress {
  private readonly state = signal(readDone());
  readonly done = this.state.asReadonly();

  markDone(): void {
    try {
      localStorage.setItem(TUTORIAL_STORAGE_KEY, DONE);
      this.state.set(true);
    } catch {
      // Storage unavailable: the player is offered the tutorial again on the next visit.
    }
  }
}

function readDone(): boolean {
  try {
    return localStorage.getItem(TUTORIAL_STORAGE_KEY) === DONE;
  } catch {
    return false;
  }
}
