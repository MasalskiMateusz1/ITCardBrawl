import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { DeckSummary } from '../../game/deck';
import { LANGUAGE_STORAGE_KEY, LanguageService } from '../../i18n/language.service';
import { DeckList } from './deck-list';

/** A valid developers deck, a valid testers deck and a testers deck the catalog broke. */
const DECKS: DeckSummary[] = [
  { id: 'deck-dev', name: 'Moja talia', factionId: 'developers', cardCount: 30, valid: true },
  { id: 'deck-tst', name: 'Testerzy', factionId: 'testers', cardCount: 30, valid: true },
  { id: 'deck-old', name: 'Stara', factionId: 'testers', cardCount: 29, valid: false },
];

describe('DeckList', () => {
  beforeEach(() => {
    // Polish before LanguageService is created (jsdom reports navigator.language = en-US).
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'pl');
    TestBed.configureTestingModule({ imports: [DeckList], providers: [provideRouter([])] });
  });

  afterEach(() => {
    localStorage.clear();
  });

  async function render(
    decks: DeckSummary[] = DECKS,
    busyDeckId: string | null = null,
  ): Promise<ComponentFixture<DeckList>> {
    const fixture = TestBed.createComponent(DeckList);
    fixture.componentRef.setInput('decks', decks);
    fixture.componentRef.setInput('busyDeckId', busyDeckId);
    fixture.componentRef.setInput('action', 'Graj');
    fixture.componentRef.setInput('busyLabel', 'Rozpoczynanie…');
    await fixture.whenStable();
    return fixture;
  }

  function buttons(fixture: ComponentFixture<DeckList>): HTMLButtonElement[] {
    return Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button.deck'),
    );
  }

  function button(fixture: ComponentFixture<DeckList>, name: string): HTMLButtonElement {
    const found = buttons(fixture).find(
      (candidate) => candidate.getAttribute('aria-label') === name,
    );
    expect(found, `deck "${name}"`).toBeDefined();
    return found!;
  }

  it('lists every deck with its name, faction, card count and the action', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('ul')?.getAttribute('aria-label')).toBe('Twoje talie');
    expect(buttons(fixture).map((candidate) => candidate.getAttribute('aria-label'))).toEqual([
      'Graj: Moja talia',
      'Graj: Testerzy',
      'Graj: Stara',
    ]);
    const mine = button(fixture, 'Graj: Moja talia');
    expect(mine.type).toBe('button');
    expect(mine.getAttribute('data-faction')).toBe('developers');
    expect(mine.querySelector('.name')?.textContent).toBe('Moja talia');
    expect(mine.querySelector('.faction')?.textContent).toBe('Developerzy');
    expect(mine.querySelector('.count')?.textContent).toBe('30/30');
    expect(mine.querySelector('.pill')?.textContent).toBe('Graj');
    expect(mine.disabled).toBe(false);
  });

  it('emits the id of a picked deck', async () => {
    const fixture = await render();
    const picked: string[] = [];
    fixture.componentInstance.picked.subscribe((id) => picked.push(id));

    button(fixture, 'Graj: Testerzy').click();

    expect(picked).toEqual(['deck-tst']);
  });

  it('disables an invalid deck with a hint and no pill, and never emits it', async () => {
    const fixture = await render();
    const picked: string[] = [];
    fixture.componentInstance.picked.subscribe((id) => picked.push(id));
    const old = button(fixture, 'Graj: Stara');

    expect(old.disabled).toBe(true);
    expect(old.querySelector('.pill')).toBeNull();
    expect(old.querySelector('.count')?.classList).toContain('short');
    const hint = old.querySelector('.hint');
    expect(hint?.textContent).toBe('Nie spełnia zasad — popraw ją w „Moje talie”.');
    expect(old.getAttribute('aria-describedby')).toBe(hint?.id);
    expect(button(fixture, 'Graj: Testerzy').hasAttribute('aria-describedby')).toBe(false);

    old.click();
    expect(picked).toEqual([]);
  });

  it('disables every deck while one pick is in flight and labels the busy one', async () => {
    const fixture = await render(DECKS, 'deck-dev');
    const picked: string[] = [];
    fixture.componentInstance.picked.subscribe((id) => picked.push(id));

    expect(buttons(fixture).every((candidate) => candidate.disabled)).toBe(true);
    const busy = button(fixture, 'Rozpoczynanie…: Moja talia');
    expect(busy.querySelector('.pill')?.textContent).toBe('Rozpoczynanie…');
    expect(button(fixture, 'Graj: Testerzy').querySelector('.pill')?.textContent).toBe('Graj');

    button(fixture, 'Graj: Testerzy').click();
    expect(picked).toEqual([]);
  });

  it('links to My decks', async () => {
    const element = (await render()).nativeElement as HTMLElement;

    const link = element.querySelector('a.manage');
    expect(link?.textContent).toBe('Zarządzaj taliami');
    expect(link?.getAttribute('href')).toBe('/decks');
  });

  it('shows the empty text, and still the link, when there are no decks', async () => {
    const element = (await render([])).nativeElement as HTMLElement;

    expect(element.querySelector('ul')).toBeNull();
    expect(element.querySelector('.empty')?.textContent).toBe('Nie masz jeszcze żadnej talii.');
    expect(element.querySelector('a.manage')).not.toBeNull();
  });

  it('follows the language', async () => {
    const fixture = await render();
    TestBed.inject(LanguageService).setLanguage('en');
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    expect(button(fixture, 'Graj: Moja talia').querySelector('.faction')?.textContent).toBe(
      'Developers',
    );
    expect(element.querySelector('ul')?.getAttribute('aria-label')).toBe('Your decks');
    expect(element.querySelector('.hint')?.textContent).toBe(
      'Breaks the rules — fix it in My decks.',
    );
    expect(element.querySelector('a.manage')?.textContent).toBe('Manage decks');
  });
});
