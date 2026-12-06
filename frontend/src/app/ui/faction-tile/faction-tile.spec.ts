import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FactionSummary } from '../../game/match';
import { LANGUAGE_STORAGE_KEY } from '../../i18n/language.service';
import { FactionTile } from './faction-tile';

const DEVELOPERS: FactionSummary = {
  id: 'developers',
  name: 'Developerzy',
  description: 'Piszą kod szybciej, niż ktokolwiek zdąży go przetestować.',
  keywords: ['Obrażenia po zagraniu', 'Szarża'],
  showcase: [
    {
      cardId: 'dev-tech-lead',
      name: 'Tech Lead',
      type: 'CHARACTER',
      cost: 10,
      faction: 'developers',
      attack: 7,
      health: 8,
      ability: { keyword: 'ON_PLAY_DAMAGE', text: 'Po zagraniu: zadaj 4 obrażenia' },
      duration: null,
      effects: [],
      text: 'Ostatni commit: 2019.',
    },
    {
      cardId: 'dev-junior',
      name: 'Junior Developer',
      type: 'CHARACTER',
      cost: 1,
      faction: 'developers',
      attack: 1,
      health: 1,
      ability: { keyword: 'RUSH', text: 'Szarża' },
      duration: null,
      effects: [],
      text: '',
    },
  ],
};

@Component({
  imports: [FactionTile],
  template: `<button
    appFactionTile
    [faction]="faction()"
    pillLabel="Złóż talię"
    accessibleName="Złóż talię: Developerzy"
    (click)="clicks = clicks + 1"
  ></button>`,
})
class Host {
  readonly faction = signal(DEVELOPERS);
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

  afterEach(() => {
    localStorage.clear();
  });

  function tile(): HTMLButtonElement {
    return (fixture.nativeElement as HTMLElement).querySelector('button.faction-tile')!;
  }

  it('is one button named by its action, in the faction colours', () => {
    expect(tile().type).toBe('button');
    expect(tile().getAttribute('aria-label')).toBe('Złóż talię: Developerzy');
    expect(tile().dataset['faction']).toBe('developers');
  });

  it('shows the name, pill, description and keyword chips', () => {
    expect(tile().querySelector('.name')?.textContent).toBe('Developerzy');
    expect(tile().querySelector('.pill')?.textContent).toBe('Złóż talię');
    expect(tile().querySelector('.description')?.textContent).toContain('Piszą kod szybciej');
    const chips = Array.from(tile().querySelectorAll('.keyword')).map((chip) => chip.textContent);
    expect(chips).toEqual(['Obrażenia po zagraniu', 'Szarża']);
  });

  it('shows only the headline showcase card, compact and hidden from assistive tech', () => {
    const cards = tile().querySelectorAll('app-card');
    expect(cards.length).toBe(1);
    expect(cards[0].querySelector('.name')?.textContent).toBe('Tech Lead');
    expect(tile().querySelector('.showcase')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('shows no card and no chips when the faction has none', async () => {
    fixture.componentInstance.faction.set({ ...DEVELOPERS, keywords: [], showcase: [] });
    await fixture.whenStable();

    expect(tile().querySelector('app-card')).toBeNull();
    expect(tile().querySelector('.keywords')).toBeNull();
  });

  it('passes the click to the screen', () => {
    tile().click();
    expect(fixture.componentInstance.clicks).toBe(1);
  });
});
