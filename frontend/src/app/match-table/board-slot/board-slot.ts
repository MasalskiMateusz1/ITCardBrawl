import { Component, input } from '@angular/core';

/**
 * Wraps one board character's card button. A Guard character (`guard`, from its effective
 * keywords) stands on a shield plate that peeks out around the card's sides and bottom; while an
 * attacker is aimed and the backend offers it as a target (`aimed`) the plate lights up, so it reads
 * "hit this first". Decorative: the button's accessible name already names Guard. A legal attack
 * or event target (`target`) gets the attack-coloured ring; other cards stay un-highlighted. A
 * trapped character (`trapped`, from the view, so it survives a reload) is wrapped in chains until
 * the trap expires; they shatter while the character breaks free (`data-fx="break-free"` on the
 * board item). Decorative too: the card's compact line already says "trapped".
 */
@Component({
  selector: 'app-board-slot',
  styleUrl: './board-slot.css',
  template: `
    @if (guard()) {
      <span class="shield" aria-hidden="true"></span>
    }
    <ng-content />
    @if (trapped()) {
      <span class="chains" aria-hidden="true"></span>
    }
  `,
  host: {
    '[class.guard]': 'guard()',
    '[class.aimed]': 'guard() && aimed()',
    '[class.target]': 'target()',
    '[class.trapped]': 'trapped()',
  },
})
export class BoardSlot {
  readonly guard = input(false);
  readonly aimed = input(false);
  readonly target = input(false);
  readonly trapped = input(false);
}
