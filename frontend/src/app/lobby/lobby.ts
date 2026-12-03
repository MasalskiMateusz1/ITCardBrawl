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
import { BrandMark } from '../ui/brand-mark/brand-mark';
import { Notice } from '../ui/notice/notice';

@Component({
  imports: [BrandMark, LanguageSwitch, Notice, RouterLink],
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
  // Keep the table reachable if the lobby's status request fails.
  protected readonly canResume = toSignal(
    inject(GameService)
      .hasActiveMatch()
      .pipe(catchError(() => of(true))),
  );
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
