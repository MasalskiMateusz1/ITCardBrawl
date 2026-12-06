import { Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { BudgetView } from '../../game/match';
import { LanguageService } from '../../i18n/language.service';

/**
 * A side's status in the board aside: name (the faction's, or in PvP the other player's name and
 * avatar), stats, and for the player budget pips and an HP bar.
 * The pips a budget gain fills animate in; while the table's `budget` cue runs on the panel
 * (`data-fx="budget"`, set by FxDirective) the budget figure lights up.
 * While the side is a legal attack or event target, `targetLabel` is set and the panel renders a
 * button over itself; otherwise it is a plain region. The graveyard count is a button that opens
 * the side's graveyard overlay; it stays usable while busy, aiming and after the game.
 */
@Component({
  imports: [],
  selector: 'app-status-panel',
  styleUrl: './status-panel.css',
  templateUrl: './status-panel.html',
  host: { '[class.targeting]': 'targeting()', '[class.targetable]': 'targetLabel() !== null' },
})
export class StatusPanel {
  private readonly languageService = inject(LanguageService);

  readonly label = input.required<string>();
  readonly factionId = input.required<string>();
  readonly factionName = input.required<string>();
  /** The other player's name (PvP): shown as the panel's name, the faction below it. */
  readonly playerName = input<string | null>(null);
  /** The other player's avatar (PvP), shown in the avatar frame. */
  readonly avatarUrl = input<string | null>(null);
  readonly hp = input.required<number>();
  readonly maxHp = input.required<number>();
  readonly budget = input.required<BudgetView>();
  readonly deckCount = input.required<number>();
  /** Shown for the opponent only. */
  readonly handCount = input<number | null>(null);
  readonly graveyardCount = input.required<number>();
  /** The side's graveyard overlay is open (`aria-expanded` of the graveyard button). */
  readonly graveyardOpen = input(false);
  /** The player's panel adds budget pips and an HP bar. */
  readonly detailed = input(false);
  /** Accessible name of the target button; `null` renders no button. */
  readonly targetLabel = input<string | null>(null);
  readonly disabled = input(false);
  /** The player is aiming an attack or event (viewfinder cursor). */
  readonly targeting = input(false);
  /**
   * The tutorial's current step talks about the budget: the global `.tutorial-highlight` marks the
   * budget stat (the table's own class bindings can't reach into this template).
   */
  readonly highlightBudget = input(false);

  readonly targeted = output<void>();
  /** The pointer enters (`true`) or leaves (`false`) the target button. */
  readonly targetHover = output<boolean>();
  /** The graveyard button was clicked: open the side's graveyard, or close it when open. */
  readonly graveyardToggle = output<void>();

  protected readonly texts = this.languageService.texts;
  protected readonly hpPercent = computed(() => {
    const max = this.maxHp();
    return max > 0 ? Math.min(100, Math.max(0, (this.hp() / max) * 100)) : 0;
  });
  /** The first pip filled by the latest budget gain (the current budget when it did not grow). */
  private readonly freshFrom = linkedSignal<number, number>({
    source: () => this.budget().current,
    computation: (current, previous) =>
      previous === undefined ? current : Math.min(previous.source, current),
  });
  /** Each pip: filled, or filled by the latest gain (`fresh`, `order` among those: they animate in). */
  protected readonly pips = computed(() => {
    const { current, max } = this.budget();
    const from = this.freshFrom();
    return Array.from({ length: max }, (_, index) => ({
      filled: index < current,
      fresh: index >= from && index < current,
      order: index - from,
    }));
  });
}
