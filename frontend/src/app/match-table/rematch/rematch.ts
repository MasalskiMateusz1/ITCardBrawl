import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { switchMap } from 'rxjs';
import { firstValidDeckOf, isDeckUnavailable } from '../../game/deck';
import { DeckService } from '../../game/deck.service';
import { GameService } from '../../game/game.service';
import { FactionSummary, MatchView } from '../../game/match';
import { LanguageService } from '../../i18n/language.service';
import { FactionPicker } from '../../ui/faction-picker/faction-picker';

@Component({
  selector: 'app-rematch',
  imports: [FactionPicker],
  templateUrl: './rematch.html',
  styleUrl: './rematch.css',
})
export class Rematch {
  readonly match = input.required<MatchView>();
  readonly received = output<MatchView>();
  private readonly game = inject(GameService);
  private readonly decks = inject(DeckService);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly languageService = inject(LanguageService);
  protected readonly texts = this.languageService.texts;
  protected readonly choosing = signal(false);
  protected readonly offer = computed(() => this.match().rematch);
  protected readonly incoming = computed(
    () => this.offer()?.state === 'OFFERED' && !this.offer()?.byMe,
  );
  protected readonly closed = computed(() => this.offer()?.reason === 'LEFT');
  protected readonly picking = computed(
    () => !this.closed() && (this.incoming() || this.choosing()),
  );
  protected readonly factions = signal<FactionSummary[]>([]);
  protected readonly selected = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly failed = signal(false);
  /** The player has no valid deck of the chosen faction (until the panel gets its own deck pick). */
  protected readonly noDeck = signal(false);
  protected readonly factionName = computed(
    () =>
      this.factions().find((f) => f.id === this.offer()?.factionId)?.name ??
      this.offer()?.factionId,
  );
  protected readonly retry = signal(0);

  constructor() {
    // Opening the picker (or retrying) starts from a clean choice.
    effect(() => {
      if (!this.picking()) return;
      this.retry();
      untracked(() => {
        this.selected.set(null);
        this.failed.set(false);
        this.noDeck.set(false);
      });
    });
    // The factions, fetched again on a language change (the board has a language switch), keeping
    // the choice; cleanup cancels a request still in flight.
    effect((cleanup) => {
      if (!this.picking()) return;
      this.retry();
      this.languageService.language();
      const request = this.game.factions().subscribe({
        next: (factions) => this.factions.set(factions),
        error: () => this.failed.set(true),
      });
      cleanup(() => request.unsubscribe());
    });
  }

  protected submit(): void {
    const faction = this.selected();
    if (!faction || this.busy()) return;
    const match = this.match();
    this.busy.set(true);
    this.failed.set(false);
    this.noDeck.set(false);
    const accept = this.incoming();
    const request = this.decks.list().pipe(
      firstValidDeckOf(faction),
      switchMap((deckId) =>
        match.mode === 'PVP'
          ? this.game.rematch(match.matchId, deckId, accept)
          : this.game.startMatch(deckId),
      ),
    );
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (view) => {
        this.busy.set(false);
        this.choosing.set(false);
        if (view.matchId !== match.matchId || this.match().rematch === match.rematch) {
          this.received.emit(view);
        }
      },
      error: (error: unknown) => {
        this.busy.set(false);
        if (isDeckUnavailable(error)) {
          this.noDeck.set(true);
        } else {
          this.failed.set(true);
        }
      },
    });
  }

  cancel(leave: boolean): void {
    if (this.busy()) return;
    const lobby = () => void this.router.navigateByUrl('/');
    if (
      this.match().mode !== 'PVP' ||
      this.closed() ||
      (!leave && this.offer()?.state !== 'OFFERED')
    ) {
      if (leave) lobby();
      return;
    }
    this.busy.set(true);
    this.game
      .cancelRematch(this.match().matchId, leave)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.busy.set(false);
          if (leave) lobby();
        },
        error: () => {
          this.busy.set(false);
          if (leave) lobby();
          else this.failed.set(true);
        },
      });
  }
}
