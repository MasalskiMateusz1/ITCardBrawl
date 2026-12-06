import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { DeckDetails, DeckPool } from '../game/deck';
import { CardFaceView } from '../game/match';
import { LANGUAGE_STORAGE_KEY, LanguageService } from '../i18n/language.service';
import { DeckEditor } from './deck-editor';

function character(index: number): CardFaceView {
  return {
    cardId: `dev-card-${index}`,
    name: `Karta ${index}`,
    type: 'CHARACTER',
    cost: (index % 6) + 1,
    faction: index > 12 ? 'neutral' : 'developers',
    attack: 2,
    health: 3,
    ability: null,
    duration: null,
    effects: [],
    text: 'Opis.',
  };
}

/** 16 cards × 2 copies: room for a full deck of 30 with one card left over. */
const POOL: DeckPool = {
  factionId: 'developers',
  maxCopies: 2,
  deckSize: 30,
  cards: Array.from({ length: 16 }, (_, index) => character(index + 1)),
};

const POOL_EN: DeckPool = {
  ...POOL,
  cards: POOL.cards.map((card) => ({ ...card, name: card.name.replace('Karta', 'Card') })),
};

/** A deck whose card `old-card` left the catalog: 28 known copies plus 2 unknown ones. */
const INVALID_DECK: DeckDetails = {
  id: 'deck-7',
  name: 'Stara talia',
  factionId: 'developers',
  cards: [
    { cardId: 'old-card', copies: 2 },
    ...POOL.cards.slice(0, 14).map((card) => ({ cardId: card.cardId, copies: 2 })),
  ],
  valid: false,
  problems: [{ code: 'UNKNOWN_CARD', cardId: 'old-card' }],
};

@Component({ template: '' })
class DeckList {}

describe('DeckEditor', () => {
  let httpTesting: HttpTestingController;

  beforeEach(async () => {
    // Polish before LanguageService is created (jsdom reports navigator.language = en-US).
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'pl');
    await TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'decks', component: DeckList },
          { path: 'decks/new', component: DeckEditor },
          { path: 'decks/:id', component: DeckEditor },
        ]),
      ],
    }).compileComponents();

    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
    localStorage.clear();
  });

  type Screen = { harness: RouterTestingHarness; element: HTMLElement };

  async function stable(screen: Screen): Promise<void> {
    await screen.harness.fixture.whenStable();
  }

  function expectPool() {
    return httpTesting.expectOne(
      (request) =>
        request.method === 'GET' &&
        request.url === '/api/decks/pool' &&
        request.params.get('factionId') === 'developers',
    );
  }

  /** Opens `/decks/new?faction=developers` and answers the pool. */
  async function openNew(): Promise<Screen> {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/decks/new?faction=developers', DeckEditor);
    expectPool().flush(POOL);
    const screen = { harness, element: harness.routeNativeElement as HTMLElement };
    await stable(screen);
    return screen;
  }

  /** Opens `/decks/deck-7` and answers the deck, then the pool of its faction. */
  async function openInvalid(): Promise<Screen> {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/decks/deck-7', DeckEditor);
    httpTesting.expectOne({ method: 'GET', url: '/api/decks/deck-7' }).flush(INVALID_DECK);
    const screen = { harness, element: harness.routeNativeElement as HTMLElement };
    await stable(screen);
    expectPool().flush(POOL);
    await stable(screen);
    return screen;
  }

  function poolButton(screen: Screen, index: number): HTMLButtonElement {
    return screen.element.querySelectorAll<HTMLButtonElement>('button.pool-card')[index - 1];
  }

  function entries(screen: Screen): string[] {
    return Array.from(screen.element.querySelectorAll('button.entry')).map((entry) =>
      Array.from(entry.children)
        .map((part) => part.textContent?.trim())
        .join(' '),
    );
  }

  function counter(screen: Screen): string {
    return screen.element.querySelector('.counter')?.textContent?.trim() ?? '';
  }

  function saveButton(screen: Screen): HTMLButtonElement {
    return screen.element.querySelector<HTMLButtonElement>('button.save')!;
  }

  async function typeName(screen: Screen, name: string): Promise<void> {
    const input = screen.element.querySelector<HTMLInputElement>('input.name')!;
    input.value = name;
    input.dispatchEvent(new Event('input'));
    await stable(screen);
  }

  /** Two copies of the first 15 pool cards: exactly 30. */
  async function fillDeck(screen: Screen): Promise<void> {
    for (let index = 1; index <= 15; index++) {
      poolButton(screen, index).click();
      poolButton(screen, index).click();
    }
    await stable(screen);
  }

  it('shows the pool with copy badges, an empty deck and a 0/30 counter for a new deck', async () => {
    const screen = await openNew();

    expect(screen.element.querySelector('h1')?.textContent).toContain('Nowa talia');
    expect(screen.element.querySelector('main')?.getAttribute('data-faction')).toBe('developers');
    expect(screen.element.querySelector('.faction-screen-eyebrow')?.textContent).toContain(
      'Developerzy',
    );
    expect(screen.element.querySelectorAll('button.pool-card').length).toBe(16);
    const first = poolButton(screen, 1);
    expect(first.querySelector('app-card')?.classList).toContain('compact');
    expect(first.querySelector('.copies')?.textContent?.trim()).toBe('0/2');
    expect(first.getAttribute('aria-label')).toBe('Dodaj: Karta 1 (w talii 0/2)');
    expect(counter(screen)).toBe('0/30');
    expect(screen.element.querySelector('p.empty')?.textContent).toContain('Talia jest pusta');
    expect(saveButton(screen).disabled).toBe(true);
    expect(screen.element.textContent).toContain('Zapis wymaga nazwy i dokładnie 30 kart.');
  });

  it('adds a copy per click up to the copy limit', async () => {
    const screen = await openNew();

    poolButton(screen, 3).click();
    await stable(screen);
    expect(entries(screen)).toEqual(['4 Karta 3 ×1']);
    expect(counter(screen)).toBe('1/30');

    poolButton(screen, 3).click();
    await stable(screen);
    expect(poolButton(screen, 3).querySelector('.copies')?.textContent?.trim()).toBe('2/2');
    expect(poolButton(screen, 3).disabled).toBe(true);
    poolButton(screen, 3).click();
    await stable(screen);

    expect(entries(screen)).toEqual(['4 Karta 3 ×2']);
    expect(counter(screen)).toBe('2/30');
  });

  it('lists the deck in pool order and removes one copy per click on an entry', async () => {
    const screen = await openNew();

    poolButton(screen, 5).click();
    poolButton(screen, 2).click();
    poolButton(screen, 2).click();
    await stable(screen);
    expect(entries(screen)).toEqual(['3 Karta 2 ×2', '6 Karta 5 ×1']);
    const entry = screen.element.querySelector<HTMLButtonElement>('button.entry')!;
    expect(entry.getAttribute('aria-label')).toBe('Usuń jedną kopię: Karta 2 (w talii: 2)');

    entry.click();
    await stable(screen);
    expect(entries(screen)).toEqual(['3 Karta 2 ×1', '6 Karta 5 ×1']);
    screen.element.querySelector<HTMLButtonElement>('button.entry')!.click();
    await stable(screen);

    expect(entries(screen)).toEqual(['6 Karta 5 ×1']);
    expect(counter(screen)).toBe('1/30');
    expect(poolButton(screen, 2).disabled).toBe(false);
  });

  it('disables every pool card at 30 and enables Save only with a name', async () => {
    const screen = await openNew();

    await fillDeck(screen);

    expect(counter(screen)).toBe('30/30');
    expect(poolButton(screen, 16).disabled).toBe(true);
    expect(poolButton(screen, 16).querySelector('.copies')?.textContent?.trim()).toBe('0/2');
    expect(saveButton(screen).disabled).toBe(true);

    await typeName(screen, '   ');
    expect(saveButton(screen).disabled).toBe(true);
    await typeName(screen, 'Moja talia');
    expect(saveButton(screen).disabled).toBe(false);

    screen.element.querySelector<HTMLButtonElement>('button.entry')!.click();
    await stable(screen);
    expect(counter(screen)).toBe('29/30');
    expect(saveButton(screen).disabled).toBe(true);
    expect(poolButton(screen, 16).disabled).toBe(false);
  });

  it('creates the deck with the trimmed name and returns to the list', async () => {
    const screen = await openNew();
    const navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await fillDeck(screen);
    await typeName(screen, '  Moja talia  ');

    saveButton(screen).click();
    await stable(screen);
    expect(saveButton(screen).textContent).toContain('Zapisywanie…');
    expect(saveButton(screen).disabled).toBe(true);
    const request = httpTesting.expectOne({ method: 'POST', url: '/api/decks' });
    expect(request.request.body).toEqual({
      name: 'Moja talia',
      factionId: 'developers',
      cards: POOL.cards.slice(0, 15).map((card) => ({ cardId: card.cardId, copies: 2 })),
    });
    request.flush(
      { ...INVALID_DECK, id: 'deck-9', name: 'Moja talia', valid: true, problems: [] },
      { status: 201, statusText: 'Created' },
    );

    expect(navigateByUrl).toHaveBeenCalledWith('/decks');
  });

  it.each([
    [409, { code: 'DECK_NAME_TAKEN' }, 'Masz już talię o tej nazwie.'],
    [409, { code: 'DECK_LIMIT' }, 'Masz już najwięcej talii, ile można'],
    [
      400,
      { code: 'DECK_NAME_INVALID', problems: [] },
      'Nazwa talii musi mieć od 1 do 40 znaków, bez znaków niewidocznych.',
    ],
    [
      400,
      { code: 'DECK_REJECTED', problems: [{ code: 'FOREIGN_CARD', cardId: 'dev-card-4' }] },
      'Karta Karta 4 nie należy do tej frakcji — usuń ją z talii.',
    ],
    [
      400,
      { code: 'DECK_REJECTED', problems: [{ code: 'WRONG_SIZE', cardId: null }] },
      'Talia musi mieć dokładnie 30 kart.',
    ],
    [500, 'Server Error', 'Nie udało się zapisać talii — spróbuj ponownie.'],
  ])('maps a %s save error to its message', async (status, body, message) => {
    const screen = await openNew();
    const navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await fillDeck(screen);
    await typeName(screen, 'Moja talia');

    saveButton(screen).click();
    httpTesting
      .expectOne({ method: 'POST', url: '/api/decks' })
      .flush({ message: 'Polski komunikat', ...(body as object) }, { status, statusText: 'Error' });
    await stable(screen);

    expect(navigateByUrl).not.toHaveBeenCalled();
    const notice = screen.element.querySelector('aside app-notice.danger');
    expect(notice?.textContent).toContain(message);
    expect(screen.element.textContent).not.toContain('Polski komunikat');
    expect(saveButton(screen).disabled).toBe(false);

    // An edit clears the stale error.
    screen.element.querySelector<HTMLButtonElement>('button.entry')!.click();
    await stable(screen);
    expect(screen.element.querySelector('aside app-notice.danger')).toBeNull();
  });

  it('opens an invalid deck with its problems and its unknown card as a removable entry', async () => {
    const screen = await openInvalid();

    expect(screen.element.querySelector('h1')?.textContent).toContain('Edycja talii');
    expect(screen.element.querySelector<HTMLInputElement>('input.name')?.value).toBe('Stara talia');
    const warning = screen.element.querySelector('app-notice.warning');
    expect(warning?.textContent).toContain('Ta talia nie spełnia już zasad. Popraw ją i zapisz.');
    expect(warning?.textContent).toContain('Karta old-card już nie istnieje — usuń ją z talii.');
    expect(counter(screen)).toBe('30/30');
    const unknown = screen.element.querySelector<HTMLButtonElement>('button.entry.unknown')!;
    expect(unknown.textContent).toContain('Nieznana karta (old-card)');
    expect(entries(screen).at(-1)).toContain('Nieznana karta (old-card) ×2');

    unknown.click();
    await stable(screen);
    screen.element.querySelector<HTMLButtonElement>('button.entry.unknown')!.click();
    await stable(screen);
    expect(screen.element.querySelector('button.entry.unknown')).toBeNull();
    expect(counter(screen)).toBe('28/30');
    expect(saveButton(screen).disabled).toBe(true);
  });

  it('saves a fixed invalid deck with PUT and without its faction', async () => {
    const screen = await openInvalid();
    const navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

    for (let click = 0; click < 2; click++) {
      screen.element.querySelector<HTMLButtonElement>('button.entry.unknown')!.click();
      await stable(screen);
    }
    poolButton(screen, 15).click();
    poolButton(screen, 16).click();
    await stable(screen);
    expect(counter(screen)).toBe('30/30');
    await typeName(screen, 'Poprawiona');
    saveButton(screen).click();

    const request = httpTesting.expectOne({ method: 'PUT', url: '/api/decks/deck-7' });
    expect(request.request.body.name).toBe('Poprawiona');
    expect(request.request.body.factionId).toBeUndefined();
    expect(request.request.body.cards).toHaveLength(16);
    expect(request.request.body.cards).not.toContainEqual(
      expect.objectContaining({ cardId: 'old-card' }),
    );
    request.flush({ ...INVALID_DECK, valid: true, problems: [] });

    expect(navigateByUrl).toHaveBeenCalledWith('/decks');
  });

  it('shows not found for an unknown or foreign deck', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/decks/nope', DeckEditor);
    httpTesting
      .expectOne({ method: 'GET', url: '/api/decks/nope' })
      .flush({ code: 'DECK_NOT_FOUND' }, { status: 404, statusText: 'Not Found' });
    await harness.fixture.whenStable();

    const element = harness.routeNativeElement as HTMLElement;
    expect(element.querySelector('app-notice.danger')?.textContent).toContain(
      'Ta talia nie istnieje.',
    );
    expect(element.querySelector('.editor')).toBeNull();
  });

  it('asks for a faction again when a new deck has none', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/decks/new', DeckEditor);
    await harness.fixture.whenStable();

    expect(
      (harness.routeNativeElement as HTMLElement).querySelector('app-notice')?.textContent,
    ).toContain('Nieznana frakcja');
  });

  it('shows a loading status, then an alert when the pool fails to load', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/decks/new?faction=developers', DeckEditor);
    const element = harness.routeNativeElement as HTMLElement;
    expect(element.querySelector('p.loading')?.textContent).toContain('Wczytywanie talii…');

    expectPool().flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await harness.fixture.whenStable();

    expect(element.querySelector('app-notice.danger')?.textContent).toContain(
      'Nie udało się wczytać talii — odśwież stronę.',
    );
  });

  it('reloads the localized pool on a language change and keeps the deck', async () => {
    const screen = await openNew();
    poolButton(screen, 1).click();
    await stable(screen);

    TestBed.inject(LanguageService).setLanguage('en');
    await stable(screen);
    expectPool().flush(POOL_EN);
    await stable(screen);

    expect(screen.element.querySelector('h1')?.textContent).toContain('New deck');
    expect(entries(screen)).toEqual(['2 Card 1 ×1']);
    expect(counter(screen)).toBe('1/30');
    expect(poolButton(screen, 1).getAttribute('aria-label')).toBe('Add: Card 1 (1/2 in deck)');
    expect(screen.element.textContent).toContain('Saving needs a name and exactly 30 cards.');
  });
});
