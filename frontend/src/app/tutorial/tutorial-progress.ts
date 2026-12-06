import { Injectable } from '@angular/core';

export const TUTORIAL_STORAGE_KEY = 'itcardbrawl.tutorial';
const DONE = 'done';

/**
 * The single place that reads and writes "the tutorial is done or skipped", per browser in
 * localStorage. Unavailable storage (e.g. privacy mode) counts as not done, and marking is a no-op.
 */
@Injectable({ providedIn: 'root' })
export class TutorialProgress {
  done(): boolean {
    try {
      return localStorage.getItem(TUTORIAL_STORAGE_KEY) === DONE;
    } catch {
      return false;
    }
  }

  markDone(): void {
    try {
      localStorage.setItem(TUTORIAL_STORAGE_KEY, DONE);
    } catch {
      // Storage unavailable: the player is offered the tutorial again on the next visit.
    }
  }
}
