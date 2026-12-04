import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CardFaceView, FactionSummary } from '../../game/match';
import { RULES } from '../../game/rules';
import { LANGUAGE_STORAGE_KEY } from '../../i18n/language.service';
import { FactionTile } from './faction-tile';

function card(cardId: string, type: CardFaceView['type']): CardFaceView {
  return {
    cardId,
    name: cardId,
    type,
    cost: 2,
    faction: 'testers',
    attack: type === 'CHARACTER' ? 2 : null,
    health: type === 'CHARACTER' ? 3 : null,
    ability: null,
    duration: type === 'EVENT' ? 0 : null,
    effects: [],
    text: 'Opis.',
  };
}

const TESTERS: FactionSummary = {
  id: 'testers',
  name: 'Testerzy',
  description: 'Znajdują każdy błąd.',
  keywords: ['Ochrona', 'Szarża'],
  showcase: [
    card('tst-qa-lead', 'CHARACTER'),
    card('tst-intern', 'CHARACTER'),
    card('tst-edge-case', 'EVENT'),
  ],
};

@Component({
  imports: [FactionTile],
  template: `
    <button
      appFactionTile
      [faction]="faction"
      [pillLabel]="pillLabel()"
      [accessibleName]="'Zagraj jako ' + faction.name"
      [disabled]="disabled()"
      [busyLabel]="busyLabel()"
      (click)="clicks = clicks + 1"
    ></button>
  `,
})
class Host {
  readonly faction = TESTERS;
  readonly disabled = signal(false);
  readonly pillLabel = signal<string | null>('Zagraj');
  readonly busyLabel = signal<string | null>(null);
  clicks = 0;
}

describe('FactionTile', () => {
  let fixture: ComponentFixture<Host>;

  beforeEach(async () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'pl');
    await TestBed.configureTestingModule({ imports: [Host] }).compileComponents();
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
  });

  afterEach(() => localStorage.clear());

  function tile(): HTMLButtonElement {
    return (fixture.nativeElement as HTMLElement).querySelector('button')!;
  }

  it('is a faction-tinted button named by its accessible name', () => {
    expect(tile().type).toBe('button');
    expect(tile().classList).toContain('faction-tile');
    expect(tile().getAttribute('data-faction')).toBe('testers');
    expect(tile().getAttribute('aria-label')).toBe('Zagraj jako Testerzy');
  });

  it('renders the name, the pill, the description, the keyword chips and the deck line', () => {
    expect(tile().querySelector('.name')?.textContent).toBe('Testerzy');
    expect(tile().querySelector('.play')?.textContent?.trim()).toBe('Zagraj');
    expect(tile().querySelector('.description')?.textContent).toBe('Znajdują każdy błąd.');
    expect(
      Array.from(tile().querySelectorAll('.keywords .keyword')).map((chip) => chip.textContent),
    ).toEqual(['Ochrona', 'Szarża']);
    expect(tile().querySelector('.deck')?.textContent).toContain(`${RULES.deckSize} kart`);
  });

  it('shows one full and two compact showcase cards, hidden from assistive tech', () => {
    const showcase = tile().querySelector('.showcase')!;
    expect(showcase.getAttribute('aria-hidden')).toBe('true');
    const cards = Array.from(showcase.querySelectorAll('app-card'));
    expect(cards.map((element) => element.classList.contains('compact'))).toEqual([
      false,
      true,
      true,
    ]);
    expect(tile().querySelector('a, button, input, [tabindex]')).toBeNull();
  });

  it('shows the busy label in the pill instead of the pill label', async () => {
    fixture.componentInstance.busyLabel.set('Tworzenie…');
    await fixture.whenStable();

    expect(tile().querySelector('.play')?.textContent?.trim()).toBe('Tworzenie…');
  });

  it('shows no pill without a pill label until its action is in flight', async () => {
    fixture.componentInstance.pillLabel.set(null);
    await fixture.whenStable();
    expect(tile().querySelector('.play')).toBeNull();

    fixture.componentInstance.busyLabel.set('Rozpoczynanie…');
    await fixture.whenStable();
    expect(tile().querySelector('.play')?.textContent?.trim()).toBe('Rozpoczynanie…');
  });

  it('emits clicks while enabled and none while disabled', async () => {
    tile().click();
    expect(fixture.componentInstance.clicks).toBe(1);

    fixture.componentInstance.disabled.set(true);
    await fixture.whenStable();
    expect(tile().disabled).toBe(true);
    tile().click();

    expect(fixture.componentInstance.clicks).toBe(1);
  });
});
