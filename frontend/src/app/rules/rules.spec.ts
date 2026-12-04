import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { routes } from '../app.routes';
import { authGuard } from '../auth.guard';
import { CardFaceView, RulesView } from '../game/match';
import { LANGUAGE_STORAGE_KEY, LanguageService } from '../i18n/language.service';
import { Rules, measureParts } from './rules';

const EXAMPLE_CARD: CardFaceView = {
  cardId: 'tst-manual',
  name: 'Tester manualny',
  type: 'CHARACTER',
  cost: 3,
  faction: 'testers',
  attack: 2,
  health: 5,
  ability: { keyword: 'GUARD', text: 'Przeciwnik musi najpierw zaatakować tę postać.' },
  duration: null,
  effects: [],
  text: 'Przeklikał ścieżkę 47 razy.',
};

/** Numbers deliberately unlike `MatchRules`, so the spec proves they come from the response. */
const RULES: RulesView = {
  maxHp: 31,
  deckSize: 32,
  budgetCap: 11,
  handLimit: 12,
  boardLimit: 6,
  startingHand: 4,
  turnSeconds: 47,
  secondPlayerBonus: 'Gumowa kaczka',
  // Not the artboard order: the screen keeps whatever order the API sends.
  keywords: [
    { keyword: 'ON_PLAY_DAMAGE', name: 'Obrażenia po zagraniu', description: 'Zadaje obrażenia.' },
    { keyword: 'HEAL', name: 'Leczenie po zagraniu', description: 'Przywraca HP.' },
    { keyword: 'GUARD', name: 'Ochrona', description: 'Musi zostać zaatakowana jako pierwsza.' },
    { keyword: 'RUSH', name: 'Szarża', description: 'Atakuje już w turze zagrania.' },
    { keyword: 'OVERTIME', name: 'Nadgodziny', description: 'Zadaje 1 obrażenie.' },
  ],
  exampleCard: EXAMPLE_CARD,
  startingBudget: 2,
  budgetPerTurn: 3,
  drawPerTurn: 2,
};

const RULES_EN: RulesView = {
  ...RULES,
  secondPlayerBonus: 'Rubber duck',
  keywords: [
    { keyword: 'ON_PLAY_DAMAGE', name: 'Damage on play', description: 'Deals damage.' },
    { keyword: 'HEAL', name: 'Heal on play', description: 'Restores HP.' },
    { keyword: 'GUARD', name: 'Guard', description: 'Must be attacked first.' },
    { keyword: 'RUSH', name: 'Rush', description: 'Attacks the turn it is played.' },
    { keyword: 'OVERTIME', name: 'Overtime', description: 'Deals 1 damage.' },
  ],
  exampleCard: { ...EXAMPLE_CARD, name: 'Manual Tester' },
};

describe('Rules', () => {
  let httpTesting: HttpTestingController;

  beforeEach(async () => {
    // Polish before LanguageService is created (jsdom reports navigator.language = en-US).
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'pl');
    await TestBed.configureTestingModule({
      imports: [Rules],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();

    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
    localStorage.clear();
  });

  async function render(): Promise<ComponentFixture<Rules>> {
    const fixture = TestBed.createComponent(Rules);
    await fixture.whenStable();
    return fixture;
  }

  async function renderWithRules(): Promise<ComponentFixture<Rules>> {
    const fixture = await render();
    httpTesting.expectOne({ method: 'GET', url: '/api/rules' }).flush(RULES);
    await fixture.whenStable();
    return fixture;
  }

  function text(fixture: ComponentFixture<Rules>): string {
    return ((fixture.nativeElement as HTMLElement).textContent ?? '').replace(/\s+/g, ' ');
  }

  it('is routed at /rules behind the auth guard', () => {
    const route = routes.find((candidate) => candidate.path === 'rules');
    expect(route?.component).toBe(Rules);
    expect(route?.canActivate).toEqual([authGuard]);
  });

  it('requests the rules on init and shows a loading status until they arrive', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('[role="status"]')?.textContent).toContain('Wczytywanie zasad');
    expect(element.querySelectorAll('section').length).toBe(0);

    httpTesting.expectOne({ method: 'GET', url: '/api/rules' }).flush(RULES);
    await fixture.whenStable();
    expect(element.querySelector('[role="status"]')).toBeNull();
  });

  it('renders one h1 and three panels with h2 titles', async () => {
    const element = (await renderWithRules()).nativeElement as HTMLElement;

    expect(element.querySelectorAll('h1').length).toBe(1);
    expect(element.querySelector('h1')?.textContent).toContain('Zasady gry');
    expect(element.querySelectorAll('section').length).toBe(3);
    expect(Array.from(element.querySelectorAll('h2')).map((h2) => h2.textContent?.trim())).toEqual([
      'Cel gry',
      'Twoja tura',
      'Budowa karty',
      'Słowa kluczowe',
    ]);
  });

  it('renders every rule number from the response', async () => {
    const content = text(await renderWithRules());

    expect(content).toContain('Obie strony zaczynają z 31 HP.');
    expect(content).toContain('Maksymalny budżet rośnie o 3 (najwyżej 11)');
    expect(content).toContain('Dobierasz 2 karty. Przy pełnej ręce (12)');
    expect(content).toContain('Na start każda strona ma w ręce 4 karty.');
    expect(content).toContain('w pierwszej turze budżet 2/2 i nie dobiera karty.');
    expect(content).toContain('masz na nią 47 sekund.');
    expect(content).toContain('Na stole mieści się do 6 Twoich postaci.');
    expect(content).toContain('Druga strona dostaje na start kartę Gumowa kaczka.');
  });

  it('leaves out the bonus card sentence when the response has none', async () => {
    const fixture = await render();
    httpTesting
      .expectOne({ method: 'GET', url: '/api/rules' })
      .flush({ ...RULES, secondPlayerBonus: null });
    await fixture.whenStable();

    expect(text(fixture)).toContain('nie dobiera karty.');
    expect(text(fixture)).not.toContain('Druga strona');
  });

  it('lists the keywords in the order the API sends them, with their definitions', async () => {
    const element = (await renderWithRules()).nativeElement as HTMLElement;

    expect(Array.from(element.querySelectorAll('dt')).map((dt) => dt.textContent?.trim())).toEqual(
      RULES.keywords.map((rule) => rule.name),
    );
    expect(element.querySelectorAll('dd')[2].textContent).toContain(
      'Musi zostać zaatakowana jako pierwsza.',
    );
  });

  it('puts the rules in a main landmark after the header', async () => {
    const element = (await renderWithRules()).nativeElement as HTMLElement;

    const main = element.querySelector('main');
    expect(main?.querySelectorAll('section').length).toBe(3);
    expect(main?.querySelector('h1')).toBeNull();
  });

  it('shows the example card in full with its keyword name from the response', async () => {
    const element = (await renderWithRules()).nativeElement as HTMLElement;

    const card = element.querySelector('app-card');
    expect(card).not.toBeNull();
    expect(card?.classList.contains('compact')).toBe(false);
    expect(card?.getAttribute('data-faction')).toBe('testers');
    expect(card?.querySelector('img')?.getAttribute('src')).toBe('/media/cards/tst-manual.webp');
    expect(card?.textContent).toContain('Tester manualny');
    expect(card?.textContent).toContain('Ochrona');
  });

  it('marks every legend part on the example card with its number', async () => {
    const element = (await renderWithRules()).nativeElement as HTMLElement;

    const markers = Array.from(element.querySelectorAll('.figure .marker'));
    expect(markers.map((marker) => marker.textContent?.trim())).toEqual([
      '1',
      '2',
      '3',
      '4',
      '4',
      '5',
      '6',
      '7',
    ]);
    expect(markers.every((marker) => marker.getAttribute('aria-hidden') === 'true')).toBe(true);
    const legendNumbers = Array.from(element.querySelectorAll('.legend li .num')).map((num) =>
      num.textContent?.trim(),
    );
    expect(legendNumbers).toEqual(['1', '2', '3', '4', '5', '6', '7']);
  });

  it('highlights a part on the card while its legend entry is hovered', async () => {
    const fixture = await renderWithRules();
    const element = fixture.nativeElement as HTMLElement;

    const stats = element.querySelectorAll('.legend li')[3];
    stats.dispatchEvent(new MouseEvent('mouseenter'));
    await fixture.whenStable();
    // Attack and HP share number 4: both badges light up.
    const active = Array.from(element.querySelectorAll('.marker.active'));
    expect(active.map((marker) => marker.textContent?.trim())).toEqual(['4', '4']);
    expect(stats.classList.contains('active')).toBe(true);

    stats.dispatchEvent(new MouseEvent('mouseleave'));
    await fixture.whenStable();
    expect(element.querySelector('.marker.active')).toBeNull();
  });

  it('offers the language switch in the header', async () => {
    const element = (await renderWithRules()).nativeElement as HTMLElement;

    expect(element.querySelector('header app-language-switch [role="group"]')).not.toBeNull();
  });

  it('shows an error alert when the rules fail to load', async () => {
    const fixture = await render();
    httpTesting
      .expectOne({ method: 'GET', url: '/api/rules' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('[role="alert"]')?.textContent).toContain(
      'Nie udało się wczytać zasad — odśwież stronę.',
    );
    expect(element.querySelectorAll('section').length).toBe(0);
    expect(element.querySelector('[role="status"]')).toBeNull();
  });

  it('links back to the menu', async () => {
    const element = (await renderWithRules()).nativeElement as HTMLElement;

    const link = element.querySelector('header a');
    expect(link?.textContent).toContain('Wróć do menu');
    expect(link?.getAttribute('href')).toBe('/');
  });

  it('refetches the rules on a language change and renders them in English', async () => {
    const fixture = await renderWithRules();
    const element = fixture.nativeElement as HTMLElement;

    TestBed.inject(LanguageService).setLanguage('en');
    await fixture.whenStable();
    httpTesting.expectOne({ method: 'GET', url: '/api/rules' }).flush(RULES_EN);
    await fixture.whenStable();

    expect(element.querySelector('h1')?.textContent).toContain('How to play');
    expect(element.querySelector('header a')?.textContent).toContain('Back to menu');
    expect(text(fixture)).toContain('Both sides start with 31 HP.');
    expect(text(fixture)).toContain('you have 47 seconds for it.');
    expect(text(fixture)).toContain('The other side starts with a Rubber duck card.');
    expect(element.querySelector('dt')?.textContent).toContain('Damage on play');
    expect(text(fixture)).toContain('You draw 2 cards.');
    expect(text(fixture)).toContain('Both sides start with 4 cards in hand.');
    expect(text(fixture)).not.toContain('Ochrona');
  });

  it('cancels an in-flight request on rapid language switches and renders only the last', async () => {
    const fixture = await render();
    const language = TestBed.inject(LanguageService);

    language.setLanguage('en');
    await fixture.whenStable();
    language.setLanguage('pl');
    await fixture.whenStable();

    const requests = httpTesting.match({ method: 'GET', url: '/api/rules' });
    expect(requests.length).toBe(3);
    expect(requests[0].cancelled).toBe(true);
    expect(requests[1].cancelled).toBe(true);
    expect(requests[2].cancelled).toBe(false);
    requests[2].flush(RULES);
    await fixture.whenStable();

    expect(text(fixture)).toContain('Ochrona');
  });

  it('drops the Polish rules when the refetch after switching fails', async () => {
    const fixture = await renderWithRules();
    const element = fixture.nativeElement as HTMLElement;

    TestBed.inject(LanguageService).setLanguage('en');
    await fixture.whenStable();
    httpTesting
      .expectOne({ method: 'GET', url: '/api/rules' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();

    expect(element.querySelectorAll('section').length).toBe(0);
    expect(text(fixture)).not.toContain('Ochrona');
    expect(element.querySelector('[role="alert"]')?.textContent).toContain(
      'Could not load the rules — refresh the page.',
    );
  });
});

describe('measureParts', () => {
  function box(left: number, top: number, width: number, height: number): DOMRect {
    return new DOMRect(left, top, width, height);
  }

  it('places each badge on its part relative to the figure and skips parts the card lacks', () => {
    const figure = document.createElement('div');
    figure.innerHTML = '<span class="cost"></span><h3 class="name"></h3><div class="art"></div>';
    figure.getBoundingClientRect = () => box(100, 50, 200, 300);
    const rects: Record<string, DOMRect> = {
      cost: box(110, 60, 20, 20),
      name: box(140, 60, 150, 20),
      art: box(110, 90, 180, 100),
    };
    for (const part of Array.from(figure.children)) {
      part.getBoundingClientRect = () => rects[part.className];
    }

    expect(measureParts(figure)).toEqual([
      { number: 1, x: 10, y: 10 },
      { number: 2, x: 190, y: 20 },
      { number: 3, x: 190, y: 90 },
    ]);
  });

  it('puts the stats badges on the outer side of attack and HP, and flavour on its top corner', () => {
    const figure = document.createElement('div');
    figure.innerHTML =
      '<span class="stat attack"></span><span class="stat hp"></span><p class="text"></p>';
    figure.getBoundingClientRect = () => box(100, 50, 200, 300);
    const rects: Record<string, DOMRect> = {
      'stat attack': box(90, 330, 30, 30),
      'stat hp': box(280, 330, 30, 30),
      text: box(120, 300, 160, 30),
    };
    for (const part of Array.from(figure.children)) {
      part.getBoundingClientRect = () => rects[part.className];
    }

    expect(measureParts(figure)).toEqual([
      { number: 4, x: -10, y: 295 },
      { number: 4, x: 210, y: 295 },
      { number: 7, x: 180, y: 250 },
    ]);
  });
});
