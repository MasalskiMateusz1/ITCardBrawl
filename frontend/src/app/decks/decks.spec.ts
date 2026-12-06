import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { DeckSummary } from '../game/deck';
import { FactionSummary } from '../game/match';
import { LANGUAGE_STORAGE_KEY, LanguageService } from '../i18n/language.service';
import { Decks } from './decks';

const DECKS: DeckSummary[] = [
  { id: 'deck-1', name: 'Szybki atak', factionId: 'developers', cardCount: 30, valid: true },
  { id: 'deck-2', name: 'Stara talia', factionId: 'testers', cardCount: 29, valid: false },
];

const FACTIONS: FactionSummary[] = [
  {
    id: 'developers',
    name: 'Developerzy',
    description: 'Budują szybko.',
    keywords: [],
    showcase: [],
  },
  {
    id: 'testers',
    name: 'Testerzy',
    description: 'Znajdują każdy błąd.',
    keywords: [],
    showcase: [],
  },
];

describe('Decks', () => {
  let httpTesting: HttpTestingController;

  beforeEach(async () => {
    // Polish before LanguageService is created (jsdom reports navigator.language = en-US).
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'pl');
    await TestBed.configureTestingModule({
      imports: [Decks],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();

    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
    localStorage.clear();
  });

  async function render(): Promise<ComponentFixture<Decks>> {
    const fixture = TestBed.createComponent(Decks);
    await fixture.whenStable();
    return fixture;
  }

  async function renderWithDecks(decks = DECKS): Promise<ComponentFixture<Decks>> {
    const fixture = await render();
    httpTesting.expectOne({ method: 'GET', url: '/api/decks' }).flush(decks);
    await fixture.whenStable();
    return fixture;
  }

  function element(fixture: ComponentFixture<Decks>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function row(fixture: ComponentFixture<Decks>, name: string): HTMLElement {
    const found = Array.from(element(fixture).querySelectorAll<HTMLElement>('li.deck')).find(
      (candidate) => candidate.querySelector('.name')?.textContent?.trim() === name,
    );
    expect(found, `row "${name}"`).toBeDefined();
    return found!;
  }

  function button(scope: HTMLElement, text: string): HTMLButtonElement {
    const found = Array.from(scope.querySelectorAll('button')).find(
      (candidate) => candidate.textContent?.trim() === text,
    );
    expect(found, `button "${text}"`).toBeDefined();
    return found!;
  }

  async function deleteDeck(fixture: ComponentFixture<Decks>, name: string): Promise<void> {
    button(row(fixture, name), 'Usuń').click();
    await fixture.whenStable();
    button(row(fixture, name), 'Tak, usuń').click();
    await fixture.whenStable();
  }

  it('shows a loading status until the decks arrive', async () => {
    const fixture = await render();

    const loading = element(fixture).querySelector('p.loading');
    expect(loading?.getAttribute('role')).toBe('status');
    expect(loading?.textContent).toContain('Wczytywanie talii…');
    expect(element(fixture).querySelector('ul.list')).toBeNull();

    httpTesting.expectOne({ method: 'GET', url: '/api/decks' }).flush(DECKS);
    await fixture.whenStable();

    expect(element(fixture).querySelector('p.loading')).toBeNull();
    expect(element(fixture).querySelectorAll('li.deck').length).toBe(2);
  });

  it('lists each deck with its name, faction accent, card count and Edit link', async () => {
    const fixture = await renderWithDecks();

    expect(element(fixture).querySelector('h1')?.textContent).toContain('Moje talie');
    const deck = row(fixture, 'Szybki atak');
    expect(deck.getAttribute('data-faction')).toBe('developers');
    expect(deck.querySelector('.faction')?.textContent?.trim()).toBe('Developerzy');
    const count = deck.querySelector('.count');
    expect(count?.textContent?.trim()).toBe('30/30');
    expect(count?.getAttribute('aria-label')).toBe('30 z 30 kart');
    const edit = deck.querySelector('a.edit');
    expect(edit?.getAttribute('href')).toBe('/decks/deck-1');
    expect(edit?.getAttribute('aria-label')).toBe('Edytuj talię Szybki atak');
    expect(deck.querySelector('app-notice')).toBeNull();
  });

  it('warns on a deck that no longer meets the rules', async () => {
    const fixture = await renderWithDecks();

    const notice = row(fixture, 'Stara talia').querySelector('app-notice');
    expect(notice?.classList).toContain('warning');
    expect(notice?.textContent).toContain('Ta talia nie spełnia już zasad — otwórz ją i popraw.');
    expect(row(fixture, 'Stara talia').querySelector('.count')?.textContent?.trim()).toBe('29/30');
  });

  it('shows an alert when the decks fail to load', async () => {
    const fixture = await render();

    httpTesting
      .expectOne({ method: 'GET', url: '/api/decks' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();

    const notice = element(fixture).querySelector('app-notice');
    expect(notice?.getAttribute('role')).toBe('alert');
    expect(notice?.textContent).toContain('Nie udało się wczytać talii — odśwież stronę.');
    expect(element(fixture).querySelector('ul.list')).toBeNull();
  });

  it('shows the empty text when the player has no decks', async () => {
    const fixture = await renderWithDecks([]);

    expect(element(fixture).querySelector('p.empty')?.textContent).toContain(
      'Nie masz jeszcze żadnej talii.',
    );
  });

  it('asks before deleting and can be cancelled without a request', async () => {
    const fixture = await renderWithDecks();

    const deck = row(fixture, 'Szybki atak');
    expect(deck.querySelector('button.delete')?.getAttribute('aria-label')).toBe(
      'Usuń talię Szybki atak',
    );
    button(deck, 'Usuń').click();
    await fixture.whenStable();

    expect(deck.textContent).toContain('Usunąć talię „Szybki atak”?');
    expect(button(deck, 'Tak, usuń').classList).toContain('btn-danger');
    button(deck, 'Anuluj').click();
    await fixture.whenStable();

    expect(deck.querySelector('button.confirm')).toBeNull();
    expect(deck.querySelector('button.delete')).not.toBeNull();
  });

  it('deletes the deck after the confirm and drops its row', async () => {
    const fixture = await renderWithDecks();

    await deleteDeck(fixture, 'Szybki atak');
    httpTesting.expectOne({ method: 'DELETE', url: '/api/decks/deck-1' }).flush(null, {
      status: 204,
      statusText: 'No Content',
    });
    await fixture.whenStable();

    expect(element(fixture).querySelectorAll('li.deck').length).toBe(1);
    expect(element(fixture).textContent).not.toContain('Szybki atak');
  });

  it('shows the last-deck notice on 409 LAST_DECK and keeps the deck', async () => {
    const fixture = await renderWithDecks([DECKS[0]]);

    await deleteDeck(fixture, 'Szybki atak');
    httpTesting
      .expectOne({ method: 'DELETE', url: '/api/decks/deck-1' })
      .flush(
        { code: 'LAST_DECK', message: 'Nie można usunąć ostatniej talii', problems: null },
        { status: 409, statusText: 'Conflict' },
      );
    await fixture.whenStable();

    const notice = element(fixture).querySelector('app-notice');
    expect(notice?.classList).toContain('warning');
    expect(notice?.textContent).toContain('Nie możesz usunąć ostatniej talii.');
    expect(row(fixture, 'Szybki atak').querySelector('button.delete')).not.toBeNull();
  });

  it('shows an alert when a delete fails for another reason', async () => {
    const fixture = await renderWithDecks();

    await deleteDeck(fixture, 'Stara talia');
    httpTesting
      .expectOne({ method: 'DELETE', url: '/api/decks/deck-2' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();

    const notice = element(fixture).querySelector('app-notice.danger');
    expect(notice?.textContent).toContain('Nie udało się usunąć talii — spróbuj ponownie.');
    expect(element(fixture).querySelectorAll('li.deck').length).toBe(2);
  });

  it('asks for the faction of a new deck and opens the editor with it', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = await renderWithDecks();

    button(element(fixture), 'Nowa talia').click();
    await fixture.whenStable();
    expect(element(fixture).querySelector('.new-deck p.loading')?.textContent).toContain(
      'Wczytywanie frakcji…',
    );
    httpTesting.expectOne({ method: 'GET', url: '/api/factions' }).flush(FACTIONS);
    await fixture.whenStable();

    expect(element(fixture).querySelector('.new-deck h2')?.textContent).toContain(
      'Wybierz frakcję nowej talii',
    );
    const tiles = Array.from(
      element(fixture).querySelectorAll<HTMLButtonElement>('button.faction-tile'),
    );
    expect(tiles.map((tile) => tile.getAttribute('aria-label'))).toEqual([
      'Złóż talię: Developerzy',
      'Złóż talię: Testerzy',
    ]);
    expect(navigate).not.toHaveBeenCalled();
    tiles[1].click();

    expect(navigate).toHaveBeenCalledWith(['/decks/new'], { queryParams: { faction: 'testers' } });
  });

  it('closes the faction choice on Cancel', async () => {
    const fixture = await renderWithDecks();

    button(element(fixture), 'Nowa talia').click();
    await fixture.whenStable();
    httpTesting.expectOne({ method: 'GET', url: '/api/factions' }).flush(FACTIONS);
    await fixture.whenStable();
    button(element(fixture), 'Anuluj').click();
    await fixture.whenStable();

    expect(element(fixture).querySelector('button.faction-tile')).toBeNull();
    expect(button(element(fixture), 'Nowa talia')).toBeTruthy();
  });

  it('renders in English when English is chosen', async () => {
    TestBed.inject(LanguageService).setLanguage('en');
    const fixture = await renderWithDecks();

    expect(element(fixture).querySelector('h1')?.textContent).toContain('My decks');
    expect(row(fixture, 'Stara talia').querySelector('.faction')?.textContent?.trim()).toBe(
      'Testers',
    );
    expect(row(fixture, 'Stara talia').textContent).toContain(
      'This deck no longer meets the rules — open it to fix it.',
    );
    expect(button(element(fixture), 'New deck')).toBeTruthy();
  });
});
