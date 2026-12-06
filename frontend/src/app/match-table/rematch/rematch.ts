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
import { DeckSummary, isDeckUnavailable } from '../../game/deck';
import { DeckService } from '../../game/deck.service';
import { GameService } from '../../game/game.service';
import { MatchView } from '../../game/match';
import { LanguageService } from '../../i18n/language.service';
import { DeckList } from '../../ui/deck-list/deck-list';

@Component({
  selector: 'app-rematch',
  imports: [DeckList],
  templateUrl: './rematch.html',
  styleUrl: './rematch.css',
})
export class Rematch {
  readonly match = input.required<MatchView>();
  readonly received = output<MatchView>();
  private readonly game = inject(GameService);
  private readonly deckService = inject(DeckService);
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
  /** The player's decks; `null` until the list (requested when the pick opens) arrives. */
  protected readonly decks = signal<DeckSummary[] | null>(null);
  /** The deck the offer or accept is being sent with; `null` when nothing is in flight. */
  protected readonly sendingDeckId = signal<string | null>(null);
  /** A cancel is in flight. */
  private readonly cancelling = signal(false);
  protected readonly busy = computed(() => this.sendingDeckId() !== null || this.cancelling());
  protected readonly failed = signal(false);
  /** The picked deck went away or broke after the list was read (404/409 from the server). */
  protected readonly deckUnavailable = signal(false);
  /** The offering player's faction, named by the dictionary. */
  protected readonly factionName = computed(() => {
    const id = this.offer()?.factionId;
    return id ? (this.texts().card.faction[id] ?? id) : '';
  });
  protected readonly retry = signal(0);

  constructor() {
    // Opening the pick (or retrying) starts clean and loads the decks; cleanup cancels a request
    // still in flight. Deck names are the player's own, so a language change needs no refetch.
    effect((cleanup) => {
      if (!this.picking()) return;
      this.retry();
      const request = untracked(() => {
        this.decks.set(null);
        this.failed.set(false);
        this.deckUnavailable.set(false);
        return this.deckService.list().subscribe({
          next: (decks) => this.decks.set(decks),
          error: () => this.failed.set(true),
        });
      });
      cleanup(() => request.unsubscribe());
    });
  }

  protected submit(deckId: string): void {
    if (this.busy()) return;
    const match = this.match();
    this.sendingDeckId.set(deckId);
    this.failed.set(false);
    this.deckUnavailable.set(false);
    const accept = this.incoming();
    const request =
      match.mode === 'PVP'
        ? this.game.rematch(match.matchId, deckId, accept)
        : this.game.startMatch(deckId);
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (view) => {
        this.sendingDeckId.set(null);
        this.choosing.set(false);
        if (view.matchId !== match.matchId || this.match().rematch === match.rematch) {
          this.received.emit(view);
        }
      },
      error: (error: unknown) => {
        this.sendingDeckId.set(null);
        if (isDeckUnavailable(error)) {
          this.deckUnavailable.set(true);
          this.refreshDecks();
        } else {
          this.failed.set(true);
        }
      },
    });
  }

  /**
   * After the server refused the picked deck (deleted or broken meanwhile, e.g. in another tab), a
   * quiet reload of the list: the notice stays, and a failed reload keeps the list as it was.
   */
  private refreshDecks(): void {
    this.deckService
      .list()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: (decks) => this.decks.set(decks), error: () => undefined });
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
    this.cancelling.set(true);
    this.game
      .cancelRematch(this.match().matchId, leave)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.cancelling.set(false);
          if (leave) lobby();
        },
        error: () => {
          this.cancelling.set(false);
          if (leave) lobby();
          else this.failed.set(true);
        },
      });
  }
}
