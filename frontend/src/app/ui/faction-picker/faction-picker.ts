import { Component, input, output } from '@angular/core';
import { FactionSummary } from '../../game/match';

/**
 * The faction choice of a new deck on My decks: one radio per faction with its name and
 * description. (The match starts pick a deck with `ui/deck-list` instead.) Presentational: the
 * screen owns the factions and the choice; covered by `decks.spec.ts`.
 */
@Component({
  selector: 'app-faction-picker',
  styleUrl: './faction-picker.css',
  template: `
    <fieldset>
      <legend>{{ legend() }}</legend>
      @for (faction of factions(); track faction.id) {
        <label>
          <input
            type="radio"
            name="faction"
            [value]="faction.id"
            [checked]="selected() === faction.id"
            (change)="selectedChange.emit(faction.id)"
          />
          <strong>{{ faction.name }}</strong>
          <span>{{ faction.description }}</span>
        </label>
      }
    </fieldset>
  `,
})
export class FactionPicker {
  readonly legend = input.required<string>();
  readonly factions = input.required<FactionSummary[]>();
  readonly selected = input<string | null>(null);

  readonly selectedChange = output<string>();
}
