import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, finalize, of } from 'rxjs';
import { AuthService } from '../auth.service';
import { GameService } from '../game/game.service';
import { RULES } from '../game/rules';
import { LanguageSwitch } from '../i18n/language-switch';
import { LanguageService } from '../i18n/language.service';
import { TutorialProgress } from '../tutorial/tutorial-progress';
import { BrandMark } from '../ui/brand-mark/brand-mark';
import { Notice } from '../ui/notice/notice';
import { TutorialPrompt } from './tutorial-prompt/tutorial-prompt';

@Component({
  imports: [BrandMark, LanguageSwitch, Notice, RouterLink, TutorialPrompt],
  selector: 'app-lobby',
  styleUrl: './lobby.css',
  templateUrl: './lobby.html',
})
export class Lobby {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly queryParamMap = toSignal(inject(ActivatedRoute).queryParamMap);

  protected readonly texts = inject(LanguageService).texts;
  protected readonly user = this.authService.user;
  protected readonly rules = RULES;
  /** The user chip's stand-in for a missing avatar: the name's first character. */
  protected readonly initial = computed(() =>
    ([...(this.user()?.displayName ?? '')][0] ?? '').toLocaleUpperCase(),
  );
  private readonly game = inject(GameService);
  private readonly tutorialProgress = inject(TutorialProgress);
  // Keep the table reachable if the lobby's status request fails.
  protected readonly canResume = toSignal(
    this.game.hasActiveMatch().pipe(catchError(() => of(true))),
  );
  /**
   * The first-time tutorial prompt: once the status request says there is nothing to resume, and
   * only while the tutorial is neither done nor skipped. A player with a match to resume (e.g. back
   * from a tutorial) gets Resume instead of a prompt that would restart the lesson.
   */
  protected readonly offerTutorial = computed(
    () => this.canResume() === false && !this.tutorialProgress.done(),
  );
  protected readonly startingTutorial = signal(false);
  /** Why the tutorial did not start (a flag, not text): a match with a friend (409) or anything else. */
  protected readonly tutorialError = signal<'pvp' | 'failed' | null>(null);
  /** A flag, not text — the message is taken from the dictionary at render time. */
  protected readonly logoutFailed = signal(false);
  protected readonly loggingOut = signal(false);
  /** Why the invite screen sent the host back (`?invite=expired|cancelled`), if it did. */
  protected readonly inviteMessage = computed(() => {
    switch (this.queryParamMap()?.get('invite')) {
      case 'expired':
        return this.texts().lobby.inviteExpired;
      case 'cancelled':
        return this.texts().lobby.inviteCancelled;
      default:
        return null;
    }
  });

  /** The prompt's Play and the menu entry: start the tutorial and open it on the table. */
  protected startTutorial(): void {
    if (this.startingTutorial()) {
      return;
    }
    this.tutorialError.set(null);
    this.startingTutorial.set(true);
    this.game
      .startTutorial()
      .pipe(finalize(() => this.startingTutorial.set(false)))
      .subscribe({
        next: (match) => {
          // The table takes this response instead of its first GET /current.
          this.game.setStartedMatch(match);
          void this.router.navigateByUrl('/match');
        },
        error: (error: unknown) => {
          const status = error instanceof HttpErrorResponse ? error.status : null;
          // A 401 is handled by authInterceptor, which redirects to /sign-in.
          if (status !== 401) {
            this.tutorialError.set(status === 409 ? 'pvp' : 'failed');
          }
        },
      });
  }

  protected logout(): void {
    this.logoutFailed.set(false);
    this.loggingOut.set(true);
    this.authService
      .logout()
      .pipe(finalize(() => this.loggingOut.set(false)))
      .subscribe({
        next: () => void this.router.navigateByUrl('/sign-in?logout'),
        error: (error: unknown) => {
          // A 401 is handled by authInterceptor, which redirects to /sign-in.
          if (!(error instanceof HttpErrorResponse && error.status === 401)) {
            this.logoutFailed.set(true);
          }
        },
      });
  }
}
