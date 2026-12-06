import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { FakeMatchTransport } from '../game/fake-match-transport';
import { AuthService } from '../auth.service';
import { GameService } from '../game/game.service';
import {
  Action,
  ActiveEvent,
  BoardCharacter,
  EffectView,
  EndReason,
  GraveyardCard,
  HandCard,
  LogEntry,
  MatchView,
  PlayedEvent,
  ReplayStep,
  Side,
  Target,
  TutorialStepId,
  TutorialView,
} from '../game/match';
import { MatchTransport } from '../game/match-transport';
import { LANGUAGE_STORAGE_KEY, LanguageService } from '../i18n/language.service';
import { TutorialProgress } from '../tutorial/tutorial-progress';
import { FxPlayer } from './fx/fx-player';
import { MatchTable } from './match-table';

/** How long the fixture's first replay step is shown (its `fxMs`), and the second one. */
const FIRST_STEP_MS = 2000;
const STEP_MS = 1000;
/**
 * The whole playback of endTurnResponse(), the last step included: it plays over the final view
 * before the countdown starts.
 */
const PLAYBACK_MS = FIRST_STEP_MS + STEP_MS + STEP_MS;

const MATCH_ID = '00000000-0000-0000-0000-000000000001';

const GUARD = { keyword: 'GUARD', text: 'Ochrona: musi zostać zaatakowana pierwsza' } as const;

const BUFF: EffectView = {
  kind: 'ATTACK',
  scope: 'TARGET',
  amount: 2,
  text: 'Wybrana postać: +2 ataku',
};

const GAIN: EffectView = {
  kind: 'BUDGET_GAIN',
  scope: 'SELF',
  amount: 2,
  text: 'Dodaj 2 do budżetu w tej turze',
};

/** Hand cards without legality; `hand()` adds it the way the backend would. */
const CARDS: Omit<HandCard, 'playable' | 'targets'>[] = [
  {
    instanceId: 1,
    cardId: 'dev-1',
    name: 'Junior Dev',
    type: 'CHARACTER',
    cost: 1,
    text: 'Pisze kod.',
    neutral: false,
    attack: 1,
    health: 2,
    ability: null,
    duration: null,
    effects: [],
    requiresTarget: false,
    faction: 'developers',
  },
  {
    instanceId: 2,
    cardId: 'dev-2',
    name: 'Senior Dev',
    type: 'CHARACTER',
    cost: 3,
    text: 'Refaktoryzuje.',
    neutral: false,
    attack: 3,
    health: 4,
    ability: null,
    duration: null,
    effects: [],
    requiresTarget: false,
    faction: 'developers',
  },
  {
    instanceId: 3,
    cardId: 'dev-3',
    name: 'Hotfix',
    type: 'EVENT',
    cost: 2,
    text: 'Gasi pożar.',
    neutral: false,
    attack: null,
    health: null,
    ability: null,
    duration: 2,
    effects: [BUFF],
    requiresTarget: true,
    faction: 'developers',
  },
  {
    instanceId: 4,
    cardId: 'neu-1',
    name: 'Kawa',
    type: 'EVENT',
    cost: 5,
    text: 'Dodaje energii.',
    neutral: true,
    attack: null,
    health: null,
    ability: null,
    duration: 0,
    effects: [GAIN],
    requiresTarget: false,
    faction: 'neutral',
  },
  {
    instanceId: 5,
    cardId: 'neu-2',
    name: 'Stażysta',
    type: 'CHARACTER',
    cost: 4,
    text: 'Uczy się.',
    neutral: true,
    attack: 2,
    health: 3,
    ability: GUARD,
    duration: null,
    effects: [],
    requiresTarget: false,
    faction: 'neutral',
  },
];

/**
 * The hand as the backend sends it: a card is playable on the player's turn when it is affordable;
 * the targeted event gets `eventTargets`.
 */
function hand(budget: number, active: Side = 'PLAYER', eventTargets: Target[] = []): HandCard[] {
  return CARDS.map((card) => ({
    ...card,
    playable: active === 'PLAYER' && card.cost <= budget,
    targets: card.requiresTarget ? eventTargets : [],
  }));
}

const HAND = hand(1);

function character(
  instanceId: number,
  name: string,
  overrides: Partial<BoardCharacter> = {},
): BoardCharacter {
  return {
    instanceId,
    cardId: `card-${instanceId}`,
    name,
    attack: 2,
    health: 3,
    damage: 0,
    canAttack: true,
    ability: null,
    baseAttack: overrides.attack ?? 2,
    baseHealth: overrides.health ?? 3,
    keywords: [],
    trapped: false,
    attackTargets: [],
    cost: 2,
    faction: 'developers',
    ...overrides,
  };
}

function matchView(active: Side = 'PLAYER'): MatchView {
  return {
    matchId: MATCH_ID,
    version: 0,
    status: 'IN_PROGRESS',
    turn: { number: 1, active, timeLimitSeconds: null, bonusSeconds: 0 },
    player: {
      faction: { id: 'developers', name: 'Developerzy' },
      hp: 30,
      maxHp: 30,
      budget: { current: 1, max: 1 },
      deckCount: 25,
      hand: hand(1, active),
      board: [],
      activeEvents: [],
      graveyardCount: 0,
      lastEvent: null,
      graveyard: [],
    },
    opponent: {
      faction: { id: 'testers', name: 'Testerzy' },
      hp: 30,
      maxHp: 30,
      budget: { current: 0, max: 0 },
      deckCount: 24,
      handCount: 6,
      board: [],
      activeEvents: [],
      graveyardCount: 0,
      lastEvent: null,
      graveyard: [],
      profile: null,
    },
    result: null,
    log: [],
    replay: [],
    actions: [],
    fxMs: 0,
    mode: 'COMPUTER',
    tutorial: null,
  };
}

const OPPONENT_PLAYER: Target = { kind: 'PLAYER', instanceId: null, side: 'OPPONENT' };
const PLAYER_SELF: Target = { kind: 'PLAYER', instanceId: null, side: 'PLAYER' };

function characterTarget(instanceId: number): Target {
  return { kind: 'CHARACTER', instanceId, side: null };
}

/**
 * A view mid-game: the player has an attacker on the board, the opponent two characters. With Guard
 * the backend allows only the Guard character as an attack target.
 */
function boardView(opponentGuard = false, eventTargets: Target[] = []): MatchView {
  const match = matchView();
  return {
    ...match,
    turn: { number: 5, active: 'PLAYER', timeLimitSeconds: null, bonusSeconds: 0 },
    player: {
      ...match.player,
      budget: { current: 3, max: 3 },
      hand: hand(3, 'PLAYER', eventTargets),
      board: [
        character(10, 'Tech Lead', {
          attack: 4,
          health: 5,
          damage: 2,
          attackTargets: opponentGuard
            ? [characterTarget(21)]
            : [OPPONENT_PLAYER, characterTarget(20), characterTarget(21)],
        }),
      ],
    },
    opponent: {
      ...match.opponent,
      board: [
        character(20, 'QA Junior', { canAttack: false }),
        character(21, 'QA Lead', {
          canAttack: false,
          ability: opponentGuard ? GUARD : null,
          keywords: opponentGuard ? ['GUARD'] : [],
        }),
      ],
    },
  };
}

/** boardView() with the "Hotfix" event (instance 3) targeting Tech Lead, QA Lead or the opponent. */
function targetView(): MatchView {
  return boardView(false, [characterTarget(10), characterTarget(21), OPPONENT_PLAYER]);
}

const HOTFIX_PLAYED: PlayedEvent = { instanceId: 3, name: 'Hotfix', effects: [BUFF] };

function finishedView(winner: Side, reason: EndReason): MatchView {
  const match = matchView();
  return {
    ...match,
    status: 'FINISHED',
    player: { ...match.player, hp: winner === 'PLAYER' ? 26 : -3 },
    result: { winner, reason },
  };
}

describe('MatchTable', () => {
  let httpTesting: HttpTestingController;
  /** Moves and resyncs go through the transport; the table itself makes no HTTP call. */
  let transport: FakeMatchTransport;

  beforeEach(async () => {
    // Polish before LanguageService is created (jsdom reports navigator.language = en-US).
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'pl');
    transport = new FakeMatchTransport();
    await TestBed.configureTestingModule({
      imports: [MatchTable],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: MatchTransport, useValue: transport },
      ],
    }).compileComponents();

    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    // Restore shared state first, so a failing verify() cannot leak fake timers or the locale.
    vi.useRealTimers();
    localStorage.clear();
    transport.verify();
    httpTesting.verify();
  });

  async function render(): Promise<ComponentFixture<MatchTable>> {
    const fixture = TestBed.createComponent(MatchTable);
    await fixture.whenStable();
    return fixture;
  }

  async function renderFixture(match: MatchView): Promise<ComponentFixture<MatchTable>> {
    const fixture = await render();
    transport.expectResync().reply(match);
    await fixture.whenStable();
    return fixture;
  }

  async function renderWithMatch(match: MatchView = matchView()): Promise<HTMLElement> {
    const fixture = await renderFixture(match);
    return fixture.nativeElement as HTMLElement;
  }

  function text(element: Element | null): string {
    return element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  function button(root: ParentNode, selector: string): HTMLButtonElement {
    const found = root.querySelector<HTMLButtonElement>(selector);
    expect(found).not.toBeNull();
    return found!;
  }

  /** The hand `<li>` items (the Card's own `article.card` sits inside them). */
  function handCards(element: HTMLElement): Element[] {
    return Array.from(element.querySelectorAll('.hand > li.card'));
  }

  /** The card button inside a board or hand `<li>`. */
  function cardButton(item: Element): HTMLButtonElement {
    return button(item, '.card-action');
  }

  function playButtons(element: HTMLElement): HTMLButtonElement[] {
    return handCards(element).map(cardButton);
  }

  function characterButtons(
    element: HTMLElement,
    side: 'player' | 'opponent',
  ): HTMLButtonElement[] {
    return Array.from(element.querySelectorAll(`.zone.${side} .board .character`)).map(cardButton);
  }

  /** The target button of a status panel; `null` while that player is no legal target. */
  function statusTarget(
    element: HTMLElement,
    side: 'player' | 'opponent',
  ): HTMLButtonElement | null {
    return element.querySelector<HTMLButtonElement>(`.status.${side} .status-target`);
  }

  /**
   * Move buttons only: the language switch, the graveyard buttons and the overlays' close buttons
   * are no moves.
   */
  function moveButtons(element: HTMLElement): HTMLButtonElement[] {
    return Array.from(element.querySelectorAll<HTMLButtonElement>('button')).filter(
      (candidate) =>
        candidate.closest('app-language-switch, app-board-overlay') === null &&
        !candidate.classList.contains('graveyard-open'),
    );
  }

  function label(element: Element | null): string | null {
    return element?.getAttribute('aria-label') ?? null;
  }

  /** The card name on the enlarged hover card, `null` while none is shown. */
  function hoverCard(element: HTMLElement): string | null {
    const card = element.querySelector('app-hover-card app-card');
    return card === null ? null : text(card.querySelector('.name'));
  }

  async function hover(fixture: ComponentFixture<MatchTable>, item: Element, over = true) {
    item.dispatchEvent(new MouseEvent(over ? 'mouseenter' : 'mouseleave'));
    await fixture.whenStable();
  }

  it('renders the five hand cards as compact cards with name, cost, compact line and art', async () => {
    const element = await renderWithMatch();

    const cards = handCards(element);
    expect(cards.length).toBe(5);
    expect(cards[0].querySelector('app-card')?.classList).toContain('compact');
    expect(text(cards[0].querySelector('.name'))).toBe('Junior Dev');
    expect(label(cards[0].querySelector('.cost'))).toBe('Koszt 1');
    expect(text(cards[0].querySelector('.line'))).toBe('Postać');
    expect(cards[0].querySelector('img')?.getAttribute('src')).toBe('/media/cards/dev-1.webp');
    expect(text(cards[2].querySelector('.name'))).toBe('Hotfix');
    expect(label(cards[2].querySelector('.cost'))).toBe('Koszt 2');
    expect(text(cards[2].querySelector('.line'))).toBe('2 tury');
  });

  it('shows the HP of both sides, opponent card counts and budgets', async () => {
    const element = await renderWithMatch();

    const opponent = element.querySelector('.status.opponent')!;
    const player = element.querySelector('.status.player')!;
    expect(text(opponent)).toContain('Testerzy');
    expect(text(opponent.querySelector('.hp dd'))).toBe('30/30');
    expect(text(opponent.querySelector('.budget dd'))).toBe('0/0');
    expect(text(opponent.querySelector('.hand-count dd'))).toBe('6');
    expect(text(opponent.querySelector('.deck-count dd'))).toBe('24');
    expect(text(player)).toContain('Developerzy');
    expect(text(player.querySelector('.hp dd'))).toBe('30/30');
    expect(text(player.querySelector('.budget dd'))).toBe('1/1');
    expect(text(player.querySelector('.budget dt'))).toBe('Budżet');
    expect(text(player.querySelector('.deck-count dd'))).toBe('25');
    expect(player.querySelectorAll('.pip').length).toBe(1);
    expect(player.querySelector('.hp-bar')).not.toBeNull();
  });

  it('gives neutral hand cards the neutral faction look', async () => {
    const element = await renderWithMatch();

    const neutralNames = handCards(element)
      .filter((card) => card.querySelector('app-card')?.getAttribute('data-faction') === 'neutral')
      .map((card) => text(card.querySelector('.name')));
    expect(neutralNames).toEqual(['Kawa', 'Stażysta']);
  });

  it('shows the turn label when the player is active', async () => {
    const element = await renderWithMatch(matchView('PLAYER'));

    expect(text(element.querySelector('.turn'))).toBe('Tura 1 — Twoja tura');
  });

  it('shows the turn label when the opponent is active', async () => {
    const element = await renderWithMatch(matchView('OPPONENT'));

    expect(text(element.querySelector('.turn'))).toBe('Tura 1 — tura przeciwnika');
  });

  it('navigates to /new-match when there is no current match (404)', async () => {
    const navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = await render();

    transport.expectResync().fail('NOT_FOUND');
    await fixture.whenStable();

    expect(navigateByUrl).toHaveBeenCalledWith('/new-match');
    expect((fixture.nativeElement as HTMLElement).querySelector('.message')).toBeNull();
  });

  it('shows an error and does not navigate when loading fails with 500', async () => {
    const navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = await render();

    transport.expectResync().fail('FAILED');
    await fixture.whenStable();

    expect(navigateByUrl).not.toHaveBeenCalled();
    const message = (fixture.nativeElement as HTMLElement).querySelector('.message');
    expect(text(message)).toBe('Nie udało się wczytać partii — spróbuj ponownie.');
    expect(message?.getAttribute('role')).toBe('alert');
    expect((fixture.nativeElement as HTMLElement).querySelector('app-board-skeleton')).toBeNull();
  });

  it('shows the board skeleton with a loading status while the match is loading', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;

    const status = element.querySelector('app-board-skeleton [role="status"]');
    expect(text(status)).toBe('Ładowanie partii…');
    expect(element.querySelectorAll('app-board-skeleton .slot').length).toBe(10);

    transport.expectResync().reply(matchView());
    await fixture.whenStable();
    expect(element.querySelector('app-board-skeleton')).toBeNull();
    expect(element.querySelector('.zone.player')).not.toBeNull();
  });

  it('grows the board past 1600×900 by the tighter viewport ratio, and never shrinks it', async () => {
    const size = { width: window.innerWidth, height: window.innerHeight };
    const resize = (width: number, height: number) => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
      window.dispatchEvent(new Event('resize'));
    };
    try {
      resize(1366, 768);
      const fixture = await renderFixture(matchView());
      const host = fixture.nativeElement as HTMLElement;
      const scale = () => host.style.getPropertyValue('--ui-scale');
      expect(scale()).toBe('1');

      resize(1920, 1080);
      await fixture.whenStable();
      expect(scale()).toBe('1.2');

      // Ultrawide: the height limits the growth, the extra width goes to the main column.
      resize(3440, 1440);
      await fixture.whenStable();
      expect(scale()).toBe('1.6');
    } finally {
      resize(size.width, size.height);
    }
  });

  it('links back to the lobby from the top of the right aside, next to the language switch', async () => {
    const element = await renderWithMatch();

    // The top-right corner: the first thing in the right aside, above the battle log.
    expect(element.querySelector('.aside.right')?.firstElementChild?.classList).toContain(
      'aside-top',
    );

    const link = element.querySelector('.aside-top a.exit');
    expect(text(link)).toBe('Wyjdź do menu');
    expect(link?.getAttribute('href')).toBe('/');
    expect(element.querySelector('.aside-top app-language-switch')).not.toBeNull();
  });

  it('renders in English when English is chosen', async () => {
    TestBed.inject(LanguageService).setLanguage('en');

    const element = await renderWithMatch(matchViewEn());

    expect(text(element.querySelector('.turn'))).toBe('Turn 1 — your turn');
    expect(element.querySelector('.opponent')?.getAttribute('aria-label')).toBe('Opponent');
    expect(element.querySelector('.player')?.getAttribute('aria-label')).toBe('You');
    expect(text(element.querySelector('.opponent h2'))).toBe('Opponent: Testers');
    expect(text(element.querySelector('.player h2'))).toBe('You: Developers');
    expect(text(element.querySelector('.status.opponent .hp dt'))).toBe('HP');
    expect(text(element.querySelector('.status.opponent .budget dt'))).toBe('Budget');
    expect(text(element.querySelector('.status.opponent .hand-count dt'))).toBe('Cards in hand');
    expect(text(element.querySelector('.status.opponent .deck-count dt'))).toBe('Cards in deck');
    expect(text(element.querySelector('.hand-heading'))).toBe('Your hand');
    const cards = handCards(element);
    expect(label(cards[0].querySelector('.cost'))).toBe('Cost 1');
    expect(text(cards[0].querySelector('.line'))).toBe('Character');
    expect(text(cards[2].querySelector('.line'))).toBe('2 turns');
    expect(label(playButtons(element)[0])).toBe('Play: Junior Dev');
    expect(text(element.querySelector('.end-turn'))).toBe('End turn');
    expect(text(element.querySelector('a.exit'))).toBe('Exit to menu');
  });

  it('refetches the current match once on a language change and renders it in English', async () => {
    const fixture = await render();
    transport.expectResync().reply(matchView());
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(text(element.querySelector('.turn'))).toBe('Tura 1 — Twoja tura');

    TestBed.inject(LanguageService).setLanguage('en');
    await fixture.whenStable();
    transport.expectResync().reply(matchViewEn());
    await fixture.whenStable();

    expect(text(element.querySelector('.turn'))).toBe('Turn 1 — your turn');
    expect(text(element.querySelector('.player h2'))).toBe('You: Developers');
    const cards = handCards(element);
    expect(cards.length).toBe(5);
    expect(text(cards[0].querySelector('.line'))).toBe('Character');
    await hover(fixture, cards[0]);
    expect(text(element.querySelector('app-hover-card .text'))).toBe('Writes code.');
  });

  // The transport cancels a superseded resync (see stomp-match-transport.spec.ts).
  it('resyncs on each rapid language switch and renders only the last', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;
    const language = TestBed.inject(LanguageService);

    language.setLanguage('en');
    await fixture.whenStable();
    language.setLanguage('pl');
    await fixture.whenStable();

    const resyncs = transport.matchResyncs();
    expect(resyncs.length).toBe(3);
    expect(resyncs[0].cancelled).toBe(true);
    expect(resyncs[1].cancelled).toBe(true);
    expect(resyncs[2].cancelled).toBe(false);
    resyncs[2].reply(matchView());
    await fixture.whenStable();

    expect(text(element.querySelector('.turn'))).toBe('Tura 1 — Twoja tura');
    expect(text(element.querySelector('.player h2'))).toContain('Developerzy');
  });

  it('drops the Polish table when the refetch after switching to English fails', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;
    transport.expectResync().reply(matchView());
    await fixture.whenStable();
    expect(handCards(element).length).toBe(5);

    TestBed.inject(LanguageService).setLanguage('en');
    await fixture.whenStable();
    transport.expectResync().fail('FAILED');
    await fixture.whenStable();

    expect(handCards(element).length).toBe(0);
    expect(element.textContent).not.toContain('Developerzy');
    expect(element.textContent).toContain('Could not load the match — please try again.');
  });

  it('shows a load error in English after switching from Polish', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;
    transport.expectResync().fail('FAILED');
    await fixture.whenStable();
    expect(element.textContent).toContain('Nie udało się wczytać partii — spróbuj ponownie.');

    TestBed.inject(LanguageService).setLanguage('en');
    await fixture.whenStable();

    expect(element.textContent).toContain('Could not load the match — please try again.');
    transport.expectResync().fail('FAILED');
    await fixture.whenStable();
    expect(element.textContent).toContain('Could not load the match — please try again.');
  });

  it('plays a card with the current turn and renders the returned board', async () => {
    const fixture = await renderFixture(matchView());
    const element = fixture.nativeElement as HTMLElement;

    playButtons(element)[0].click();
    await fixture.whenStable();

    const request = transport.expectSend('play');
    expect(request.move).toEqual({
      kind: 'play',
      matchId: MATCH_ID,
      turn: 1,
      instanceId: 1,
      target: null,
    });
    const after = matchView();
    request.reply({
      ...after,
      player: {
        ...after.player,
        budget: { current: 0, max: 1 },
        hand: HAND.slice(1),
        board: [character(1, 'Junior Dev', { attack: 1, health: 2, canAttack: false })],
      },
    });
    await fixture.whenStable();

    const board = Array.from(element.querySelectorAll('.player .board .character'));
    expect(board.length).toBe(1);
    expect(text(board[0].querySelector('.name'))).toBe('Junior Dev');
    expect(text(board[0].querySelector('.stat.attack'))).toBe('1');
    expect(text(board[0].querySelector('.stat.hp'))).toBe('2');
    expect(element.querySelectorAll('.player .board .slot').length).toBe(4);
    expect(handCards(element).length).toBe(4);
    expect(text(element.querySelector('.status.player .budget dd'))).toBe('0/1');
  });

  it('disables "Zagraj" for a card that costs too much', async () => {
    const element = await renderWithMatch();

    const buttons = playButtons(element);
    expect(label(buttons[0])).toBe('Zagraj: Junior Dev');
    expect(buttons[0].disabled).toBe(false);
    expect(buttons[1].disabled).toBe(true);
    expect(buttons[2].disabled).toBe(true);
  });

  it("disables 'Zagraj' and 'Zakończ turę' on the opponent's turn", async () => {
    const element = await renderWithMatch(matchView('OPPONENT'));

    expect(playButtons(element).every((candidate) => candidate.disabled)).toBe(true);
    expect(button(element, '.end-turn').disabled).toBe(true);
  });

  it('disables "Zagraj" for a card the backend marks as not playable', async () => {
    const match = matchView();
    const element = await renderWithMatch({
      ...match,
      player: {
        ...match.player,
        budget: { current: 5, max: 5 },
        hand: hand(5).map((card) => (card.instanceId === 1 ? { ...card, playable: false } : card)),
      },
    });

    const buttons = playButtons(element);
    expect(buttons[0].disabled).toBe(true); // affordable, but e.g. the board is full
    expect(buttons[2].disabled).toBe(false);
  });

  it('plays an event without a target at once with target null', async () => {
    const match = matchView();
    const fixture = await renderFixture({
      ...match,
      player: { ...match.player, budget: { current: 5, max: 5 }, hand: hand(5) },
    });
    const element = fixture.nativeElement as HTMLElement;

    playButtons(element)[3].click();
    await fixture.whenStable();

    expect(element.querySelector('.cancel-target')).toBeNull();
    const request = transport.expectSend('play');
    expect(request.move).toEqual({
      kind: 'play',
      matchId: MATCH_ID,
      turn: 1,
      instanceId: 4,
      target: null,
    });
    request.reply(matchView());
    await fixture.whenStable();
  });

  it('shows stats and event duration on the hand cards, ability and effects in the preview', async () => {
    const fixture = await renderFixture(matchView());
    const element = fixture.nativeElement as HTMLElement;

    const cards = handCards(element);
    expect(text(cards[0].querySelector('.stat.attack'))).toBe('1');
    expect(text(cards[0].querySelector('.stat.hp'))).toBe('2');
    expect(text(cards[2].querySelector('.line'))).toBe('2 tury');
    expect(cards[2].querySelector('.stat')).toBeNull();
    expect(text(cards[3].querySelector('.line'))).toBe('Natychmiast');
    expect(text(cards[4].querySelector('.line'))).toBe('Ochrona');

    await hover(fixture, cards[2]);
    expect(Array.from(element.querySelectorAll('app-hover-card .effect')).map(text)).toEqual([
      'Wybrana postać: +2 ataku',
    ]);
    await hover(fixture, cards[3]);
    expect(Array.from(element.querySelectorAll('app-hover-card .effect')).map(text)).toEqual([
      'Dodaj 2 do budżetu w tej turze',
    ]);
    await hover(fixture, cards[0]);
    expect(element.querySelector('app-hover-card .effect')).toBeNull();
    await hover(fixture, cards[4]);
    expect(text(element.querySelector('app-hover-card .ability'))).toBe(
      'Ochrona: musi zostać zaatakowana pierwsza',
    );
  });

  it('renders boards with remaining HP, active events, graveyard and negative player HP', async () => {
    const match = boardView();
    const fixture = await renderFixture({
      ...match,
      player: {
        ...match.player,
        hp: -3,
        graveyardCount: 2,
        activeEvents: [
          {
            instanceId: 30,
            cardId: 'ev',
            name: 'Sprint',
            turnsLeft: 2,
            effects: [BUFF],
            targetName: 'Tech Lead',
            cost: 3,
            faction: 'neutral',
          },
        ],
      },
      opponent: {
        ...match.opponent,
        graveyardCount: 4,
        activeEvents: [
          {
            instanceId: 31,
            cardId: 'ev2',
            name: 'Code Freeze',
            turnsLeft: 1,
            effects: [
              { kind: 'RUSH', scope: 'OWN_BOARD', amount: 0, text: 'Własne postacie: Szarża' },
            ],
            targetName: null,
            cost: 4,
            faction: 'testers',
          },
        ],
      },
    });

    const element = fixture.nativeElement as HTMLElement;
    const player = element.querySelector('.zone.player')!;
    const opponent = element.querySelector('.zone.opponent')!;
    expect(text(element.querySelector('.status.player .hp dd'))).toBe('-3/30');
    expect(text(player.querySelector('.character .stat.attack'))).toBe('4');
    expect(text(player.querySelector('.character .stat.hp'))).toBe('3');
    expect(text(element.querySelector('.status.player .graveyard dd'))).toBe('2');
    expect(text(element.querySelector('.status.opponent .graveyard dd'))).toBe('4');
    // Each zone shows its active events as a stack of compact cards: one button, with a count.
    const playerStack = button(player, '.events-open');
    expect(label(playerStack)).toBe('Aktywne wydarzenia 1 — pokaż karty');
    expect(text(playerStack.querySelector('.events-count'))).toBe('1');
    expect(label(playerStack.querySelector('app-card.compact article'))).toBe('Sprint');
    expect(text(playerStack.querySelector('app-card .line'))).toBe('Zostało: 2 tury');
    const opponentStack = button(opponent, '.events-open');
    expect(label(opponentStack.querySelector('app-card.compact article'))).toBe('Code Freeze');
    expect(opponentStack.querySelector('app-card')!.getAttribute('data-faction')).toBe('testers');
    expect(text(player.querySelector('.events-heading'))).toBe('Aktywne wydarzenia');
    expect(player.querySelectorAll('.board .slot').length).toBe(4);
    expect(opponent.querySelectorAll('.board .slot').length).toBe(3);
    expect(player.getAttribute('data-faction')).toBe('developers');
    expect(opponent.getAttribute('data-faction')).toBe('testers');

    // The stack carries no effect text and opens no hover card: its overlay shows the full cards.
    await hover(fixture, playerStack);
    expect(element.querySelector('app-hover-card')).toBeNull();
  });

  it('attacks the opponent player after choosing an attacker', async () => {
    const fixture = await renderFixture(boardView());
    const element = fixture.nativeElement as HTMLElement;
    expect(statusTarget(element, 'opponent')).toBeNull();
    expect(characterButtons(element, 'opponent').every((b) => b.disabled)).toBe(true);

    const attacker = characterButtons(element, 'player')[0];
    expect(label(attacker)).toBe('Wybierz do ataku: Tech Lead');
    attacker.click();
    await fixture.whenStable();

    const attackPlayer = statusTarget(element, 'opponent')!;
    expect(label(attackPlayer)).toBe('Atakuj: Przeciwnik');
    expect(attackPlayer.disabled).toBe(false);
    const targets = characterButtons(element, 'opponent');
    expect(targets.map((b) => b.disabled)).toEqual([false, false]);
    expect(label(targets[0])).toBe('Atakuj: QA Junior');
    attackPlayer.click();
    await fixture.whenStable();

    const request = transport.expectSend('attack');
    expect(request.move).toEqual({
      kind: 'attack',
      matchId: MATCH_ID,
      turn: 5,
      attackerId: 10,
      targetId: null,
    });
    request.reply(boardView());
    await fixture.whenStable();

    expect(statusTarget(element, 'opponent')).toBeNull();
  });

  it('attacks a character target and allows cancelling the selection', async () => {
    const fixture = await renderFixture(boardView());
    const element = fixture.nativeElement as HTMLElement;

    characterButtons(element, 'player')[0].click();
    await fixture.whenStable();
    button(element, '.cancel-attack').click();
    await fixture.whenStable();
    expect(characterButtons(element, 'opponent').every((b) => b.disabled)).toBe(true);

    characterButtons(element, 'player')[0].click();
    await fixture.whenStable();
    const targets = characterButtons(element, 'opponent');
    expect(label(targets[1])).toBe('Atakuj: QA Lead');
    targets[1].click();
    await fixture.whenStable();

    const request = transport.expectSend('attack');
    expect(request.move).toEqual({
      kind: 'attack',
      matchId: MATCH_ID,
      turn: 5,
      attackerId: 10,
      targetId: 21,
    });
    request.reply(boardView());
    await fixture.whenStable();
  });

  it('selects an attacker by clicking it and cancels the selection by clicking it again', async () => {
    const fixture = await renderFixture(boardView());
    const element = fixture.nativeElement as HTMLElement;
    const own = () => element.querySelector('.player .board .character')!;

    expect(cardButton(own()).getAttribute('aria-pressed')).toBe('false');
    cardButton(own()).click();
    await fixture.whenStable();
    expect(cardButton(own()).getAttribute('aria-pressed')).toBe('true');
    expect(own().classList).toContain('selected');
    expect(own().querySelector('article.card.selected')).not.toBeNull();
    expect(element.querySelector('.cancel-attack')).not.toBeNull();

    cardButton(own()).click();
    await fixture.whenStable();
    expect(cardButton(own()).getAttribute('aria-pressed')).toBe('false');
    expect(own().classList).not.toContain('selected');
    expect(element.querySelector('.cancel-attack')).toBeNull();
    expect(statusTarget(element, 'opponent')).toBeNull();
    transport.expectNoSend('attack');
  });

  /** A primary-button press on `target`, bubbling to the table as in a browser. */
  function pressOn(target: Element): void {
    target.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }),
    );
  }

  it('cancels the attacker selection on a press on an illegal target or the empty board, not on a legal one', async () => {
    // The Guard (QA Lead) makes QA Junior an illegal attack target.
    const fixture = await renderFixture(boardView(true));
    const element = fixture.nativeElement as HTMLElement;

    characterButtons(element, 'player')[0].click();
    await fixture.whenStable();
    const [illegal, legal] = characterButtons(element, 'opponent');
    expect(illegal.disabled).toBe(true);

    pressOn(legal);
    await fixture.whenStable();
    expect(element.querySelector('.cancel-attack')).not.toBeNull();

    pressOn(illegal);
    await fixture.whenStable();
    expect(element.querySelector('.cancel-attack')).toBeNull();
    expect(characterButtons(element, 'player')[0].getAttribute('aria-pressed')).toBe('false');

    characterButtons(element, 'player')[0].click();
    await fixture.whenStable();
    pressOn(element.querySelector('section.zone.opponent')!);
    await fixture.whenStable();
    expect(element.querySelector('.cancel-attack')).toBeNull();
    transport.expectNoSend('attack');
  });

  it('cancels event targeting on a press on a character the event cannot target', async () => {
    const fixture = await renderFixture(targetView());
    const element = fixture.nativeElement as HTMLElement;

    playButtons(element)[2].click();
    await fixture.whenStable();
    expect(element.querySelector('.cancel-target')).not.toBeNull();
    // Hotfix targets Tech Lead, QA Lead or the opponent, not QA Junior.
    const illegal = characterButtons(element, 'opponent')[0];
    expect(illegal.disabled).toBe(true);

    pressOn(illegal);
    await fixture.whenStable();
    expect(element.querySelector('.cancel-target')).toBeNull();
    transport.expectNoSend('play');
  });

  it('renders a card with no legal action as a disabled button named after the card', async () => {
    const fixture = await renderFixture(boardView());
    const element = fixture.nativeElement as HTMLElement;

    const enemy = characterButtons(element, 'opponent')[0];
    expect(enemy.disabled).toBe(true);
    expect(label(enemy)).toBe('QA Junior');
    expect(enemy.hasAttribute('aria-pressed')).toBe(false);
    enemy.click();
    await fixture.whenStable();
    transport.expectNoSend('attack');

    // boardView() has budget 3: "Stażysta" (cost 4) cannot be played.
    const tooExpensive = handCards(element)[4];
    expect(cardButton(tooExpensive).disabled).toBe(true);
    expect(label(cardButton(tooExpensive))).toBe('Stażysta');
    expect(tooExpensive.querySelector('article.not-playable')).not.toBeNull();
    expect(handCards(element)[0].querySelector('article.not-playable')).toBeNull();
  });

  it('names each card button with its action and the card name', async () => {
    const fixture = await renderFixture(targetView());
    const element = fixture.nativeElement as HTMLElement;

    expect(label(playButtons(element)[0])).toBe('Zagraj: Junior Dev');
    expect(label(playButtons(element)[2])).toBe('Zagraj: Hotfix');
    expect(label(characterButtons(element, 'player')[0])).toBe('Wybierz do ataku: Tech Lead');

    characterButtons(element, 'player')[0].click();
    await fixture.whenStable();
    expect(label(characterButtons(element, 'opponent')[0])).toBe('Atakuj: QA Junior');

    button(element, '.cancel-attack').click();
    await fixture.whenStable();
    playButtons(element)[2].click();
    await fixture.whenStable();
    expect(label(characterButtons(element, 'opponent')[1])).toBe('Cel: QA Lead');
    // The article inside keeps the plain card name for the Card's own label.
    expect(label(element.querySelector('.opponent .character article'))).toBe('QA Junior');
  });

  it('shows the enlarged full card of a hovered hand or board card and hides it on mouseleave', async () => {
    const fixture = await renderFixture(boardView());
    const element = fixture.nativeElement as HTMLElement;
    expect(hoverCard(element)).toBeNull();

    const handCard = handCards(element)[0];
    await hover(fixture, handCard);
    const shown = element.querySelector('app-hover-card')!;
    expect(shown.getAttribute('aria-hidden')).toBe('true');
    expect(hoverCard(element)).toBe('Junior Dev');
    const full = shown.querySelector('app-card')!;
    expect(full.classList).not.toContain('compact');
    expect(full.querySelector('img')?.getAttribute('src')).toBe('/media/cards/dev-1.webp');
    expect(text(full.querySelector('.text'))).toBe('Pisze kod.');
    expect(element.querySelectorAll('app-hover-card').length).toBe(1);
    await hover(fixture, handCard, false);
    expect(hoverCard(element)).toBeNull();

    const own = element.querySelector('.player .board .character')!;
    await hover(fixture, own);
    expect(hoverCard(element)).toBe('Tech Lead');
    await hover(fixture, own, false);
    expect(hoverCard(element)).toBeNull();
  });

  it('shows the hover card for a focused card and hides it on focusout', async () => {
    const fixture = await renderFixture(boardView());
    const element = fixture.nativeElement as HTMLElement;

    const enemy = characterButtons(element, 'opponent')[1];
    enemy.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await fixture.whenStable();
    expect(hoverCard(element)).toBe('QA Lead');
    expect(element.querySelector('app-hover-card app-card')?.classList).not.toContain('compact');
    enemy.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    await fixture.whenStable();
    expect(hoverCard(element)).toBeNull();
  });

  it('swaps the hover card at once when another card is hovered', async () => {
    const fixture = await renderFixture(boardView());
    const element = fixture.nativeElement as HTMLElement;

    const [first, second] = handCards(element);
    await hover(fixture, first);
    expect(hoverCard(element)).toBe('Junior Dev');
    await hover(fixture, second);
    expect(hoverCard(element)).toBe('Senior Dev');
    expect(element.querySelectorAll('app-hover-card').length).toBe(1);
    await hover(fixture, element.querySelectorAll('.opponent .board .character')[0]);
    expect(hoverCard(element)).toBe('QA Junior');
    expect(element.querySelectorAll('app-hover-card').length).toBe(1);
  });

  it('shows no hover card for the selection alone', async () => {
    const fixture = await renderFixture(boardView());
    const element = fixture.nativeElement as HTMLElement;

    characterButtons(element, 'player')[0].click();
    await fixture.whenStable();
    expect(text(element.querySelector('.lifted .name'))).toBe('Tech Lead');
    expect(hoverCard(element)).toBeNull();
  });

  it('puts the opponent status in the left column and the player status in the right one', async () => {
    const element = await renderWithMatch();

    const left = element.querySelector('.aside.left')!;
    const right = element.querySelector('.aside.right')!;
    expect(left.querySelector('.status.opponent')).not.toBeNull();
    expect(left.querySelector('.status.player')).toBeNull();
    expect(right.querySelector('.status.player')).not.toBeNull();
    expect(right.querySelector('.status.opponent')).toBeNull();
    expect(right.querySelector('.log')).not.toBeNull();
    expect(right.querySelector('.aside-top a.exit')).not.toBeNull();
  });

  it("renders the opponent's hand along the top edge, one card back per card in hand", async () => {
    const match = matchView();
    const fixture = await renderFixture(match);
    const element = fixture.nativeElement as HTMLElement;
    const backs = () => element.querySelectorAll('.opponent-hand .hand-back app-card-back');
    expect(backs().length).toBe(6);
    // The first row of the board, above the opponent's zone; no backs left in the side columns.
    const row = element.querySelector('.main > .opponent-hand')!;
    expect(row).not.toBeNull();
    expect(element.querySelector('.main')?.firstElementChild).toBe(row);
    expect(
      row.compareDocumentPosition(element.querySelector('.zone.opponent')!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(row.getAttribute('aria-hidden')).toBe('true');
    expect(element.querySelector('.aside.left .hand-back')).toBeNull();
    expect(element.querySelector('.aside.right .hand-back')).toBeNull();

    playButtons(element)[0].click();
    await fixture.whenStable();
    transport.expectSend('play').reply({ ...match, opponent: { ...match.opponent, handCount: 8 } });
    await fixture.whenStable();
    expect(backs().length).toBe(8);
  });

  it('shows each deck pile with its deck count', async () => {
    const element = await renderWithMatch();

    expect(text(element.querySelector('.aside.left .deck-pile .deck-pile-count'))).toBe('24');
    expect(text(element.querySelector('.aside.right .deck-pile .deck-pile-count'))).toBe('25');
    expect(element.querySelectorAll('.aside.right .deck-pile app-card-back').length).toBe(3);
    expect(element.querySelector('app-side-cards')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('animates only the hand cards drawn since the previous view', async () => {
    const match = matchView();
    const fixture = await renderFixture(match);
    const element = fixture.nativeElement as HTMLElement;
    // The opening hand is dealt: every card is drawn, staggered by its order.
    expect(handCards(element).every((card) => card.classList.contains('drawn'))).toBe(true);
    expect(handCards(element)[2].querySelector('app-hand-slot')?.getAttribute('style')).toContain(
      '--draw-i: 2',
    );
    expect(handCards(element)[0].querySelector('app-hand-slot app-card-back')).not.toBeNull();
    expect(element.querySelector('.hand')?.getAttribute('style')).toContain('--n: 5');

    button(element, '.end-turn').click();
    await fixture.whenStable();
    const drawnCard: HandCard = { ...HAND[0], instanceId: 6, name: 'Nowy Dev' };
    transport
      .expectSend('end-turn')
      .reply({ ...match, player: { ...match.player, hand: [...match.player.hand, drawnCard] } });
    await fixture.whenStable();

    const cards = handCards(element);
    expect(cards.length).toBe(6);
    expect(cards.slice(0, 5).some((card) => card.classList.contains('drawn'))).toBe(false);
    expect(cards[5].classList).toContain('drawn');
    expect(cards[5].querySelector('app-hand-slot')?.getAttribute('style')).toContain('--draw-i: 0');
    expect(cards[0].querySelector('app-hand-slot app-card-back')).toBeNull();
    expect(element.querySelector('.hand')?.getAttribute('style')).toContain('--n: 6');
  });

  it('lifts the selected card into the board centre only while an attacker or event is selected', async () => {
    const fixture = await renderFixture(targetView());
    const element = fixture.nativeElement as HTMLElement;
    const main = element.querySelector('main.main')!;
    expect(element.querySelector('.lifted')).toBeNull();
    expect(main.classList).not.toContain('targeting');

    characterButtons(element, 'player')[0].click();
    await fixture.whenStable();
    const lifted = element.querySelector('.turn-bar .lifted')!;
    expect(lifted.getAttribute('aria-hidden')).toBe('true');
    expect(text(lifted.querySelector('.name'))).toBe('Tech Lead');
    expect(lifted.querySelector('article.card.selected')).not.toBeNull();
    expect(lifted.querySelector('app-card')?.classList).toContain('compact');
    expect(main.classList).toContain('targeting');
    // The original card stays in its slot with the selected ring.
    expect(element.querySelector('.player .character.selected article.selected')).not.toBeNull();

    button(element, '.cancel-attack').click();
    await fixture.whenStable();
    expect(element.querySelector('.lifted')).toBeNull();

    playButtons(element)[2].click();
    await fixture.whenStable();
    expect(text(element.querySelector('.lifted .name'))).toBe('Hotfix');

    // Over a legal target the lifted card fades; over a non-target it does not.
    const [illegal, legal] = characterButtons(element, 'opponent');
    await hover(fixture, illegal);
    expect(main.classList).not.toContain('targeting-hover');
    await hover(fixture, legal);
    expect(main.classList).toContain('targeting-hover');
    await hover(fixture, legal, false);
    expect(main.classList).not.toContain('targeting-hover');

    legal.click();
    await fixture.whenStable();
    // The move is in flight: the selection is still set, but the lifted card is gone.
    expect(element.querySelector('.lifted')).toBeNull();
    transport.expectSend('play').reply(boardView());
    await fixture.whenStable();
    expect(element.querySelector('.lifted')).toBeNull();
    expect(main.classList).not.toContain('targeting');
  });

  it('enables only the attack targets the backend allows', async () => {
    const fixture = await renderFixture(boardView(true));
    const element = fixture.nativeElement as HTMLElement;

    characterButtons(element, 'player')[0].click();
    await fixture.whenStable();

    expect(statusTarget(element, 'opponent')).toBeNull();
    const targets = characterButtons(element, 'opponent');
    expect(targets[0].disabled).toBe(true);
    expect(targets[1].disabled).toBe(false);
  });

  it('enters target mode for an event with a target and offers only its targets', async () => {
    const fixture = await renderFixture(targetView());
    const element = fixture.nativeElement as HTMLElement;
    expect(statusTarget(element, 'opponent')).toBeNull();
    expect(statusTarget(element, 'player')).toBeNull();

    playButtons(element)[2].click();
    await fixture.whenStable();

    transport.expectNoSend('play');
    expect(text(element.querySelector('.choose-target'))).toBe('Wybierz cel wydarzenia');
    expect(text(element.querySelector('.hand > li.card.selected .name'))).toBe('Hotfix');
    expect(playButtons(element)[2].getAttribute('aria-pressed')).toBe('true');
    const own = characterButtons(element, 'player');
    const enemy = characterButtons(element, 'opponent');
    expect(own.map((b) => b.disabled)).toEqual([false]);
    expect(enemy.map((b) => b.disabled)).toEqual([true, false]);
    expect(label(own[0])).toBe('Cel: Tech Lead');
    expect(label(enemy[1])).toBe('Cel: QA Lead');
    const opponentHp = statusTarget(element, 'opponent')!;
    expect(label(opponentHp)).toBe('Cel: Przeciwnik');
    expect(opponentHp.disabled).toBe(false);
    // The player's own HP is no target of this event: the panel stays a plain region.
    expect(statusTarget(element, 'player')).toBeNull();

    enemy[1].click();
    await fixture.whenStable();

    const request = transport.expectSend('play');
    expect(request.move).toEqual({
      kind: 'play',
      matchId: MATCH_ID,
      turn: 5,
      instanceId: 3,
      target: { kind: 'CHARACTER', instanceId: 21 },
    });
    request.reply(boardView());
    await fixture.whenStable();
    expect(statusTarget(element, 'opponent')).toBeNull();
    expect(element.querySelector('.cancel-target')).toBeNull();
    expect(characterButtons(element, 'opponent').every((b) => b.disabled)).toBe(true);
  });

  it('plays an event on a player target with kind and side', async () => {
    const fixture = await renderFixture(targetView());
    const element = fixture.nativeElement as HTMLElement;

    playButtons(element)[2].click();
    await fixture.whenStable();
    statusTarget(element, 'opponent')!.click();
    await fixture.whenStable();

    const request = transport.expectSend('play');
    expect(request.move).toEqual({
      kind: 'play',
      matchId: MATCH_ID,
      turn: 5,
      instanceId: 3,
      target: { kind: 'PLAYER', side: 'OPPONENT' },
    });
    request.reply(boardView());
    await fixture.whenStable();
  });

  it('leaves target mode on "Anuluj" and attack mode when an event is chosen', async () => {
    const fixture = await renderFixture(targetView());
    const element = fixture.nativeElement as HTMLElement;

    playButtons(element)[2].click();
    await fixture.whenStable();
    const cancel = button(element, '.cancel-target');
    expect(text(cancel)).toBe('Anuluj');
    cancel.click();
    await fixture.whenStable();
    expect(element.querySelector('.choose-target')).toBeNull();
    expect(characterButtons(element, 'opponent').every((b) => b.disabled)).toBe(true);
    expect(playButtons(element)[2].getAttribute('aria-pressed')).toBe('false');

    characterButtons(element, 'player')[0].click();
    await fixture.whenStable();
    expect(element.querySelector('.cancel-attack')).not.toBeNull();
    expect(characterButtons(element, 'opponent').map((b) => label(b))).toEqual([
      'Atakuj: QA Junior',
      'Atakuj: QA Lead',
    ]);

    playButtons(element)[2].click();
    await fixture.whenStable();
    expect(element.querySelector('.cancel-attack')).toBeNull();
    expect(element.querySelector('.choose-target')).not.toBeNull();
    expect(characterButtons(element, 'opponent').map((b) => label(b))).toEqual([
      'QA Junior',
      'Cel: QA Lead',
    ]);

    // Clicking the selected event again leaves target mode too.
    playButtons(element)[2].click();
    await fixture.whenStable();
    expect(element.querySelector('.choose-target')).toBeNull();
    transport.expectNoSend('play');
  });

  it('disables "Zagraj", "Cel" and "Anuluj" while an event request is in flight', async () => {
    const fixture = await renderFixture(targetView());
    const element = fixture.nativeElement as HTMLElement;

    playButtons(element)[2].click();
    await fixture.whenStable();
    statusTarget(element, 'opponent')!.click();
    await fixture.whenStable();

    expect(playButtons(element).every((b) => b.disabled)).toBe(true);
    const targets = [
      ...characterButtons(element, 'player'),
      ...characterButtons(element, 'opponent'),
    ];
    expect(targets.length).toBe(3);
    expect(targets.every((b) => b.disabled)).toBe(true);
    expect(statusTarget(element, 'opponent')!.disabled).toBe(true);
    expect(button(element, '.cancel-target').disabled).toBe(true);

    transport.expectSend('play').reply(boardView());
    await fixture.whenStable();
    expect(playButtons(element)[0].disabled).toBe(false);
  });

  it('shows effective stats, trapping and effective keywords on the board cards', async () => {
    const match = boardView();
    const element = await renderWithMatch({
      ...match,
      player: {
        ...match.player,
        board: [
          character(10, 'Tech Lead', {
            attack: 6,
            baseAttack: 4,
            health: 5,
            baseHealth: 5,
            keywords: ['RUSH'],
          }),
          character(11, 'Nowy', { canAttack: false }),
        ],
      },
      opponent: {
        ...match.opponent,
        board: [
          character(20, 'QA Junior', {
            canAttack: false,
            trapped: true,
            ability: GUARD,
            keywords: ['GUARD'],
          }),
        ],
      },
    });

    const own = element.querySelectorAll('.player .character');
    expect(text(own[0].querySelector('.stat.attack'))).toBe('6');
    expect(text(own[0].querySelector('.stat.hp'))).toBe('5');
    expect(own[0].querySelector('.stat.attack')?.classList).toContain('marked');
    expect(own[0].querySelector('.stat.hp')?.classList).not.toContain('marked');
    expect(text(own[0].querySelector('.line'))).toBe('Szarża');
    expect(own[0].querySelector('.line.trapped-chip')).toBeNull();
    expect(own[1].querySelector('.stat.attack')?.classList).not.toContain('marked');
    const trapped = element.querySelector('.opponent .character')!;
    // Trapped wins the compact line over the Guard keyword.
    expect(text(trapped.querySelector('.line.trapped-chip'))).toBe('Uwięziona');
  });

  it('renders the event texts in English', async () => {
    TestBed.inject(LanguageService).setLanguage('en');
    const match = targetView();
    const fixture = await renderFixture({
      ...match,
      opponent: {
        ...match.opponent,
        board: [character(20, 'QA Junior', { trapped: true, keywords: ['GUARD'] })],
      },
    });
    const element = fixture.nativeElement as HTMLElement;

    const cards = handCards(element);
    expect(text(cards[3].querySelector('.line'))).toBe('Instant');
    const opponentCharacter = element.querySelector('.opponent .character')!;
    expect(text(opponentCharacter.querySelector('.line'))).toBe('Trapped');
    await hover(fixture, opponentCharacter);
    expect(text(element.querySelector('app-hover-card .keyword'))).toBe('Guard');

    playButtons(element)[2].click();
    await fixture.whenStable();
    expect(text(element.querySelector('.choose-target'))).toBe('Choose the event target');
    expect(text(element.querySelector('.cancel-target'))).toBe('Cancel');
    expect(label(statusTarget(element, 'opponent'))).toBe('Target: Opponent');
    expect(label(characterButtons(element, 'player')[0])).toBe('Target: Tech Lead');
    expect(label(playButtons(element)[2])).toBe('Play: Hotfix');
  });

  it('enables the attacker click only for characters that can attack', async () => {
    const match = boardView();
    const element = await renderWithMatch({
      ...match,
      player: {
        ...match.player,
        board: [character(10, 'Tech Lead'), character(11, 'Nowy', { canAttack: false })],
      },
    });

    const characters = characterButtons(element, 'player');
    expect(characters[0].disabled).toBe(false);
    expect(label(characters[0])).toBe('Wybierz do ataku: Tech Lead');
    expect(characters[1].disabled).toBe(true);
    expect(label(characters[1])).toBe('Nowy');
  });

  it('ends the turn with POST end-turn', async () => {
    const fixture = await renderFixture(matchView());
    const element = fixture.nativeElement as HTMLElement;

    const endTurn = button(element, '.end-turn');
    expect(text(endTurn)).toBe('Zakończ turę');
    endTurn.click();
    await fixture.whenStable();

    const request = transport.expectSend('end-turn');
    expect(request.move).toEqual({ kind: 'end-turn', matchId: MATCH_ID, turn: 1 });
    request.reply({
      ...matchView(),
      turn: { number: 2, active: 'PLAYER', timeLimitSeconds: null, bonusSeconds: 0 },
    });
    await fixture.whenStable();

    expect(text(element.querySelector('.turn'))).toBe('Tura 2 — Twoja tura');
  });

  it('refetches the current match without a message on 409', async () => {
    const fixture = await renderFixture(matchView());
    const element = fixture.nativeElement as HTMLElement;

    button(element, '.end-turn').click();
    await fixture.whenStable();
    transport.expectSend('end-turn').fail('STALE');
    await fixture.whenStable();

    transport.expectResync().reply({
      ...matchView(),
      turn: { number: 3, active: 'PLAYER', timeLimitSeconds: null, bonusSeconds: 0 },
    });
    await fixture.whenStable();

    expect(text(element.querySelector('.turn'))).toBe('Tura 3 — Twoja tura');
    expect(element.querySelector('.message')).toBeNull();
  });

  it('sends the player to /new-match when a move gets 404 (match gone)', async () => {
    const fixture = await renderFixture(matchView());
    const element = fixture.nativeElement as HTMLElement;
    const navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

    button(element, '.end-turn').click();
    await fixture.whenStable();
    transport.expectSend('end-turn').fail('NOT_FOUND');
    await fixture.whenStable();

    transport.expectResync().fail('NOT_FOUND');
    await fixture.whenStable();

    expect(navigateByUrl).toHaveBeenCalledWith('/new-match');
    expect(element.querySelector('.message')).toBeNull();
  });

  it('shows "moveRejected" on 400 and keeps the table', async () => {
    const fixture = await renderFixture(matchView());
    const element = fixture.nativeElement as HTMLElement;

    playButtons(element)[0].click();
    await fixture.whenStable();
    transport.expectSend('play').fail('REJECTED');
    await fixture.whenStable();

    expect(text(element.querySelector('.message'))).toBe('Ten ruch jest niedozwolony.');
    expect(element.querySelector('.message')?.getAttribute('role')).toBe('alert');
    expect(handCards(element).length).toBe(5);
  });

  it('keeps an error other than "moveFailed" through a reconnect', async () => {
    const fixture = await renderFixture(matchView());
    const element = fixture.nativeElement as HTMLElement;

    playButtons(element)[0].click();
    await fixture.whenStable();
    transport.expectSend('play').fail('REJECTED');
    await fixture.whenStable();
    transport.setConnection('down');
    await fixture.whenStable();
    transport.setConnection('up');
    await fixture.whenStable();

    expect(text(element.querySelector('.message'))).toBe('Ten ruch jest niedozwolony.');
  });

  it('shows "moveFailed" on a server error', async () => {
    const fixture = await renderFixture(matchView());
    const element = fixture.nativeElement as HTMLElement;

    button(element, '.end-turn').click();
    await fixture.whenStable();
    transport.expectSend('end-turn').fail('FAILED');
    await fixture.whenStable();

    expect(text(element.querySelector('.message'))).toBe(
      'Nie udało się wykonać ruchu — spróbuj ponownie.',
    );
  });

  it('disables every move button while a request is in flight', async () => {
    const fixture = await renderFixture(boardView());
    const element = fixture.nativeElement as HTMLElement;

    button(element, '.end-turn').click();
    await fixture.whenStable();

    const buttons = moveButtons(element);
    expect(buttons.length).toBeGreaterThan(0);
    expect(buttons.every((candidate) => candidate.disabled)).toBe(true);

    transport.expectSend('end-turn').reply(boardView());
    await fixture.whenStable();

    expect(button(element, '.end-turn').disabled).toBe(false);
    expect(playButtons(element)[0].disabled).toBe(false);
  });

  afterEach(() => {
    Reflect.deleteProperty(document, 'elementFromPoint');
  });

  /** jsdom has no layout: the element under the pointer is whatever the test points at. */
  function pointAt(target: Element | null): void {
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: () => target,
    });
  }

  /** Pointer moves are applied once per animation frame (see MatchTable.queueMove). */
  function nextFrame(): Promise<void> {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }

  function pointer(target: EventTarget, type: string, x: number, y: number): void {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        pointerId: 1,
        isPrimary: true,
        button: type === 'pointermove' ? -1 : 0,
      }),
    );
  }

  /** Presses the card button at (100, 100) and moves the pointer by `dx` px. */
  async function dragBy(fixture: ComponentFixture<MatchTable>, card: Element, dx = 40) {
    pointer(cardButton(card), 'pointerdown', 100, 100);
    pointer(document, 'pointermove', 100 + dx / 2, 100);
    pointer(document, 'pointermove', 100 + dx, 100);
    await nextFrame();
    await fixture.whenStable();
  }

  async function release(fixture: ComponentFixture<MatchTable>, dx = 40) {
    pointer(document, 'pointerup', 100 + dx, 100);
    await fixture.whenStable();
  }

  describe('dragging a hand card', () => {
    function ghost(element: HTMLElement): Element | null {
      return element.querySelector('app-drag-ghost');
    }

    function playerZone(element: HTMLElement): Element {
      return element.querySelector('section.zone.player')!;
    }

    it('plays a character dragged from the hand onto the player zone, like a click', async () => {
      const fixture = await renderFixture(matchView());
      const element = fixture.nativeElement as HTMLElement;
      const card = handCards(element)[0];
      await hover(fixture, card);
      expect(hoverCard(element)).toBe('Junior Dev');
      pointAt(playerZone(element).querySelector('.label'));

      await dragBy(fixture, card);

      const shown = ghost(element)!;
      expect(shown.getAttribute('aria-hidden')).toBe('true');
      expect(text(shown.querySelector('.name'))).toBe('Junior Dev');
      // A card that needs no target follows the pointer: nothing parks at the centre or aims.
      expect(element.querySelector('.lifted')).toBeNull();
      expect(element.querySelector('app-aim-arrow')).toBeNull();
      expect(shown.querySelector('app-card')?.classList).toContain('compact');
      expect(element.querySelector('main.main')?.classList).toContain('dragging');
      expect(card.querySelector('app-hand-slot')?.classList).toContain('dragged');
      expect(element.querySelector('app-drop-zone')?.classList).toContain('over');
      expect(hoverCard(element)).toBeNull();
      transport.expectNoSend('play');

      await release(fixture);

      const request = transport.expectSend('play');
      expect(request.move).toEqual({
        kind: 'play',
        matchId: MATCH_ID,
        turn: 1,
        instanceId: 1,
        target: null,
      });
      expect(ghost(element)).toBeNull();
      expect(element.querySelector('app-drop-zone')).toBeNull();
      expect(element.querySelector('main.main')?.classList).not.toContain('dragging');
      request.reply(matchView());
      await fixture.whenStable();
    });

    it('fires no click after a completed drag, so only one move is sent', async () => {
      const fixture = await renderFixture(matchView());
      const element = fixture.nativeElement as HTMLElement;
      pointAt(playerZone(element));

      await dragBy(fixture, handCards(element)[0]);
      await release(fixture);
      // The browser clicks the pressed button after the release.
      playButtons(element)[0].click();
      await fixture.whenStable();

      transport.expectSend('play').reply(matchView());
      await fixture.whenStable();
    });

    it('treats a press that moves less than the drag threshold as a click', async () => {
      const fixture = await renderFixture(matchView());
      const element = fixture.nativeElement as HTMLElement;
      pointAt(element.querySelector('.turn-bar'));

      await dragBy(fixture, handCards(element)[0], 5);
      expect(ghost(element)).toBeNull();
      await release(fixture, 5);
      playButtons(element)[0].click();
      await fixture.whenStable();

      const request = transport.expectSend('play');
      expect(request.move).toEqual({
        kind: 'play',
        matchId: MATCH_ID,
        turn: 1,
        instanceId: 1,
        target: null,
      });
      request.reply(matchView());
      await fixture.whenStable();
    });

    it('sends nothing when a dragged card is dropped outside any drop target', async () => {
      const fixture = await renderFixture(matchView());
      const element = fixture.nativeElement as HTMLElement;
      pointAt(element.querySelector('.zone.opponent .label'));

      await dragBy(fixture, handCards(element)[0]);
      expect(element.querySelector('app-drop-zone')?.classList).not.toContain('over');
      await release(fixture);
      playButtons(element)[0].click();
      await fixture.whenStable();

      transport.expectNoSend('play');
      expect(ghost(element)).toBeNull();
      expect(element.querySelector('main.main')?.classList).not.toContain('dragging');
      expect(handCards(element).length).toBe(5);
    });

    it('cancels a drag on Escape and on pointercancel without sending a move', async () => {
      const fixture = await renderFixture(matchView());
      const element = fixture.nativeElement as HTMLElement;
      pointAt(playerZone(element));

      await dragBy(fixture, handCards(element)[0]);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await fixture.whenStable();
      expect(ghost(element)).toBeNull();
      await release(fixture);
      playButtons(element)[0].click();
      await fixture.whenStable();
      transport.expectNoSend('play');

      // A new task: the click swallowed after the release above is not pending any more.
      await new Promise((resolve) => setTimeout(resolve));
      await dragBy(fixture, handCards(element)[0]);
      expect(ghost(element)).not.toBeNull();
      pointer(document, 'pointercancel', 140, 100);
      await fixture.whenStable();
      expect(ghost(element)).toBeNull();
      await release(fixture);
      transport.expectNoSend('play');
    });

    it('plays a targeted event dragged onto a legal opponent character with that target', async () => {
      const fixture = await renderFixture(targetView());
      const element = fixture.nativeElement as HTMLElement;
      const legal = element.querySelectorAll('.zone.opponent .board .character')[1];
      pointAt(legal.querySelector('.name'));

      await dragBy(fixture, handCards(element)[2]);

      // Dragging selects nothing, but the event's legal targets are offered as in target mode.
      expect(element.querySelector('.choose-target')).toBeNull();
      expect(playButtons(element)[2].getAttribute('aria-pressed')).toBe('false');
      expect(characterButtons(element, 'opponent').map((b) => b.disabled)).toEqual([true, false]);
      expect(label(characterButtons(element, 'opponent')[1])).toBe('Cel: QA Lead');
      expect(statusTarget(element, 'opponent')).not.toBeNull();
      expect(element.querySelector('app-drop-zone')).toBeNull();

      await release(fixture);

      const request = transport.expectSend('play');
      expect(request.move).toEqual({
        kind: 'play',
        matchId: MATCH_ID,
        turn: 5,
        instanceId: 3,
        target: { kind: 'CHARACTER', instanceId: 21 },
      });
      request.reply(boardView());
      await fixture.whenStable();
    });

    it('parks a dragged targeted event at the board centre and aims the arrow from it', async () => {
      const fixture = await renderFixture(targetView());
      const element = fixture.nativeElement as HTMLElement;
      const legal = element.querySelectorAll('.zone.opponent .board .character')[1];
      pointAt(legal.querySelector('.name'));

      await dragBy(fixture, handCards(element)[2]);

      // No ghost under the pointer: the card is lifted at the centre and the arrow locks on.
      expect(ghost(element)).toBeNull();
      expect(text(element.querySelector('.turn-bar .lifted .name'))).toBe('Hotfix');
      expect(element.querySelector('app-aim-arrow')?.getAttribute('aria-hidden')).toBe('true');
      expect(element.querySelector('app-aim-arrow .reticle.locked')).not.toBeNull();
      expect(handCards(element)[2].querySelector('app-hand-slot')?.classList).toContain('dragged');
      expect(element.querySelector('main.main')?.classList).toContain('dragging');
      expect(playButtons(element)[2].style.cursor).toBe('var(--cursor-target)');

      // Off any legal target the arrow follows the pointer, unlocked; the card stays at the centre.
      pointAt(element.querySelector('.zone.opponent .label'));
      pointer(document, 'pointermove', 160, 120);
      await nextFrame();
      await fixture.whenStable();
      expect(element.querySelector('app-aim-arrow')).not.toBeNull();
      expect(element.querySelector('app-aim-arrow .reticle.locked')).toBeNull();
      expect(text(element.querySelector('.turn-bar .lifted .name'))).toBe('Hotfix');
      expect(ghost(element)).toBeNull();

      pointAt(legal.querySelector('.name'));
      await release(fixture);

      const request = transport.expectSend('play');
      expect(request.move).toEqual({
        kind: 'play',
        matchId: MATCH_ID,
        turn: 5,
        instanceId: 3,
        target: { kind: 'CHARACTER', instanceId: 21 },
      });
      expect(element.querySelector('app-aim-arrow')).toBeNull();
      expect(element.querySelector('.lifted')).toBeNull();
      request.reply(boardView());
      await fixture.whenStable();
    });

    it('drops the parked targeted event and its arrow on Escape without a move', async () => {
      const fixture = await renderFixture(targetView());
      const element = fixture.nativeElement as HTMLElement;
      pointAt(
        element.querySelectorAll('.zone.opponent .board .character')[1].querySelector('.name'),
      );

      await dragBy(fixture, handCards(element)[2]);
      expect(element.querySelector('.lifted')).not.toBeNull();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await fixture.whenStable();

      expect(element.querySelector('.lifted')).toBeNull();
      expect(element.querySelector('app-aim-arrow')).toBeNull();
      await release(fixture);
      transport.expectNoSend('play');
      expect(element.querySelector('.choose-target')).toBeNull();
    });

    it('plays a targeted event dragged onto the opponent status panel on the opponent', async () => {
      const fixture = await renderFixture(targetView());
      const element = fixture.nativeElement as HTMLElement;

      await dragBy(fixture, handCards(element)[2]);
      pointAt(statusTarget(element, 'opponent'));
      await release(fixture);

      const request = transport.expectSend('play');
      expect(request.move).toEqual({
        kind: 'play',
        matchId: MATCH_ID,
        turn: 5,
        instanceId: 3,
        target: { kind: 'PLAYER', side: 'OPPONENT' },
      });
      request.reply(boardView());
      await fixture.whenStable();
    });

    it('sends nothing when a targeted event is dropped on an illegal target', async () => {
      const fixture = await renderFixture(targetView());
      const element = fixture.nativeElement as HTMLElement;
      pointAt(element.querySelector('.zone.opponent .board .character .name'));

      await dragBy(fixture, handCards(element)[2]);
      await release(fixture);

      transport.expectNoSend('play');
      expect(element.querySelector('.choose-target')).toBeNull();
      expect(characterButtons(element, 'opponent').every((b) => b.disabled)).toBe(true);
      expect(statusTarget(element, 'opponent')).toBeNull();
    });

    it('enters target mode when a targeted event is dropped on the player zone', async () => {
      const fixture = await renderFixture(targetView());
      const element = fixture.nativeElement as HTMLElement;
      pointAt(playerZone(element).querySelector('.label'));

      await dragBy(fixture, handCards(element)[2]);
      await release(fixture);
      // The click after the release must not leave target mode again.
      playButtons(element)[2].click();
      await fixture.whenStable();

      transport.expectNoSend('play');
      expect(text(element.querySelector('.choose-target'))).toBe('Wybierz cel wydarzenia');
      expect(playButtons(element)[2].getAttribute('aria-pressed')).toBe('true');
      expect(text(element.querySelector('.lifted .name'))).toBe('Hotfix');
    });

    it('cannot drag a card that is not playable or while a move is in flight', async () => {
      const fixture = await renderFixture(matchView());
      const element = fixture.nativeElement as HTMLElement;
      pointAt(playerZone(element));
      // Budget 1: "Senior Dev" (cost 3) cannot be played; grab cursors only on playable cards.
      expect(playButtons(element)[0].style.cursor).toBe('grab');
      expect(playButtons(element)[1].style.cursor).toBe('');

      await dragBy(fixture, handCards(element)[1]);
      expect(ghost(element)).toBeNull();
      expect(element.querySelector('main.main')?.classList).not.toContain('dragging');
      await release(fixture);
      transport.expectNoSend('play');

      playButtons(element)[0].click();
      await fixture.whenStable();
      const request = transport.expectSend('play');
      await dragBy(fixture, handCards(element)[0]);
      expect(ghost(element)).toBeNull();
      await release(fixture);
      transport.expectNoSend('play');
      request.reply(matchView());
      await fixture.whenStable();
    });
  });

  describe('dragging an attacker', () => {
    function playerCharacter(element: HTMLElement): Element {
      return element.querySelector('.zone.player .board .character')!;
    }

    function arrow(element: HTMLElement): Element | null {
      return element.querySelector('app-aim-arrow');
    }

    function locked(element: HTMLElement): boolean {
      return element.querySelector('app-aim-arrow .reticle.locked') !== null;
    }

    it('attacks a legal opponent character with an attacker dragged onto it, like a click', async () => {
      const fixture = await renderFixture(boardView());
      const element = fixture.nativeElement as HTMLElement;
      pointAt(
        element.querySelectorAll('.zone.opponent .board .character')[1].querySelector('.name'),
      );

      await dragBy(fixture, playerCharacter(element));

      // Dragging selects nothing, but the attacker's targets are offered as after a click.
      expect(arrow(element)?.getAttribute('aria-hidden')).toBe('true');
      expect(locked(element)).toBe(true);
      expect(characterButtons(element, 'opponent').map((b) => b.disabled)).toEqual([false, false]);
      expect(label(characterButtons(element, 'opponent')[1])).toBe('Atakuj: QA Lead');
      expect(statusTarget(element, 'opponent')).not.toBeNull();
      expect(element.querySelector('.cancel-attack')).toBeNull();
      expect(element.querySelector('.lifted')).toBeNull();
      expect(element.querySelector('app-drag-ghost')).toBeNull();
      expect(element.querySelector('main.main')?.classList).toContain('dragging');

      await release(fixture);
      // The click after the release must not select the attacker.
      characterButtons(element, 'player')[0].click();
      await fixture.whenStable();

      const request = transport.expectSend('attack');
      expect(request.move).toEqual({
        kind: 'attack',
        matchId: MATCH_ID,
        turn: 5,
        attackerId: 10,
        targetId: 21,
      });
      expect(arrow(element)).toBeNull();
      request.reply(boardView());
      await fixture.whenStable();
      expect(arrow(element)).toBeNull();
      expect(element.querySelector('.cancel-attack')).toBeNull();
    });

    it('attacks the opponent player with an attacker dragged onto the opponent status panel', async () => {
      const fixture = await renderFixture(boardView());
      const element = fixture.nativeElement as HTMLElement;

      await dragBy(fixture, playerCharacter(element));
      pointAt(statusTarget(element, 'opponent'));
      await release(fixture);

      const request = transport.expectSend('attack');
      expect(request.move).toEqual({
        kind: 'attack',
        matchId: MATCH_ID,
        turn: 5,
        attackerId: 10,
        targetId: null,
      });
      request.reply(boardView());
      await fixture.whenStable();
    });

    it('sends no attack when a dragged attacker is dropped on an illegal or empty spot', async () => {
      // Guard: only "QA Lead" may be attacked.
      const fixture = await renderFixture(boardView(true));
      const element = fixture.nativeElement as HTMLElement;
      pointAt(element.querySelector('.zone.opponent .board .character .name'));

      await dragBy(fixture, playerCharacter(element));
      expect(arrow(element)).not.toBeNull();
      expect(locked(element)).toBe(false);
      await release(fixture);
      transport.expectNoSend('attack');
      expect(arrow(element)).toBeNull();

      await new Promise((resolve) => setTimeout(resolve));
      pointAt(element.querySelector('.turn-bar'));
      await dragBy(fixture, playerCharacter(element));
      await release(fixture);
      transport.expectNoSend('attack');

      // Escape cancels the drag even over a legal target.
      await new Promise((resolve) => setTimeout(resolve));
      pointAt(element.querySelectorAll('.zone.opponent .board .character')[1]);
      await dragBy(fixture, playerCharacter(element));
      expect(locked(element)).toBe(true);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await fixture.whenStable();
      expect(arrow(element)).toBeNull();
      await release(fixture);
      transport.expectNoSend('attack');
      expect(element.querySelector('.cancel-attack')).toBeNull();
    });

    it('cannot drag a character that cannot attack', async () => {
      const match = boardView();
      const fixture = await renderFixture({
        ...match,
        player: { ...match.player, board: [character(11, 'Nowy', { canAttack: false })] },
      });
      const element = fixture.nativeElement as HTMLElement;
      pointAt(element.querySelector('.zone.opponent .board .character'));
      expect(characterButtons(element, 'player')[0].style.cursor).toBe('');

      await dragBy(fixture, playerCharacter(element));
      expect(arrow(element)).toBeNull();
      expect(element.querySelector('main.main')?.classList).not.toContain('dragging');
      await release(fixture);
      transport.expectNoSend('attack');
    });

    it('aims the arrow from a click-selected attacker, locks it on legal targets and removes it on cancel and attack', async () => {
      const fixture = await renderFixture(boardView());
      const element = fixture.nativeElement as HTMLElement;
      const pointerClick = (target: Element) =>
        target.dispatchEvent(
          new MouseEvent('click', { bubbles: true, detail: 1, clientX: 100, clientY: 100 }),
        );
      expect(characterButtons(element, 'player')[0].style.cursor).toBe('grab');

      pointAt(element.querySelector('.turn-bar'));
      pointerClick(characterButtons(element, 'player')[0]);
      await fixture.whenStable();
      expect(arrow(element)).not.toBeNull();
      expect(locked(element)).toBe(false);
      // The arrow shows the aim: no lifted card crosses it.
      expect(element.querySelector('.lifted')).toBeNull();

      pointAt(
        element.querySelectorAll('.zone.opponent .board .character')[0].querySelector('.name'),
      );
      pointer(document, 'pointermove', 300, 50);
      await nextFrame();
      await fixture.whenStable();
      expect(locked(element)).toBe(true);
      pointAt(element.querySelector('.turn-bar'));
      pointer(document, 'pointermove', 300, 150);
      await nextFrame();
      await fixture.whenStable();
      expect(locked(element)).toBe(false);

      button(element, '.cancel-attack').click();
      await fixture.whenStable();
      expect(arrow(element)).toBeNull();
      pointer(document, 'pointermove', 300, 160);
      await nextFrame();
      await fixture.whenStable();
      expect(arrow(element)).toBeNull();

      pointerClick(characterButtons(element, 'player')[0]);
      await fixture.whenStable();
      expect(arrow(element)).not.toBeNull();
      statusTarget(element, 'opponent')!.click();
      await fixture.whenStable();
      expect(arrow(element)).toBeNull();
      transport.expectSend('attack').reply(boardView());
      await fixture.whenStable();
      expect(arrow(element)).toBeNull();
    });
  });

  describe('battle log scroll', () => {
    /** jsdom has no layout: the log's sizes and scroll position are set by the test. */
    function stubLog(element: HTMLElement, height: () => number) {
      const box = element.querySelector('.log')!;
      let top = 0;
      Object.defineProperty(box, 'scrollHeight', { configurable: true, get: height });
      Object.defineProperty(box, 'clientHeight', { configurable: true, get: () => 100 });
      Object.defineProperty(box, 'scrollTop', {
        configurable: true,
        get: () => top,
        set: (value: number) => (top = value),
      });
      return {
        get top() {
          return top;
        },
        scrollTo(value: number) {
          top = value;
          box.dispatchEvent(new Event('scroll'));
        },
      };
    }

    async function newEntries(fixture: ComponentFixture<MatchTable>, count: number) {
      button(fixture.nativeElement as HTMLElement, '.end-turn').click();
      await fixture.whenStable();
      const log: LogEntry[] = Array.from({ length: count }, (_, index) => ({
        side: 'PLAYER',
        text: `Wpis ${index + 1}`,
        reason: false,
      }));
      transport.expectSend('end-turn').reply({ ...matchView(), log });
      await fixture.whenStable();
    }

    it('scrolls the battle log to the newest entry when entries are added', async () => {
      const fixture = await renderFixture({ ...matchView(), log: LOG.slice(0, 1) });
      const element = fixture.nativeElement as HTMLElement;
      let height = 500;
      const log = stubLog(element, () => height);

      await newEntries(fixture, 3);
      expect(log.top).toBe(400);

      height = 650;
      await newEntries(fixture, 5);
      expect(log.top).toBe(550);
    });

    it('keeps the log where the player scrolled to and follows again once back at the newest entry', async () => {
      const fixture = await renderFixture({ ...matchView(), log: LOG.slice(0, 1) });
      const element = fixture.nativeElement as HTMLElement;
      let height = 500;
      const log = stubLog(element, () => height);
      await newEntries(fixture, 3);
      expect(log.top).toBe(400);

      log.scrollTo(100);
      height = 600;
      await newEntries(fixture, 4);
      expect(log.top).toBe(100);

      // Within a few px of the newest entry counts as back.
      log.scrollTo(490);
      height = 700;
      await newEntries(fixture, 5);
      expect(log.top).toBe(600);
    });
  });

  describe('attack animation', () => {
    let animate: ReturnType<typeof vi.fn>;

    /** The impact of an attack within its slot, and the slot (ms). */
    const IMPACT_MS = 180;
    const ATTACK_MS = 900;

    beforeEach(() => {
      // jsdom has no Web Animations API: record the calls instead.
      animate = vi.fn(() => ({ cancel: vi.fn(), finished: Promise.resolve() }));
      Object.defineProperty(HTMLElement.prototype, 'animate', {
        configurable: true,
        value: animate,
      });
    });

    afterEach(() => {
      Reflect.deleteProperty(HTMLElement.prototype, 'animate');
      Reflect.deleteProperty(window, 'matchMedia');
    });

    function floats(element: HTMLElement): string[] {
      return Array.from(element.querySelectorAll('app-damage-floats .damage')).map(text);
    }

    function advance(fixture: ComponentFixture<MatchTable>, ms: number): void {
      vi.advanceTimersByTime(ms);
      fixture.detectChanges();
    }

    function attackAction(
      side: Side,
      attackerId: number,
      targetId: number | null,
      damageDealt: number,
      damageTaken = 0,
    ): Action {
      return {
        type: 'ATTACK',
        side,
        attackerId,
        targetId,
        damageDealt,
        damageTaken,
        durationMs: ATTACK_MS,
      };
    }

    /** boardView() after Tech Lead (5 HP, 2 damage) attacked QA Lead (3 HP): 2 dealt, 1 taken. */
    function afterCharacterAttack(): MatchView {
      const match = boardView();
      return {
        ...match,
        player: {
          ...match.player,
          board: [{ ...match.player.board[0], damage: 3, canAttack: false, attackTargets: [] }],
        },
        opponent: {
          ...match.opponent,
          board: [match.opponent.board[0], { ...match.opponent.board[1], damage: 2 }],
        },
        actions: [attackAction('PLAYER', 10, 21, 2, 1)],
        fxMs: ATTACK_MS,
      };
    }

    /** Renders boardView(), installs the fake clock and attacks QA Lead with Tech Lead. */
    async function attackQaLead(): Promise<ComponentFixture<MatchTable>> {
      const fixture = await renderFixture(boardView());
      const element = fixture.nativeElement as HTMLElement;
      vi.useFakeTimers();
      characterButtons(element, 'player')[0].click();
      fixture.detectChanges();
      characterButtons(element, 'opponent')[1].click();
      fixture.detectChanges();
      return fixture;
    }

    function qaLeadHealth(element: HTMLElement): string {
      return text(
        element.querySelectorAll('.zone.opponent .character')[1].querySelector('.stat.hp'),
      );
    }

    it('plays the ATTACK action: lunge, hit and damage at the impact, then the new state', async () => {
      const fixture = await attackQaLead();
      const element = fixture.nativeElement as HTMLElement;
      expect(element.querySelector('[data-fx]')).toBeNull();
      const healthBefore = qaLeadHealth(element);
      transport.expectSend('attack').reply(afterCharacterAttack());
      fixture.detectChanges();

      const lunging = element.querySelector('.zone.player .character[data-fx="lunge"]');
      const hit = element.querySelector('.zone.opponent .character[data-fx="hit"]');
      expect(lunging?.getAttribute('data-instance-id')).toBe('10');
      expect(hit?.getAttribute('data-instance-id')).toBe('21');
      expect(element.querySelectorAll('[data-fx]').length).toBe(2);
      expect(animate).toHaveBeenCalledTimes(2);
      // Before the impact: the previous state, no numbers yet, controls blocked.
      expect(floats(element)).toEqual([]);
      expect(qaLeadHealth(element)).toBe(healthBefore);
      expect(button(element, '.end-turn').disabled).toBe(true);

      advance(fixture, IMPACT_MS);
      expect(floats(element)).toEqual(['−2', '−1']);
      expect(qaLeadHealth(element)).not.toBe(healthBefore);
      expect(button(element, '.end-turn').disabled).toBe(true);

      advance(fixture, ATTACK_MS - IMPACT_MS);
      expect(element.querySelector('[data-fx]')).toBeNull();
      expect(button(element, '.end-turn').disabled).toBe(false);
    });

    it('cuts the animation to a new view', async () => {
      const fixture = await attackQaLead();
      const element = fixture.nativeElement as HTMLElement;
      transport.expectSend('attack').reply(afterCharacterAttack());
      advance(fixture, IMPACT_MS);
      expect(floats(element).length).toBe(2);

      // A language change reloads the table: the new view cuts the running FX.
      TestBed.inject(LanguageService).setLanguage('en');
      fixture.detectChanges();
      transport.expectResync().reply(boardView());
      fixture.detectChanges();
      expect(element.querySelector('[data-fx]')).toBeNull();
      expect(floats(element)).toEqual([]);
      expect(button(element, '.end-turn').disabled).toBe(false);
    });

    it('shows the damage on the opponent panel when the opponent player is hit', async () => {
      const fixture = await renderFixture(boardView());
      const element = fixture.nativeElement as HTMLElement;
      vi.useFakeTimers();

      characterButtons(element, 'player')[0].click();
      fixture.detectChanges();
      statusTarget(element, 'opponent')!.click();
      fixture.detectChanges();
      const after = boardView();
      transport.expectSend('attack').reply({
        ...after,
        opponent: { ...after.opponent, hp: 26 },
        actions: [attackAction('PLAYER', 10, null, 4)],
        fxMs: ATTACK_MS,
      });
      fixture.detectChanges();

      expect(
        element.querySelector('app-status-panel.status.opponent')?.getAttribute('data-fx'),
      ).toBe('hit');
      expect(element.querySelector('.zone.player .character')?.getAttribute('data-fx')).toBe(
        'lunge',
      );
      advance(fixture, IMPACT_MS);
      expect(floats(element)).toEqual(['−4']);
      expect(text(element.querySelector('.status.opponent .hp dd'))).toBe('26/30');
    });

    it('shows the damage of the action for a killed character', async () => {
      const fixture = await attackQaLead();
      const element = fixture.nativeElement as HTMLElement;
      const after = afterCharacterAttack();
      transport.expectSend('attack').reply({
        ...after,
        opponent: { ...after.opponent, board: [after.opponent.board[0]] },
        actions: [
          attackAction('PLAYER', 10, 21, 3, 1),
          { type: 'DEFEATED', side: 'OPPONENT', instanceId: 21, durationMs: 0 },
        ],
      });
      fixture.detectChanges();
      // The killed character is still there until the impact.
      expect(
        element.querySelector('.zone.opponent .character[data-instance-id="21"]'),
      ).not.toBeNull();

      advance(fixture, IMPACT_MS);
      expect(floats(element)).toEqual(['−3', '−1']);
    });

    it('skips the lunge and the shake when reduced motion is preferred, keeping damage and timing', async () => {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        value: (query: string) => ({ matches: query.includes('reduce') }),
      });
      const fixture = await attackQaLead();
      const element = fixture.nativeElement as HTMLElement;
      transport.expectSend('attack').reply(afterCharacterAttack());
      fixture.detectChanges();

      advance(fixture, IMPACT_MS);
      expect(animate).not.toHaveBeenCalled();
      expect(floats(element)).toEqual(['−2', '−1']);
      expect(button(element, '.end-turn').disabled).toBe(true);
      advance(fixture, ATTACK_MS - IMPACT_MS);
      expect(button(element, '.end-turn').disabled).toBe(false);
    });

    it("plays the computer's attack in a replay step the same way, over the previous state", async () => {
      const fixture = await renderFixture(boardView());
      const element = fixture.nativeElement as HTMLElement;
      vi.useFakeTimers();
      const response = endTurnResponse();
      const [first, , last] = response.replay;
      const hitPlayer = { ...first.player, hp: 27 };
      button(element, '.end-turn').click();
      transport.expectSend('end-turn').reply({
        ...response,
        replay: [
          first,
          {
            ...first,
            player: hitPlayer,
            logSize: 3,
            actions: [attackAction('OPPONENT', 21, null, 3)],
            fxMs: ATTACK_MS,
          },
          last,
        ],
      });
      fixture.detectChanges();
      expect(element.querySelector('[data-fx]')).toBeNull();

      advance(fixture, FIRST_STEP_MS);
      expect(
        element
          .querySelector('.zone.opponent .character[data-fx="lunge"]')
          ?.getAttribute('data-instance-id'),
      ).toBe('21');
      expect(element.querySelector('app-status-panel.status.player')?.getAttribute('data-fx')).toBe(
        'hit',
      );
      expect(animate).toHaveBeenCalledTimes(2);
      expect(text(element.querySelector('.status.player .hp dd'))).toBe('30/30');
      expect(floats(element)).toEqual([]);

      advance(fixture, IMPACT_MS);
      expect(floats(element)).toEqual(['−3']);
      expect(text(element.querySelector('.status.player .hp dd'))).toBe('27/30');
      expect(text(element.querySelector('.opponent-moving'))).toBe('Ruch przeciwnika…');

      advance(fixture, ATTACK_MS - IMPACT_MS);
      expect(element.querySelector('[data-fx]')).toBeNull();
      // The last step plays over the final view for its own fxMs.
      expect(text(element.querySelector('.opponent-moving'))).toBe('Ruch przeciwnika…');
      advance(fixture, last.fxMs);
      expect(element.querySelector('.opponent-moving')).toBeNull();
    });

    it("blocks the controls while the own move's FX run", async () => {
      const fixture = await renderFixture(matchView());
      const element = fixture.nativeElement as HTMLElement;
      vi.useFakeTimers();
      playButtons(element)[0].click();
      const card = CARDS[0];
      transport.expectSend('play').reply({
        ...matchView(),
        actions: [
          {
            type: 'PLAY',
            side: 'PLAYER',
            instanceId: card.instanceId,
            card: { ...card, attack: 1, health: 2, effects: [] },
            durationMs: 1150,
          },
        ],
        fxMs: 1150,
      });
      fixture.detectChanges();

      expect(button(element, '.end-turn').disabled).toBe(true);
      advance(fixture, 1149);
      expect(button(element, '.end-turn').disabled).toBe(true);
      advance(fixture, 1);
      expect(button(element, '.end-turn').disabled).toBe(false);
    });
  });

  describe('card reveal and trap visuals', () => {
    const PLAY_MS = 1150;

    function advance(fixture: ComponentFixture<MatchTable>, ms: number): void {
      vi.advanceTimersByTime(ms);
      fixture.detectChanges();
    }

    function reveal(element: HTMLElement): Element | null {
      return element.querySelector('app-fx-layer .reveal app-card');
    }

    function chains(item: Element): Element | null {
      return item.querySelector('app-board-slot .chains');
    }

    it('wraps a trapped board character in chains, from the view alone', async () => {
      const match = boardView();
      const element = await renderWithMatch({
        ...match,
        opponent: {
          ...match.opponent,
          board: [match.opponent.board[0], { ...match.opponent.board[1], trapped: true }],
        },
      });

      const [junior, lead] = Array.from(element.querySelectorAll('.zone.opponent .character'));
      expect(chains(lead)).not.toBeNull();
      expect(chains(lead)?.getAttribute('aria-hidden')).toBe('true');
      expect(chains(junior)).toBeNull();
      expect(chains(element.querySelector('.zone.player .character')!)).toBeNull();
    });

    it("reveals the player's own play from its hand slot and shows the new board at the hand-off", async () => {
      const fixture = await renderFixture(matchView());
      const element = fixture.nativeElement as HTMLElement;
      vi.useFakeTimers();
      playButtons(element)[0].click();
      const card = CARDS[0];
      const after = matchView();
      transport.expectSend('play').reply({
        ...after,
        player: {
          ...after.player,
          hand: after.player.hand.slice(1),
          board: [character(1, 'Junior Dev', { canAttack: false })],
        },
        actions: [
          {
            type: 'PLAY',
            side: 'PLAYER',
            instanceId: card.instanceId,
            card: {
              cardId: card.cardId,
              faction: card.faction,
              type: card.type,
              name: card.name,
              cost: card.cost,
              attack: card.attack,
              health: card.health,
              ability: card.ability,
              text: card.text,
              effects: [],
              duration: null,
            },
            durationMs: PLAY_MS,
          },
        ],
        fxMs: PLAY_MS,
      });
      fixture.detectChanges();

      expect(text(reveal(element))).toContain('Junior Dev');
      expect(reveal(element)?.getAttribute('data-faction')).toBe('developers');
      // The revealed card has left its slot; the board waits for the hand-off.
      expect(handCards(element)[0].classList).toContain('revealed');
      expect(element.querySelectorAll('.zone.player .character').length).toBe(0);

      advance(fixture, PLAY_MS);
      expect(reveal(element)).toBeNull();
      expect(element.querySelectorAll('.zone.player .character').length).toBe(1);
      expect(handCards(element).some((item) => item.classList.contains('revealed'))).toBe(false);
    });

    it('reveals a computer play in a replay step over the previous state', async () => {
      const fixture = await renderFixture(boardView());
      const element = fixture.nativeElement as HTMLElement;
      vi.useFakeTimers();
      const response = endTurnResponse();
      const [first, second, last] = response.replay;
      button(element, '.end-turn').click();
      transport.expectSend('end-turn').reply({
        ...response,
        replay: [
          first,
          {
            ...second,
            actions: [
              {
                type: 'PLAY',
                side: 'OPPONENT',
                instanceId: 22,
                card: {
                  cardId: 'card-22',
                  faction: 'testers',
                  type: 'CHARACTER',
                  name: 'QA Senior',
                  cost: 2,
                  attack: 2,
                  health: 3,
                  ability: null,
                  text: '',
                  effects: [],
                  duration: null,
                },
                durationMs: PLAY_MS,
              },
            ],
            fxMs: PLAY_MS,
          },
          last,
        ],
      });
      fixture.detectChanges();
      expect(reveal(element)).toBeNull();

      advance(fixture, FIRST_STEP_MS);
      expect(text(reveal(element))).toContain('QA Senior');
      expect(reveal(element)?.getAttribute('data-faction')).toBe('testers');
      // The step's state (with QA Senior on the board) is shown at the hand-off.
      expect(element.querySelectorAll('.zone.opponent .character').length).toBe(2);

      advance(fixture, PLAY_MS - 1);
      expect(reveal(element)).not.toBeNull();
      advance(fixture, 1);
      expect(reveal(element)).toBeNull();
      expect(element.querySelectorAll('.zone.opponent .character').length).toBe(3);
    });

    it("plays the computer's winning move in full before the game-over view", async () => {
      const fixture = await renderFixture(boardView());
      const element = fixture.nativeElement as HTMLElement;
      vi.useFakeTimers();
      const response = endTurnResponse();
      const [first, , last] = response.replay;
      const finished: MatchView = {
        ...response,
        status: 'FINISHED',
        result: { winner: 'OPPONENT', reason: 'HP_DEPLETED' },
        player: { ...response.player, hp: 0 },
      };
      button(element, '.end-turn').click();
      transport.expectSend('end-turn').reply({
        ...finished,
        replay: [
          first,
          {
            ...last,
            status: 'FINISHED',
            result: finished.result,
            player: finished.player,
            actions: [
              {
                type: 'PLAY',
                side: 'OPPONENT',
                instanceId: 22,
                card: {
                  cardId: 'card-22',
                  faction: 'testers',
                  type: 'CHARACTER',
                  name: 'QA Senior',
                  cost: 2,
                  attack: 2,
                  health: 3,
                  ability: null,
                  text: '',
                  effects: [],
                  duration: null,
                },
                durationMs: PLAY_MS,
              },
              {
                type: 'ABILITY',
                side: 'OPPONENT',
                sourceInstanceId: 22,
                keyword: 'ON_PLAY_DAMAGE',
                targets: [{ instanceId: null, side: 'PLAYER', delta: -2 }],
                durationMs: 750,
              },
            ],
            fxMs: PLAY_MS + 750,
          },
        ],
      });
      fixture.detectChanges();

      advance(fixture, FIRST_STEP_MS);
      // The winning card is revealed; the game is not over until its bolt lands.
      expect(text(reveal(element))).toContain('QA Senior');
      expect(element.querySelector('app-board-overlay.result')).toBeNull();

      advance(fixture, PLAY_MS);
      expect(element.querySelector('app-fx-layer path.bolt')).not.toBeNull();
      expect(element.querySelector('app-board-overlay.result')).toBeNull();

      advance(fixture, 750);
      expect(element.querySelector('app-board-overlay.result')).not.toBeNull();
    });

    it("plays the last step's end-of-turn OVERTIME before the countdown, without the player's draw", async () => {
      const fixture = await renderFixture(boardView());
      const element = fixture.nativeElement as HTMLElement;
      const fxPlay = vi.spyOn(fixture.debugElement.injector.get(FxPlayer), 'play');
      vi.useFakeTimers();
      const response = endTurnResponse();
      const [first, second, last] = response.replay;
      const overtime: Action = {
        type: 'ABILITY',
        side: 'OPPONENT',
        sourceInstanceId: 21,
        keyword: 'OVERTIME',
        targets: [{ instanceId: null, side: 'PLAYER', delta: -1 }],
        durationMs: 750,
      };
      const draw: Action = { type: 'DRAW', side: 'PLAYER', instanceId: 99, durationMs: 0 };
      button(element, '.end-turn').click();
      transport.expectSend('end-turn').reply({
        ...response,
        turn: { ...response.turn, timeLimitSeconds: 45 },
        replay: [first, second, { ...last, actions: [overtime, draw], fxMs: 750 }],
      });
      fixture.detectChanges();

      advance(fixture, FIRST_STEP_MS + STEP_MS);
      expect(element.querySelector('app-fx-layer path.bolt')).not.toBeNull();
      expect(fxPlay).toHaveBeenLastCalledWith([overtime], expect.anything());
      expect(text(element.querySelector('.opponent-moving'))).toBe('Ruch przeciwnika…');
      expect(element.querySelector('.turn-timer')).toBeNull();

      advance(fixture, 749);
      expect(element.querySelector('.turn-timer')).toBeNull();
      advance(fixture, 1);
      expect(element.querySelector('.opponent-moving')).toBeNull();
      expect(text(element.querySelector('.turn-timer'))).toBe('Pozostało: 45 s');
    });

    it('lets a trapped character break free when its trap expires, then drops the chains', async () => {
      const match = boardView();
      const trapped = {
        ...match,
        opponent: {
          ...match.opponent,
          board: [match.opponent.board[0], { ...match.opponent.board[1], trapped: true }],
        },
      };
      const fixture = await renderFixture(trapped);
      const element = fixture.nativeElement as HTMLElement;
      vi.useFakeTimers();
      const response = endTurnResponse();
      const [first, ...rest] = response.replay;
      button(element, '.end-turn').click();
      transport.expectSend('end-turn').reply({
        ...response,
        replay: [
          {
            ...first,
            actions: [
              {
                type: 'EXPIRED',
                side: 'PLAYER',
                instanceId: 3,
                targetId: 21,
                trap: true,
                durationMs: 500,
              },
            ],
          },
          ...rest,
        ],
      });
      fixture.detectChanges();

      const lead = element.querySelector('.zone.opponent .character[data-instance-id="21"]')!;
      expect(lead.getAttribute('data-fx')).toBe('break-free');
      // The state without the trap is shown after the break-free.
      expect(chains(lead)).not.toBeNull();

      advance(fixture, 500);
      expect(lead.getAttribute('data-fx')).toBeNull();
      expect(chains(lead)).toBeNull();
    });
  });

  describe('opponent draws and budget gains', () => {
    const PLAY_MS = 1150;
    const DRAW_MS = 600;
    const BUDGET_MS = 500;
    const EXPIRED_MS = 500;

    function advance(fixture: ComponentFixture<MatchTable>, ms: number): void {
      vi.advanceTimersByTime(ms);
      fixture.detectChanges();
    }

    /** The opponent's card backs at the top edge, and which of them show. */
    function backs(element: HTMLElement): HTMLElement[] {
      return Array.from(element.querySelectorAll<HTMLElement>('.opponent-hand .hand-back'));
    }

    function shownBacks(element: HTMLElement): number {
      return backs(element).filter((back) => back.style.visibility !== 'hidden').length;
    }

    function flyIn(element: HTMLElement): Element | null {
      return element.querySelector('app-fx-layer .draw app-card-back');
    }

    function budgetFloats(element: HTMLElement): string[] {
      return Array.from(element.querySelectorAll('app-damage-floats .budget')).map(text);
    }

    function panel(element: HTMLElement, zone: 'player' | 'opponent'): Element {
      return element.querySelector(`app-status-panel.status.${zone}`)!;
    }

    const opponentDraw: Action = {
      type: 'DRAW',
      side: 'OPPONENT',
      instanceId: null,
      durationMs: DRAW_MS,
    };

    function budgetAction(side: Side, current: number, max: number, previous: number): Action {
      return { type: 'BUDGET', side, current, max, previous, durationMs: BUDGET_MS };
    }

    it("flies the opponent's draw from its deck into its hand, and shows the new back as it lands", async () => {
      const fixture = await renderFixture(boardView());
      const element = fixture.nativeElement as HTMLElement;
      vi.useFakeTimers();
      const response = endTurnResponse();
      const [first, ...rest] = response.replay;
      button(element, '.end-turn').click();
      transport.expectSend('end-turn').reply({
        ...response,
        replay: [
          {
            ...first,
            opponent: { ...first.opponent, handCount: 7 },
            actions: [opponentDraw],
          },
          ...rest,
        ],
      });
      fixture.detectChanges();

      expect(flyIn(element)).not.toBeNull();
      expect(backs(element).length).toBe(6);

      advance(fixture, DRAW_MS - 1);
      expect(flyIn(element)).not.toBeNull();
      expect(backs(element).length).toBe(6);
      advance(fixture, 1);
      expect(flyIn(element)).toBeNull();
      expect(backs(element).length).toBe(7);
      expect(shownBacks(element)).toBe(7);
    });

    it('keeps a drawn back hidden until its draw lands when the state is shown earlier', async () => {
      const match = boardView();
      const fixture = await renderFixture({
        ...match,
        opponent: {
          ...match.opponent,
          board: [match.opponent.board[0], { ...match.opponent.board[1], trapped: true }],
        },
      });
      const element = fixture.nativeElement as HTMLElement;
      vi.useFakeTimers();
      const response = endTurnResponse();
      const [first, ...rest] = response.replay;
      button(element, '.end-turn').click();
      transport.expectSend('end-turn').reply({
        ...response,
        replay: [
          {
            ...first,
            opponent: { ...first.opponent, handCount: 7 },
            actions: [
              {
                type: 'EXPIRED',
                side: 'PLAYER',
                instanceId: 3,
                targetId: 21,
                trap: true,
                durationMs: EXPIRED_MS,
              },
              opponentDraw,
            ],
          },
          ...rest,
        ],
      });
      fixture.detectChanges();
      expect(backs(element).length).toBe(6);

      // The break-free shows the step's state; the drawn card is still on its way.
      advance(fixture, EXPIRED_MS);
      expect(backs(element).length).toBe(7);
      expect(shownBacks(element)).toBe(6);
      expect(flyIn(element)).not.toBeNull();

      advance(fixture, DRAW_MS);
      expect(flyIn(element)).toBeNull();
      expect(shownBacks(element)).toBe(7);
    });

    it("glows the opponent's budget and floats its gain in a replay step", async () => {
      const fixture = await renderFixture(boardView());
      const element = fixture.nativeElement as HTMLElement;
      vi.useFakeTimers();
      const response = endTurnResponse();
      const [first, ...rest] = response.replay;
      button(element, '.end-turn').click();
      transport.expectSend('end-turn').reply({
        ...response,
        replay: [
          {
            ...first,
            opponent: { ...first.opponent, budget: { current: 4, max: 4 } },
            actions: [budgetAction('OPPONENT', 4, 4, 0)],
          },
          ...rest,
        ],
      });
      fixture.detectChanges();

      expect(panel(element, 'opponent').getAttribute('data-fx')).toBe('budget');
      expect(panel(element, 'player').getAttribute('data-fx')).toBeNull();
      expect(budgetFloats(element)).toEqual(['+4']);
      expect(text(panel(element, 'opponent').querySelector('.budget dd'))).toBe('4/4');

      advance(fixture, BUDGET_MS);
      expect(panel(element, 'opponent').getAttribute('data-fx')).toBeNull();
    });

    it("glows the player's budget, floats its gain and fills the new pips after a play", async () => {
      const match = boardView();
      const fixture = await renderFixture({
        ...match,
        player: { ...match.player, budget: { current: 1, max: 3 } },
      });
      const element = fixture.nativeElement as HTMLElement;
      vi.useFakeTimers();
      expect(element.querySelectorAll('.status.player .pip.fresh').length).toBe(0);
      playButtons(element)[0].click();
      transport.expectSend('play').reply({
        ...match,
        player: { ...match.player, budget: { current: 3, max: 3 } },
        actions: [budgetAction('PLAYER', 3, 3, 1)],
        fxMs: BUDGET_MS,
      });
      fixture.detectChanges();

      expect(panel(element, 'player').getAttribute('data-fx')).toBe('budget');
      expect(budgetFloats(element)).toEqual(['+2']);
      expect(element.querySelectorAll('.status.player .pip.filled').length).toBe(3);
      expect(element.querySelectorAll('.status.player .pip.fresh').length).toBe(2);

      advance(fixture, BUDGET_MS);
      expect(panel(element, 'player').getAttribute('data-fx')).toBeNull();
    });

    it("floats a played card's own budget gain, not the gain net of the card's cost", async () => {
      const match = boardView();
      const fixture = await renderFixture({
        ...match,
        player: { ...match.player, budget: { current: 3, max: 5 } },
      });
      const element = fixture.nativeElement as HTMLElement;
      vi.useFakeTimers();
      const card = match.player.hand[0];
      playButtons(element)[0].click();
      // The cost (1) is paid without an action: 3 → 2, then the card's gain 2 → 4.
      transport.expectSend('play').reply({
        ...match,
        player: { ...match.player, budget: { current: 4, max: 5 } },
        actions: [
          {
            type: 'PLAY',
            side: 'PLAYER',
            instanceId: card.instanceId,
            card: {
              cardId: card.cardId,
              faction: card.faction,
              type: card.type,
              name: card.name,
              cost: 1,
              attack: card.attack,
              health: card.health,
              ability: card.ability,
              text: card.text,
              effects: [],
              duration: null,
            },
            durationMs: PLAY_MS,
          },
          budgetAction('PLAYER', 4, 5, 2),
        ],
        fxMs: PLAY_MS + BUDGET_MS,
      });
      fixture.detectChanges();
      expect(budgetFloats(element)).toEqual([]);

      advance(fixture, PLAY_MS);
      expect(panel(element, 'player').getAttribute('data-fx')).toBe('budget');
      expect(budgetFloats(element)).toEqual(['+2']);
    });

    it("cues the player's turn-start budget growth of the last step over the final view", async () => {
      const fixture = await renderFixture(boardView());
      const element = fixture.nativeElement as HTMLElement;
      vi.useFakeTimers();
      const response = endTurnResponse();
      const [first, second, last] = response.replay;
      const grown = { ...response.player, budget: { current: 4, max: 4 } };
      button(element, '.end-turn').click();
      transport.expectSend('end-turn').reply({
        ...response,
        player: grown,
        replay: [
          first,
          second,
          { ...last, player: grown, actions: [budgetAction('PLAYER', 4, 4, 3)] },
        ],
      });
      fixture.detectChanges();
      expect(budgetFloats(element)).toEqual([]);

      // The last step starts once the earlier steps are done.
      advance(fixture, PLAYBACK_MS - last.fxMs);
      expect(panel(element, 'player').getAttribute('data-fx')).toBe('budget');
      // From the 3 left at the end of the player's previous turn.
      expect(budgetFloats(element)).toEqual(['+1']);
      expect(text(panel(element, 'player').querySelector('.budget dd'))).toBe('4/4');
    });
  });

  describe('Guard on the board', () => {
    function slot(item: Element): Element {
      return item.querySelector('app-board-slot')!;
    }

    it('stands a Guard character on a shield plate and names Guard in its button', async () => {
      const element = await renderWithMatch(boardView(true));

      const [junior, lead] = Array.from(element.querySelectorAll('.zone.opponent .character'));
      expect(slot(lead).classList).toContain('guard');
      expect(slot(lead).querySelector('.shield')?.getAttribute('aria-hidden')).toBe('true');
      expect(label(cardButton(lead))).toBe('QA Lead (Ochrona)');
      expect(slot(junior).querySelector('.shield')).toBeNull();
      expect(label(cardButton(junior))).toBe('QA Junior');
      expect(element.querySelector('.zone.player .character .shield')).toBeNull();
    });

    it('shows the shield for a Guard granted by an event, never on hand or hover cards', async () => {
      const match = boardView();
      const fixture = await renderFixture({
        ...match,
        // "Tech Lead" has no Guard ability: the keyword comes from an active event.
        player: {
          ...match.player,
          board: [{ ...match.player.board[0], keywords: ['GUARD'] }],
        },
      });
      const element = fixture.nativeElement as HTMLElement;

      const own = element.querySelector('.zone.player .character')!;
      expect(own.querySelector('.shield')).not.toBeNull();
      // "Stażysta" in the hand has the Guard ability.
      expect(text(handCards(element)[4].querySelector('.line'))).toBe('Ochrona');
      expect(element.querySelector('.hand .shield')).toBeNull();
      await hover(fixture, own);
      expect(hoverCard(element)).toBe('Tech Lead');
      expect(element.querySelector('app-hover-card .shield')).toBeNull();
    });

    it('lights up the legal Guard targets while an attacker is aimed', async () => {
      const fixture = await renderFixture(boardView(true));
      const element = fixture.nativeElement as HTMLElement;
      const leadSlot = () => slot(element.querySelectorAll('.zone.opponent .character')[1]);
      expect(leadSlot().classList).not.toContain('aimed');

      characterButtons(element, 'player')[0].click();
      await fixture.whenStable();
      expect(leadSlot().classList).toContain('aimed');
      expect(label(characterButtons(element, 'opponent')[1])).toBe('Atakuj: QA Lead (Ochrona)');

      button(element, '.cancel-attack').click();
      await fixture.whenStable();
      expect(leadSlot().classList).not.toContain('aimed');

      pointAt(element.querySelector('.turn-bar'));
      await dragBy(fixture, element.querySelector('.zone.player .board .character')!);
      expect(leadSlot().classList).toContain('aimed');
      await release(fixture);
      expect(leadSlot().classList).not.toContain('aimed');
    });
  });

  describe('playback of the computer turn', () => {
    function advance(fixture: ComponentFixture<MatchTable>, ms: number): void {
      vi.advanceTimersByTime(ms);
      fixture.detectChanges();
    }

    function logTexts(element: HTMLElement): string[] {
      return Array.from(element.querySelectorAll('.log .log-entry')).map(text);
    }

    function attackButton(element: HTMLElement): HTMLButtonElement {
      return characterButtons(element, 'player')[0];
    }

    /** Renders boardView() with real timers, then installs the fake clock for the playback. */
    async function renderBoardThenFakeClock(): Promise<ComponentFixture<MatchTable>> {
      const fixture = await renderFixture(boardView());
      vi.useFakeTimers();
      return fixture;
    }

    function flushEndTurn(): void {
      transport.expectSend('end-turn').reply(endTurnResponse());
    }

    it('sends exactly one end-turn request on a quick double click', async () => {
      const fixture = await renderBoardThenFakeClock();
      const element = fixture.nativeElement as HTMLElement;

      const endTurn = button(element, '.end-turn');
      endTurn.click();
      flushEndTurn();
      // The second click lands before the disabled state is rendered.
      endTurn.click();
      fixture.detectChanges();
      expect(element.querySelector('.end-turn')).toBeNull();

      advance(fixture, PLAYBACK_MS);
      expect(button(element, '.end-turn').disabled).toBe(false);
    });

    it('shows the steps one by one and enables the buttons after the last one', async () => {
      const fixture = await renderBoardThenFakeClock();
      const element = fixture.nativeElement as HTMLElement;

      button(element, '.end-turn').click();
      flushEndTurn();
      fixture.detectChanges();

      expect(text(element.querySelector('.opponent-moving'))).toBe('Ruch przeciwnika…');
      expect(element.querySelector('.end-turn')).toBeNull();
      expect(text(element.querySelector('.turn'))).toBe('Tura 6 — tura przeciwnika');
      expect(text(element.querySelector('.status.player .hp dd'))).toBe('30/30');
      expect(logTexts(element)).toEqual(LOG.slice(0, 2).map((entry) => entry.text));
      expect(playButtons(element).every((candidate) => candidate.disabled)).toBe(true);
      expect(attackButton(element).disabled).toBe(true);

      // Each step stays for its own `fxMs`, not a fixed pace.
      advance(fixture, 700);
      expect(logTexts(element).length).toBe(2);
      advance(fixture, FIRST_STEP_MS - 700 - 1);
      expect(logTexts(element).length).toBe(2);
      advance(fixture, 1);
      expect(text(element.querySelector('.status.player .hp dd'))).toBe('26/30');
      expect(logTexts(element)).toEqual(LOG.slice(0, 3).map((entry) => entry.text));
      expect(element.querySelectorAll('.opponent .board .character').length).toBe(3);
      expect(text(element.querySelector('.opponent-moving'))).toBe('Ruch przeciwnika…');

      // The last step shows the final view, but the controls wait for its fxMs.
      advance(fixture, STEP_MS);
      expect(text(element.querySelector('.turn'))).toBe('Tura 7 — Twoja tura');
      expect(logTexts(element)).toEqual(LOG.map((entry) => entry.text));
      expect(text(element.querySelector('.opponent-moving'))).toBe('Ruch przeciwnika…');
      expect(element.querySelector('.end-turn')).toBeNull();
      advance(fixture, STEP_MS - 1);
      expect(element.querySelector('.end-turn')).toBeNull();

      advance(fixture, 1);
      expect(element.querySelector('.opponent-moving')).toBeNull();
      expect(text(element.querySelector('.turn'))).toBe('Tura 7 — Twoja tura');
      expect(logTexts(element)).toEqual(LOG.map((entry) => entry.text));
      expect(button(element, '.end-turn').disabled).toBe(false);
      expect(playButtons(element)[0].disabled).toBe(false);
      expect(attackButton(element).disabled).toBe(false);
    });

    it("captions each playback step with its own reason, never the previous turn's", async () => {
      const fixture = await renderBoardThenFakeClock();
      const element = fixture.nativeElement as HTMLElement;

      button(element, '.end-turn').click();
      transport.expectSend('end-turn').reply(reasonResponse());
      fixture.detectChanges();

      // Step 0: the log ends with the previous turn's reason, but no move of this turn is shown yet.
      expect(text(element.querySelector('.opponent-moving'))).toBe('Ruch przeciwnika…');
      expect(element.querySelector('.move-reason')).toBeNull();
      expect(element.querySelectorAll('.log .log-entry.reason').length).toBe(1);

      advance(fixture, FIRST_STEP_MS);
      const caption = element.querySelector('.move-reason');
      expect(caption?.getAttribute('role')).toBe('status');
      expect(text(caption)).toBe('Przeciwnik: rozbudowuje stół — wystawia QA Senior');
      expect(Array.from(element.querySelectorAll('.log .log-entry.reason')).map(text)).toEqual([
        'Przeciwnik: kończy turę — żaden ruch nie poprawia jego sytuacji',
        'Przeciwnik: rozbudowuje stół — wystawia QA Senior',
      ]);

      // reasonResponse() repeats the first step (and its fxMs) for the computer's first move.
      advance(fixture, FIRST_STEP_MS);
      expect(text(element.querySelector('.move-reason'))).toBe(
        'Przeciwnik: naciska — QA Senior zadaje Ci 4 obrażenia',
      );

      // The last step plays over the final view without a caption.
      advance(fixture, STEP_MS);
      expect(text(element.querySelector('.opponent-moving'))).toBe('Ruch przeciwnika…');
      expect(element.querySelector('.move-reason')).toBeNull();

      advance(fixture, STEP_MS);
      expect(element.querySelector('.opponent-moving')).toBeNull();
      expect(element.querySelector('.move-reason')).toBeNull();
      expect(element.querySelectorAll('.log .log-entry.reason').length).toBe(3);
      expect(element.querySelectorAll('.log .log-entry:not(.reason)').length).toBe(5);
    });

    it('refetches the match only after playback when the language changes during it', async () => {
      const fixture = await renderBoardThenFakeClock();
      const element = fixture.nativeElement as HTMLElement;

      button(element, '.end-turn').click();
      flushEndTurn();
      fixture.detectChanges();

      TestBed.inject(LanguageService).setLanguage('en');
      fixture.detectChanges();
      transport.expectNoResync();
      expect(text(element.querySelector('.opponent-moving'))).toBe('Opponent is moving…');

      advance(fixture, FIRST_STEP_MS);
      transport.expectNoResync();
      expect(logTexts(element).length).toBe(3);

      advance(fixture, STEP_MS);
      transport.expectNoResync();

      advance(fixture, STEP_MS);
      transport.expectResync().reply({
        ...endTurnResponse(),
        replay: [],
        log: [{ side: 'PLAYER', text: 'You end your turn', reason: false }],
      });
      fixture.detectChanges();

      expect(text(element.querySelector('.turn'))).toBe('Turn 7 — your turn');
      expect(logTexts(element)).toEqual(['You end your turn']);
    });

    it('plays back the start response handed over by new-match without GET /current', () => {
      TestBed.inject(GameService).setStartedMatch(endTurnResponse());
      vi.useFakeTimers();

      const fixture = TestBed.createComponent(MatchTable);
      fixture.detectChanges();
      const element = fixture.nativeElement as HTMLElement;
      transport.expectNoResync();
      expect(text(element.querySelector('.opponent-moving'))).toBe('Ruch przeciwnika…');
      expect(logTexts(element).length).toBe(2);

      advance(fixture, PLAYBACK_MS);
      expect(element.querySelector('.opponent-moving')).toBeNull();
      expect(text(element.querySelector('.turn'))).toBe('Tura 7 — Twoja tura');
      expect(TestBed.inject(GameService).takeStartedMatch()).toBeNull();
    });

    it('shows a view nobody asked for that arrives during the playback only after it', async () => {
      const fixture = await renderBoardThenFakeClock();
      const element = fixture.nativeElement as HTMLElement;

      button(element, '.end-turn').click();
      flushEndTurn();
      fixture.detectChanges();
      advance(fixture, FIRST_STEP_MS);
      expect(text(element.querySelector('.status.player .hp dd'))).toBe('26/30');

      // E.g. a push from the backend: it must neither cut the playback nor be lost.
      transport.emit({
        ...endTurnResponse(),
        turn: { number: 9, active: 'PLAYER', timeLimitSeconds: null, bonusSeconds: 0 },
        replay: [],
      });
      fixture.detectChanges();
      expect(text(element.querySelector('.opponent-moving'))).toBe('Ruch przeciwnika…');
      expect(text(element.querySelector('.status.player .hp dd'))).toBe('26/30');

      advance(fixture, STEP_MS);
      expect(text(element.querySelector('.turn'))).toBe('Tura 7 — Twoja tura');
      expect(text(element.querySelector('.opponent-moving'))).toBe('Ruch przeciwnika…');

      advance(fixture, STEP_MS);
      expect(element.querySelector('.opponent-moving')).toBeNull();
      expect(text(element.querySelector('.turn'))).toBe('Tura 9 — Twoja tura');
      expect(button(element, '.end-turn').disabled).toBe(false);
    });
  });

  describe('move correlation', () => {
    it('settles a move only on the view carrying its requestId, and drops a waiting view older than its answer', async () => {
      const fixture = await renderFixture({ ...matchView(), version: 10 });
      const element = fixture.nativeElement as HTMLElement;

      button(element, '.end-turn').click();
      await fixture.whenStable();
      const sent = transport.expectSend('end-turn');

      // Another move's answer (e.g. one that came after it timed out) waits; the move stays pending.
      transport.emit(
        {
          ...matchView(),
          version: 11,
          turn: { number: 2, active: 'PLAYER', timeLimitSeconds: null, bonusSeconds: 0 },
        },
        'another-request',
      );
      await fixture.whenStable();
      expect(button(element, '.end-turn').disabled).toBe(true);
      expect(text(element.querySelector('.turn'))).toBe('Tura 1 — Twoja tura');

      sent.reply({
        ...matchView(),
        version: 12,
        turn: { number: 3, active: 'PLAYER', timeLimitSeconds: null, bonusSeconds: 0 },
      });
      await fixture.whenStable();
      // The answer is newer than the view that waited, so the board never steps back to it.
      expect(text(element.querySelector('.turn'))).toBe('Tura 3 — Twoja tura');
      expect(button(element, '.end-turn').disabled).toBe(false);
    });

    it('shows a view that waited for a move after its answer when it is newer than the answer', async () => {
      const fixture = await renderFixture({ ...matchView(), version: 10 });
      const element = fixture.nativeElement as HTMLElement;

      button(element, '.end-turn').click();
      await fixture.whenStable();
      const sent = transport.expectSend('end-turn');
      transport.emit(
        {
          ...matchView(),
          version: 13,
          turn: { number: 2, active: 'PLAYER', timeLimitSeconds: null, bonusSeconds: 0 },
        },
        'another-request',
      );
      await fixture.whenStable();

      sent.reply({
        ...matchView(),
        version: 12,
        turn: { number: 3, active: 'PLAYER', timeLimitSeconds: null, bonusSeconds: 0 },
      });
      await fixture.whenStable();
      // The answer is shown, then the newer view that waited for the table to be idle.
      expect(text(element.querySelector('.turn'))).toBe('Tura 2 — Twoja tura');
      expect(button(element, '.end-turn').disabled).toBe(false);
    });

    it('ignores an error carrying another requestId', async () => {
      const fixture = await renderFixture(matchView());
      const element = fixture.nativeElement as HTMLElement;

      button(element, '.end-turn').click();
      await fixture.whenStable();
      const sent = transport.expectSend('end-turn');
      transport.fail('REJECTED', 'another-request');
      await fixture.whenStable();
      expect(element.querySelector('.message')).toBeNull();
      expect(button(element, '.end-turn').disabled).toBe(true);

      sent.reply(matchView());
      await fixture.whenStable();
      expect(button(element, '.end-turn').disabled).toBe(false);
    });

    it('shows a view nobody asked for at once while the table is idle', async () => {
      const fixture = await renderFixture(matchView());
      const element = fixture.nativeElement as HTMLElement;

      transport.emit({
        ...matchView('OPPONENT'),
        turn: { number: 2, active: 'OPPONENT', timeLimitSeconds: null, bonusSeconds: 0 },
      });
      await fixture.whenStable();

      expect(text(element.querySelector('.turn'))).toBe('Tura 2 — tura przeciwnika');
    });

    it('ignores a view nobody asked for that repeats the table, so the hand keeps flying in', async () => {
      const match = matchView();
      const fixture = await renderFixture(match);
      const element = fixture.nativeElement as HTMLElement;
      expect(handCards(element).every((card) => card.classList.contains('drawn'))).toBe(true);

      // E.g. the resync after the socket connects: the same state, as a new object.
      transport.emit(structuredClone(match));
      await fixture.whenStable();

      expect(handCards(element).every((card) => card.classList.contains('drawn'))).toBe(true);
    });

    it('ignores a view that repeats the table with only a newer version, so the hand keeps flying in', async () => {
      const match = matchView();
      const fixture = await renderFixture(match);
      const element = fixture.nativeElement as HTMLElement;
      expect(handCards(element).every((card) => card.classList.contains('drawn'))).toBe(true);

      // E.g. a resync after a change the view does not show (a pending replay cleared).
      transport.emit({ ...structuredClone(match), version: match.version + 1 });
      await fixture.whenStable();

      expect(handCards(element).every((card) => card.classList.contains('drawn'))).toBe(true);
    });

    it('gives up a move unanswered for 10 s and resyncs', async () => {
      const fixture = await renderFixture(matchView());
      const element = fixture.nativeElement as HTMLElement;
      vi.useFakeTimers();

      button(element, '.end-turn').click();
      fixture.detectChanges();
      const sent = transport.expectSend('end-turn');
      vi.advanceTimersByTime(9_999);
      transport.expectNoResync();
      expect(button(element, '.end-turn').disabled).toBe(true);

      vi.advanceTimersByTime(1);
      fixture.detectChanges();
      expect(button(element, '.end-turn').disabled).toBe(false);
      transport.expectResync().reply({
        ...matchView(),
        turn: { number: 2, active: 'PLAYER', timeLimitSeconds: null, bonusSeconds: 0 },
      });
      fixture.detectChanges();
      expect(text(element.querySelector('.turn'))).toBe('Tura 2 — Twoja tura');

      // A late error for the given-up move is ignored: the resync already replaced it.
      sent.fail('FAILED');
      fixture.detectChanges();
      expect(element.querySelector('.message')).toBeNull();
    });

    it('shows no message when a move is answered with UNAUTHORIZED (the interceptor redirects)', async () => {
      const fixture = await renderFixture(matchView());
      const element = fixture.nativeElement as HTMLElement;

      button(element, '.end-turn').click();
      await fixture.whenStable();
      transport.expectSend('end-turn').fail('UNAUTHORIZED');
      await fixture.whenStable();

      expect(element.querySelector('.message')).toBeNull();
      expect(button(element, '.end-turn').disabled).toBe(false);
    });
  });

  describe('queued and stale views', () => {
    const IMPACT_MS = 180;
    const ATTACK_MS = 900;

    beforeEach(() => {
      // jsdom has no Web Animations API: the attack FX of a queued view needs a stand-in.
      Object.defineProperty(HTMLElement.prototype, 'animate', {
        configurable: true,
        value: vi.fn(() => ({ cancel: vi.fn(), finished: Promise.resolve() })),
      });
    });

    afterEach(() => {
      Reflect.deleteProperty(HTMLElement.prototype, 'animate');
    });

    function advance(fixture: ComponentFixture<MatchTable>, ms: number): void {
      vi.advanceTimersByTime(ms);
      fixture.detectChanges();
    }

    function turnLabel(element: HTMLElement): string {
      return text(element.querySelector('.turn'));
    }

    function playerHp(element: HTMLElement): string {
      return text(element.querySelector('.status.player .hp dd'));
    }

    /** boardView() at the server entry `version`, on the player's turn `turn`. */
    function at(version: number, turn: number): MatchView {
      const match = boardView();
      return { ...match, version, turn: { ...match.turn, number: turn } };
    }

    /** Renders boardView() at version 10 with real timers, then installs the fake clock. */
    async function renderAt10(): Promise<ComponentFixture<MatchTable>> {
      const fixture = await renderFixture(at(10, 5));
      vi.useFakeTimers();
      return fixture;
    }

    /** Ends the turn; the answer (version 11) plays back the computer's turn. */
    function endTurnIntoReplay(fixture: ComponentFixture<MatchTable>): void {
      const element = fixture.nativeElement as HTMLElement;
      button(element, '.end-turn').click();
      transport.expectSend('end-turn').reply({ ...endTurnResponse(), version: 11 });
      fixture.detectChanges();
      expect(element.querySelector('.opponent-moving')).not.toBeNull();
    }

    it('shows the views pushed during a playback after it, in arrival order and each once', async () => {
      const fixture = await renderAt10();
      const element = fixture.nativeElement as HTMLElement;
      endTurnIntoReplay(fixture);

      // The first push carries the opponent's attack on the player (3 damage), the second follows.
      const first = at(12, 8);
      transport.emit({
        ...first,
        player: { ...first.player, hp: 27 },
        actions: [
          {
            type: 'ATTACK',
            side: 'OPPONENT',
            attackerId: 21,
            targetId: null,
            damageDealt: 3,
            damageTaken: 0,
            durationMs: ATTACK_MS,
          },
        ],
        fxMs: ATTACK_MS,
      });
      const second = at(13, 9);
      transport.emit({ ...second, player: { ...second.player, hp: 27 } });
      fixture.detectChanges();
      expect(element.querySelector('.opponent-moving')).not.toBeNull();

      // The playback ends; the first push plays its attack over the playback's final state.
      advance(fixture, PLAYBACK_MS);
      expect(element.querySelector('.opponent-moving')).toBeNull();
      expect(turnLabel(element)).toBe('Tura 7 — Twoja tura');
      expect(playerHp(element)).toBe('26/30');
      expect(button(element, '.end-turn').disabled).toBe(true);

      advance(fixture, IMPACT_MS);
      expect(turnLabel(element)).toBe('Tura 8 — Twoja tura');
      expect(playerHp(element)).toBe('27/30');
      expect(button(element, '.end-turn').disabled).toBe(true);

      // Then the second push, once; nothing is played again afterwards.
      advance(fixture, ATTACK_MS - IMPACT_MS);
      expect(turnLabel(element)).toBe('Tura 9 — Twoja tura');
      expect(element.querySelector('[data-fx]')).toBeNull();
      expect(button(element, '.end-turn').disabled).toBe(false);
      advance(fixture, ATTACK_MS);
      expect(turnLabel(element)).toBe('Tura 9 — Twoja tura');
      expect(element.querySelector('[data-fx]')).toBeNull();
      expect(button(element, '.end-turn').disabled).toBe(false);
    });

    it("shows a view pushed during the player's own FX once they are done", async () => {
      const fixture = await renderAt10();
      const element = fixture.nativeElement as HTMLElement;
      characterButtons(element, 'player')[0].click();
      fixture.detectChanges();
      statusTarget(element, 'opponent')!.click();
      fixture.detectChanges();
      const after = at(11, 5);
      transport.expectSend('attack').reply({
        ...after,
        opponent: { ...after.opponent, hp: 26 },
        actions: [
          {
            type: 'ATTACK',
            side: 'PLAYER',
            attackerId: 10,
            targetId: null,
            damageDealt: 4,
            damageTaken: 0,
            durationMs: ATTACK_MS,
          },
        ],
        fxMs: ATTACK_MS,
      });
      fixture.detectChanges();

      // E.g. the other tab of the same player ends the turn while the attack still plays.
      const pushed = at(12, 6);
      transport.emit({ ...pushed, turn: { ...pushed.turn, active: 'OPPONENT' } });
      advance(fixture, ATTACK_MS - 1);
      expect(turnLabel(element)).toBe('Tura 5 — Twoja tura');
      expect(text(element.querySelector('.status.opponent .hp dd'))).toBe('26/30');

      advance(fixture, 1);
      expect(turnLabel(element)).toBe('Tura 6 — tura przeciwnika');
      expect(element.querySelector('[data-fx]')).toBeNull();
    });

    it('drops the waiting views on a resync, and the resync view wins', async () => {
      const fixture = await renderAt10();
      const element = fixture.nativeElement as HTMLElement;
      endTurnIntoReplay(fixture);

      // A language change during the playback resyncs once it ends.
      TestBed.inject(LanguageService).setLanguage('en');
      transport.emit(at(12, 8));
      fixture.detectChanges();
      transport.expectNoResync();

      advance(fixture, PLAYBACK_MS);
      const resync = transport.expectResync();
      // The waiting push was dropped, not shown: the resync's view is newer.
      expect(turnLabel(element)).toBe('Turn 7 — your turn');

      resync.reply(at(13, 9));
      fixture.detectChanges();
      expect(turnLabel(element)).toBe('Turn 9 — your turn');
      expect(button(element, '.end-turn').disabled).toBe(false);
    });

    it('race B: keeps a push that arrived while a resync was awaited over the older resync answer', async () => {
      const fixture = await renderAt10();
      const element = fixture.nativeElement as HTMLElement;

      button(element, '.end-turn').click();
      transport.expectSend('end-turn').fail('STALE');
      fixture.detectChanges();
      const resync = transport.expectResync();

      transport.emit(at(12, 8));
      fixture.detectChanges();
      expect(turnLabel(element)).toBe('Tura 8 — Twoja tura');

      resync.reply(at(11, 6));
      fixture.detectChanges();
      expect(turnLabel(element)).toBe('Tura 8 — Twoja tura');
      expect(button(element, '.end-turn').disabled).toBe(false);
    });

    it('ends an awaited resync when its answer is older than a move answer shown meanwhile', async () => {
      const fixture = await renderAt10();
      const element = fixture.nativeElement as HTMLElement;

      // A resync is awaited (a stale end of turn) ...
      button(element, '.end-turn').click();
      transport.expectSend('end-turn').fail('STALE');
      fixture.detectChanges();
      const resync = transport.expectResync();

      // ... the player attacks before it answers, and the attack's answer (version 12) plays its FX ...
      characterButtons(element, 'player')[0].click();
      fixture.detectChanges();
      statusTarget(element, 'opponent')!.click();
      fixture.detectChanges();
      const after = at(12, 5);
      transport.expectSend('attack').reply({
        ...after,
        opponent: { ...after.opponent, hp: 26 },
        actions: [
          {
            type: 'ATTACK',
            side: 'PLAYER',
            attackerId: 10,
            targetId: null,
            damageDealt: 4,
            damageTaken: 0,
            durationMs: ATTACK_MS,
          },
        ],
        fxMs: ATTACK_MS,
      });
      fixture.detectChanges();

      // ... then the resync's older answer comes and is dropped: the resync is over.
      resync.reply(at(11, 5));
      fixture.detectChanges();

      // A push during the FX waits for it, like any other push.
      const pushed = at(13, 6);
      transport.emit({ ...pushed, turn: { ...pushed.turn, active: 'OPPONENT' } });
      advance(fixture, ATTACK_MS - 1);
      expect(turnLabel(element)).toBe('Tura 5 — Twoja tura');
      expect(text(element.querySelector('.status.opponent .hp dd'))).toBe('26/30');

      advance(fixture, 1);
      expect(turnLabel(element)).toBe('Tura 6 — tura przeciwnika');
      transport.expectNoResync();
    });

    it('race A: keeps the newer board when an older view arrives while the table is idle', async () => {
      const fixture = await renderAt10();
      const element = fixture.nativeElement as HTMLElement;

      transport.emit(at(12, 8));
      fixture.detectChanges();
      expect(turnLabel(element)).toBe('Tura 8 — Twoja tura');

      // E.g. the answer to the reconnect's GET, read before the push was sent.
      transport.emit(at(11, 6));
      fixture.detectChanges();
      expect(turnLabel(element)).toBe('Tura 8 — Twoja tura');
    });

    it('counts a skipped repeat of the board as seen, so a view older than it is ignored', async () => {
      const fixture = await renderAt10();
      const element = fixture.nativeElement as HTMLElement;

      // The same board at a newer version (e.g. a pending replay cleared) is not shown again ...
      transport.emit(at(12, 5));
      fixture.detectChanges();
      expect(turnLabel(element)).toBe('Tura 5 — Twoja tura');

      // ... but the server is at 12 now, so a view from before it (e.g. a late GET answer) is stale.
      transport.emit(at(11, 6));
      fixture.detectChanges();
      expect(turnLabel(element)).toBe('Tura 5 — Twoja tura');
    });

    it('race A: drops a waiting view older than one shown before it once the playback ends', async () => {
      const fixture = await renderAt10();
      const element = fixture.nativeElement as HTMLElement;
      endTurnIntoReplay(fixture);

      transport.emit(at(13, 9));
      transport.emit(at(12, 8));
      fixture.detectChanges();

      advance(fixture, PLAYBACK_MS);
      expect(element.querySelector('.opponent-moving')).toBeNull();
      expect(turnLabel(element)).toBe('Tura 9 — Twoja tura');
      expect(button(element, '.end-turn').disabled).toBe(false);
    });

    it('settles a move whose answer is older than the board shown, and lets the next move go', async () => {
      const fixture = await renderFixture(at(12, 5));
      const element = fixture.nativeElement as HTMLElement;

      button(element, '.end-turn').click();
      fixture.detectChanges();
      transport.expectSend('end-turn').reply(at(11, 6));
      fixture.detectChanges();

      expect(turnLabel(element)).toBe('Tura 5 — Twoja tura');
      expect(button(element, '.end-turn').disabled).toBe(false);
      button(element, '.end-turn').click();
      transport.expectSend('end-turn');
    });

    it('owes no resync after a playback that started while one was awaited is cut short', async () => {
      const fixture = await renderAt10();
      const element = fixture.nativeElement as HTMLElement;

      // A resync is asked for (a language change) while the end of turn is in flight ...
      button(element, '.end-turn').click();
      const endTurn = transport.expectSend('end-turn');
      TestBed.inject(LanguageService).setLanguage('en');
      fixture.detectChanges();
      transport.expectResync();
      // ... and the answer's playback starts before the resync's view came.
      endTurn.reply({ ...endTurnResponse(), version: 11 });
      fixture.detectChanges();
      expect(text(element.querySelector('.opponent-moving'))).toBe('Opponent is moving…');

      // A resign answer cuts the playback.
      button(element, '.aside.right .resign').click();
      fixture.detectChanges();
      button(element, '.resign-confirm').click();
      fixture.detectChanges();
      transport
        .expectSend('resign')
        .reply({ ...finishedView('OPPONENT', 'RESIGNED'), version: 12 });
      fixture.detectChanges();
      expect(element.querySelector('.opponent-moving')).toBeNull();

      // A later playback ends with a push waiting behind it.
      transport.emit({ ...endTurnResponse(), version: 13 });
      fixture.detectChanges();
      expect(element.querySelector('.opponent-moving')).not.toBeNull();
      transport.emit(at(14, 9));
      advance(fixture, PLAYBACK_MS);

      transport.expectNoResync();
      expect(element.querySelector('.opponent-moving')).toBeNull();
      expect(turnLabel(element)).toBe('Turn 9 — your turn');
      expect(button(element, '.end-turn').disabled).toBe(false);
    });

    it('still refetches for a language changed during a playback that is cut short', async () => {
      const fixture = await renderAt10();
      const element = fixture.nativeElement as HTMLElement;
      endTurnIntoReplay(fixture);

      // A resign is sent during the playback, then the language changes before its answer.
      button(element, '.aside.right .resign').click();
      fixture.detectChanges();
      button(element, '.resign-confirm').click();
      fixture.detectChanges();
      const resign = transport.expectSend('resign');
      TestBed.inject(LanguageService).setLanguage('en');
      fixture.detectChanges();
      transport.expectNoResync();

      // The answer, rendered before the change, cuts the playback: the view in the new language
      // is still fetched.
      resign.reply({ ...finishedView('OPPONENT', 'RESIGNED'), version: 12 });
      fixture.detectChanges();
      expect(element.querySelector('.opponent-moving')).toBeNull();
      transport.expectResync();
    });
  });

  describe('turn countdown', () => {
    const LIMIT = 45;

    function timed(match: MatchView, limit: number | null = LIMIT): MatchView {
      return { ...match, turn: { ...match.turn, timeLimitSeconds: limit } };
    }

    /** endTurnResponse() whose final state is the player's turn with the time limit. */
    function timedEndTurnResponse(): MatchView {
      return timed(endTurnResponse());
    }

    /** Shows a match handed over by new-match under the fake clock, without GET /current. */
    function renderStarted(match: MatchView): ComponentFixture<MatchTable> {
      TestBed.inject(GameService).setStartedMatch(match);
      vi.useFakeTimers();
      const fixture = TestBed.createComponent(MatchTable);
      fixture.detectChanges();
      return fixture;
    }

    function advance(fixture: ComponentFixture<MatchTable>, ms: number): void {
      vi.advanceTimersByTime(ms);
      fixture.detectChanges();
    }

    function timer(element: HTMLElement): string | null {
      const found = element.querySelector('.turn-timer');
      return found === null ? null : text(found);
    }

    it('starts after the playback and counts down from the turn limit', () => {
      const fixture = renderStarted(timedEndTurnResponse());
      const element = fixture.nativeElement as HTMLElement;

      expect(text(element.querySelector('.opponent-moving'))).toBe('Ruch przeciwnika…');
      expect(timer(element)).toBeNull();
      advance(fixture, FIRST_STEP_MS);
      expect(timer(element)).toBeNull();
      // The last step still plays (over the final view) before the countdown starts.
      advance(fixture, STEP_MS);
      expect(timer(element)).toBeNull();
      advance(fixture, STEP_MS - 1);
      expect(timer(element)).toBeNull();

      advance(fixture, 1);
      expect(element.querySelector('.opponent-moving')).toBeNull();
      expect(timer(element)).toBe('Pozostało: 45 s');
      expect(element.querySelector('.turn-timer')?.getAttribute('role')).toBe('timer');
      expect(element.querySelector('.turn-timer.urgent')).toBeNull();
      const bar = () => element.querySelector<HTMLElement>('.turn-timer .bar span')!.style.width;
      expect(bar()).toBe('100%');

      advance(fixture, 1000);
      expect(timer(element)).toBe('Pozostało: 44 s');
      advance(fixture, 34_000);
      expect(timer(element)).toBe('Pozostało: 10 s');
      expect(element.querySelector('.turn-timer.urgent')).not.toBeNull();
      expect(parseFloat(bar())).toBeCloseTo((10 / 45) * 100);
    });

    it('shows the countdown in English', () => {
      TestBed.inject(LanguageService).setLanguage('en');
      const fixture = renderStarted(timed(boardView()));

      expect(timer(fixture.nativeElement as HTMLElement)).toBe('Time left: 45 s');
    });

    it('sends end-turn when the countdown reaches zero', () => {
      const fixture = renderStarted(timed(boardView()));
      const element = fixture.nativeElement as HTMLElement;

      advance(fixture, (LIMIT - 1) * 1000);
      expect(timer(element)).toBe('Pozostało: 1 s');
      transport.expectNoSend('end-turn');

      advance(fixture, 1000);
      const request = transport.expectSend('end-turn');
      expect(request.move).toEqual({ kind: 'end-turn', matchId: MATCH_ID, turn: 5 });
      request.reply(timedEndTurnResponse());
      fixture.detectChanges();

      // The playback of the computer turn stops the countdown; the next turn starts it again.
      expect(timer(element)).toBeNull();
      advance(fixture, PLAYBACK_MS);
      expect(timer(element)).toBe('Pozostało: 45 s');
    });

    it('sends end-turn at zero only after the request in flight settles', () => {
      const fixture = renderStarted(timed(matchView()));
      const element = fixture.nativeElement as HTMLElement;

      advance(fixture, (LIMIT - 1) * 1000);
      playButtons(element)[0].click();
      const play = transport.expectSend('play');

      advance(fixture, 1000);
      transport.expectNoSend('end-turn');
      expect(timer(element)).toBe('Pozostało: 0 s');

      play.reply(timed(matchView()));
      fixture.detectChanges();
      const request = transport.expectSend('end-turn');
      expect(request.move).toEqual({ kind: 'end-turn', matchId: MATCH_ID, turn: 1 });
    });

    it('drops the owed end-turn when the request in flight at zero gets a 409', () => {
      const fixture = renderStarted(timed(matchView()));
      const element = fixture.nativeElement as HTMLElement;

      advance(fixture, (LIMIT - 1) * 1000);
      playButtons(element)[0].click();
      const play = transport.expectSend('play');
      advance(fixture, 1000);

      play.fail('STALE');
      fixture.detectChanges();
      transport.expectResync();
      transport.expectNoSend('end-turn');
    });

    it('cancels the attack selection at zero and ends the turn', () => {
      const fixture = renderStarted(timed(boardView()));
      const element = fixture.nativeElement as HTMLElement;

      advance(fixture, (LIMIT - 1) * 1000);
      characterButtons(element, 'player')[0].click();
      fixture.detectChanges();
      expect(statusTarget(element, 'opponent')).not.toBeNull();

      advance(fixture, 1000);
      expect(statusTarget(element, 'opponent')).toBeNull();
      expect(element.querySelector('.cancel-attack')).toBeNull();
      expect(element.querySelector('.lifted')).toBeNull();
      transport.expectSend('end-turn');
      transport.expectNoSend('attack');
    });

    it('cancels the event target selection at zero and ends the turn', () => {
      const fixture = renderStarted(timed(targetView()));
      const element = fixture.nativeElement as HTMLElement;

      advance(fixture, (LIMIT - 1) * 1000);
      playButtons(element)[2].click();
      fixture.detectChanges();
      expect(element.querySelector('.choose-target')).not.toBeNull();

      advance(fixture, 1000);
      expect(element.querySelector('.choose-target')).toBeNull();
      expect(statusTarget(element, 'opponent')).toBeNull();
      transport.expectSend('end-turn');
      transport.expectNoSend('play');
    });

    it('keeps counting through a move in the same turn', () => {
      const fixture = renderStarted(timed(matchView()));
      const element = fixture.nativeElement as HTMLElement;

      advance(fixture, 5000);
      playButtons(element)[0].click();
      transport.expectSend('play').reply(timed(matchView()));
      fixture.detectChanges();

      expect(timer(element)).toBe('Pozostało: 40 s');
    });

    it('adds the card-play bonus to the countdown and to the bar limit', () => {
      const fixture = renderStarted(timed(matchView()));
      const element = fixture.nativeElement as HTMLElement;
      const bar = () => element.querySelector<HTMLElement>('.turn-timer .bar span')!.style.width;

      advance(fixture, 5000);
      expect(timer(element)).toBe('Pozostało: 40 s');
      playButtons(element)[0].click();
      const played = timed(matchView());
      transport.expectSend('play').reply({ ...played, turn: { ...played.turn, bonusSeconds: 7 } });
      fixture.detectChanges();

      expect(timer(element)).toBe('Pozostało: 47 s');
      // The bar's limit is 45 + 7 = 52 s.
      expect(parseFloat(bar())).toBeCloseTo((47 / 52) * 100);

      advance(fixture, 1000);
      expect(timer(element)).toBe('Pozostało: 46 s');
    });

    it('does not run without a time limit', () => {
      const fixture = renderStarted(timed(matchView(), null));
      const element = fixture.nativeElement as HTMLElement;
      expect(timer(element)).toBeNull();

      advance(fixture, LIMIT * 1000);
      transport.expectNoSend('end-turn');
      fixture.destroy();
    });

    it('stops when the match ends', () => {
      const fixture = renderStarted(timed(matchView()));
      const element = fixture.nativeElement as HTMLElement;

      button(element, '.end-turn').click();
      transport.expectSend('end-turn').reply(finishedView('PLAYER', 'HP_DEPLETED'));
      fixture.detectChanges();

      expect(timer(element)).toBeNull();
      advance(fixture, LIMIT * 1000);
      transport.expectNoSend('end-turn');
    });

    it('stops when the component is destroyed', () => {
      const fixture = renderStarted(timed(matchView()));

      fixture.destroy();
      vi.advanceTimersByTime(LIMIT * 1000);

      transport.expectNoSend('end-turn');
    });
  });

  describe('against another player, and resigning', () => {
    const LIMIT = 45;

    /** A match against Ada (a human), on `active`'s turn with the turn limit. */
    function pvpView(active: Side = 'OPPONENT'): MatchView {
      const match = matchView(active);
      return {
        ...match,
        mode: 'PVP',
        turn: { ...match.turn, timeLimitSeconds: LIMIT },
        opponent: {
          ...match.opponent,
          profile: { displayName: 'Ada', avatarUrl: 'https://example.com/ada.png' },
        },
      };
    }

    function finished(winner: Side, reason: EndReason, mode: MatchView['mode']): MatchView {
      return { ...finishedView(winner, reason), mode };
    }

    /** Shows a match handed over by the join or invite screen, under the fake clock. */
    function renderStarted(match: MatchView): ComponentFixture<MatchTable> {
      TestBed.inject(GameService).setStartedMatch(match);
      vi.useFakeTimers();
      const fixture = TestBed.createComponent(MatchTable);
      fixture.detectChanges();
      return fixture;
    }

    function advance(fixture: ComponentFixture<MatchTable>, ms: number): void {
      vi.advanceTimersByTime(ms);
      fixture.detectChanges();
    }

    it('shows each player’s own name, avatar and faction in their status panel', async () => {
      TestBed.inject(AuthService).loadMe().subscribe();
      httpTesting.expectOne('/api/me').flush({
        provider: 'github',
        displayName: 'Grace',
        avatarUrl: 'https://example.com/grace.png',
      });
      const element = await renderWithMatch(pvpView());

      const panel = element.querySelector('.status.opponent')!;
      expect(text(panel.querySelector('.name'))).toBe('Ada');
      expect(text(panel.querySelector('.faction-name'))).toBe('Testerzy');
      expect(panel.querySelector('img.avatar')?.getAttribute('src')).toBe(
        'https://example.com/ada.png',
      );
      const ownPanel = element.querySelector('.status.player')!;
      expect(text(ownPanel.querySelector('.name'))).toBe('Grace');
      expect(text(ownPanel.querySelector('.faction-name'))).toBe('Developerzy');
      expect(ownPanel.querySelector('img.avatar')?.getAttribute('src')).toBe(
        'https://example.com/grace.png',
      );
    });

    it('waits for the other player with their countdown, and never ends their turn', () => {
      const fixture = renderStarted(pvpView('OPPONENT'));
      const element = fixture.nativeElement as HTMLElement;

      expect(text(element.querySelector('.opponent-moving'))).toBe('Czekamy na ruch przeciwnika…');
      expect(text(element.querySelector('.opponent-timer'))).toBe('Przeciwnik: 45 s');
      expect(element.querySelector('.opponent-timer')?.getAttribute('role')).toBe('timer');
      expect(button(element, '.end-turn').disabled).toBe(true);

      advance(fixture, 10_000);
      expect(text(element.querySelector('.opponent-timer'))).toBe('Przeciwnik: 35 s');
      advance(fixture, 40_000);
      expect(text(element.querySelector('.opponent-timer'))).toBe('Przeciwnik: 0 s');
      // The server ends the other player's turn; this table sends nothing.
      transport.expectNoSend();
    });

    it("switches from the other player's countdown to the player's own when the turn passes", () => {
      const fixture = renderStarted(pvpView('OPPONENT'));
      const element = fixture.nativeElement as HTMLElement;
      advance(fixture, 20_000);

      transport.emit({ ...pvpView('PLAYER'), turn: { ...pvpView('PLAYER').turn, number: 2 } });
      fixture.detectChanges();

      expect(element.querySelector('.opponent-timer')).toBeNull();
      expect(element.querySelector('.opponent-moving')).toBeNull();
      expect(text(element.querySelector('.turn-timer'))).toBe('Pozostało: 45 s');
      expect(button(element, '.end-turn').disabled).toBe(false);
    });

    /** The end of `side`'s turn: its OVERTIME on the other hero, then the other side's draw. */
    function endOfTurnActions(side: Side): Action[] {
      const other: Side = side === 'PLAYER' ? 'OPPONENT' : 'PLAYER';
      return [
        {
          type: 'ABILITY',
          side,
          sourceInstanceId: 7,
          keyword: 'OVERTIME',
          targets: [{ instanceId: null, side: other, delta: -1 }],
          durationMs: 750,
        },
        other === 'PLAYER'
          ? { type: 'DRAW', side: 'PLAYER', instanceId: 99, durationMs: 0 }
          : { type: 'DRAW', side: 'OPPONENT', instanceId: null, durationMs: 600 },
      ];
    }

    it("plays the other player's end-of-turn OVERTIME before the player's countdown starts", () => {
      const fixture = renderStarted(pvpView('OPPONENT'));
      const element = fixture.nativeElement as HTMLElement;
      const fxPlay = vi.spyOn(fixture.debugElement.injector.get(FxPlayer), 'play');
      const actions = endOfTurnActions('OPPONENT');
      advance(fixture, 20_000);

      transport.emit({
        ...pvpView('PLAYER'),
        turn: { ...pvpView('PLAYER').turn, number: 2 },
        actions,
        fxMs: 750,
      });
      fixture.detectChanges();

      expect(fxPlay).toHaveBeenLastCalledWith(actions, expect.anything());
      expect(element.querySelector('.opponent-timer')).toBeNull();
      expect(element.querySelector('.turn-timer')).toBeNull();
      expect(button(element, '.end-turn').disabled).toBe(true);
      advance(fixture, 749);
      expect(element.querySelector('.turn-timer')).toBeNull();

      advance(fixture, 1);
      expect(text(element.querySelector('.turn-timer'))).toBe('Pozostało: 45 s');
      expect(button(element, '.end-turn').disabled).toBe(false);
      advance(fixture, 1000);
      expect(text(element.querySelector('.turn-timer'))).toBe('Pozostało: 44 s');
    });

    it("plays the player's own end-of-turn OVERTIME before the other player's countdown starts", () => {
      const fixture = renderStarted(pvpView('PLAYER'));
      const element = fixture.nativeElement as HTMLElement;
      const fxPlay = vi.spyOn(fixture.debugElement.injector.get(FxPlayer), 'play');
      const actions = endOfTurnActions('PLAYER');

      button(element, '.end-turn').click();
      transport.expectSend('end-turn').reply({
        ...pvpView('OPPONENT'),
        turn: { ...pvpView('OPPONENT').turn, number: 2 },
        actions,
        fxMs: 1350,
      });
      fixture.detectChanges();

      expect(fxPlay).toHaveBeenLastCalledWith(actions, expect.anything());
      expect(element.querySelector('.turn-timer')).toBeNull();
      expect(element.querySelector('.opponent-timer')).toBeNull();
      advance(fixture, 1349);
      expect(element.querySelector('.opponent-timer')).toBeNull();

      advance(fixture, 1);
      expect(text(element.querySelector('.opponent-timer'))).toBe('Przeciwnik: 45 s');
    });

    it('shows the waiting text and the countdown in English', () => {
      TestBed.inject(LanguageService).setLanguage('en');
      const fixture = renderStarted(pvpView('OPPONENT'));
      const element = fixture.nativeElement as HTMLElement;

      expect(text(element.querySelector('.opponent-moving'))).toBe('Waiting for your opponent…');
      expect(text(element.querySelector('.opponent-timer'))).toBe('Opponent: 45 s');
    });

    it("resigns after the confirm step, also on the other player's turn", async () => {
      const fixture = await renderFixture(pvpView('OPPONENT'));
      const element = fixture.nativeElement as HTMLElement;

      button(element, '.aside.right .resign').click();
      await fixture.whenStable();
      const overlay = element.querySelector('.resign-overlay')!;
      expect(text(overlay.querySelector('h2'))).toBe('Poddać partię?');
      expect(text(overlay)).toContain('Przeciwnik wygra tę partię.');
      transport.expectNoSend();

      button(overlay, '.resign-confirm').click();
      await fixture.whenStable();
      const request = transport.expectSend('resign');
      expect(request.move).toEqual({ kind: 'resign', matchId: MATCH_ID });
      expect(element.querySelector('.resign-overlay')).toBeNull();
      expect(button(element, '.aside.right .resign').disabled).toBe(true);

      request.reply(finished('OPPONENT', 'RESIGNED', 'PVP'));
      await fixture.whenStable();
      expect(text(element.querySelector('.result h2'))).toBe('Przegrana');
      expect(text(element.querySelector('.result-reason'))).toBe('Przegrywasz: poddajesz partię');
      expect(element.querySelector('.aside.right .resign')).toBeNull();
    });

    it('resigns while the computer moves are played back', () => {
      const fixture = renderStarted(endTurnResponse());
      const element = fixture.nativeElement as HTMLElement;
      expect(element.querySelector('.opponent-moving')).not.toBeNull();

      button(element, '.aside.right .resign').click();
      fixture.detectChanges();
      button(element, '.resign-confirm').click();
      fixture.detectChanges();

      transport.expectSend('resign').reply(finished('OPPONENT', 'RESIGNED', 'COMPUTER'));
      fixture.detectChanges();
      expect(element.querySelector('.opponent-moving')).toBeNull();
      expect(text(element.querySelector('.result-reason'))).toBe('Przegrywasz: poddajesz partię');
    });

    it('closes the confirm step without resigning and gives focus back to the button', async () => {
      const fixture = await renderFixture(pvpView('PLAYER'));
      const element = fixture.nativeElement as HTMLElement;

      button(element, '.aside.right .resign').click();
      await fixture.whenStable();
      button(element, '.resign-cancel').click();
      await fixture.whenStable();

      expect(element.querySelector('.resign-overlay')).toBeNull();
      expect(document.activeElement).toBe(element.querySelector('.aside.right .resign'));
      transport.expectNoSend();
    });

    it('tells a resign or an abandonment as the backend log does', async () => {
      const cases: [Side, EndReason, string][] = [
        ['PLAYER', 'RESIGNED', 'Wygrywasz: przeciwnik się poddał'],
        ['OPPONENT', 'RESIGNED', 'Przegrywasz: poddajesz partię'],
        [
          'PLAYER',
          'ABANDONED',
          'Wygrywasz: przeciwnik opuścił partię — czas tury minął 3 razy z rzędu',
        ],
        [
          'OPPONENT',
          'ABANDONED',
          'Przegrywasz: opuszczasz partię — czas tury minął 3 razy z rzędu',
        ],
      ];
      const fixture = await renderFixture(finished('PLAYER', 'RESIGNED', 'PVP'));
      const element = fixture.nativeElement as HTMLElement;

      for (const [winner, reason, expected] of cases) {
        transport.emit(finished(winner, reason, 'PVP'));
        await fixture.whenStable();
        expect(text(element.querySelector('.result-reason'))).toBe(expected);
      }
    });

    it('links a finished PvP match back to the lobby instead of a computer rematch', async () => {
      for (const winner of ['PLAYER', 'OPPONENT'] as const) {
        const element = await renderWithMatch(finished(winner, 'HP_DEPLETED', 'PVP'));
        expect(text(element.querySelector('app-rematch'))).toContain('Wróć do lobby');
        expect(text(element.querySelector('app-rematch button'))).toBe('Rewanż');
      }
    });

    it('tells a resign or an abandonment in English', async () => {
      TestBed.inject(LanguageService).setLanguage('en');
      const fixture = await renderFixture(finished('PLAYER', 'RESIGNED', 'PVP'));
      const element = fixture.nativeElement as HTMLElement;
      expect(text(element.querySelector('.result-reason'))).toBe('You win: your opponent resigned');

      for (const [winner, expected] of [
        ['OPPONENT', 'You lose: you resigned'],
        ['PLAYER', 'You win: your opponent abandoned the match — 3 turns in a row timed out'],
        ['OPPONENT', 'You lose: you abandoned the match — 3 turns in a row timed out'],
      ] as const) {
        const reason: EndReason = expected.includes('resigned') ? 'RESIGNED' : 'ABANDONED';
        transport.emit(finished(winner, reason, 'PVP'));
        await fixture.whenStable();
        expect(text(element.querySelector('.result-reason'))).toBe(expected);
      }
    });
  });

  it('shows the win with its reason and rematch action, with no move left', async () => {
    const element = await renderWithMatch(finishedView('PLAYER', 'HP_DEPLETED'));

    const result = element.querySelector('.result')!;
    expect(result.closest('main')).not.toBeNull();
    expect(result.classList).toContain('win');
    expect(text(result.querySelector('h2'))).toBe('Wygrana');
    expect(text(result.querySelector('.result-reason'))).toBe(
      'Przyczyna: HP spadło do 0 lub niżej',
    );
    expect(text(result.querySelector('app-rematch button'))).toBe('Rewanż');
    expect(element.querySelector('.end-turn')).toBeNull();
    expect(element.querySelector('.status-target')).toBeNull();
    const buttons = moveButtons(element);
    expect(buttons.length).toBe(5);
    expect(buttons.every((candidate) => candidate.classList.contains('card-action'))).toBe(true);
    expect(buttons.every((candidate) => candidate.disabled)).toBe(true);
  });

  it.each(['computer', 'offer', 'accept'] as const)('picks a faction for %s', async (flow) => {
    const offer = {
      state: 'OFFERED' as const,
      byMe: false,
      factionId: 'developers',
      deckName: 'Developerzy',
      reason: null,
    };
    const game: MatchView = {
      ...finishedView('PLAYER', 'HP_DEPLETED'),
      mode: flow === 'computer' ? 'COMPUTER' : 'PVP',
      rematch: flow === 'accept' ? offer : null,
    };
    const fixture = await renderFixture(game);
    const root = fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      Array.from(root.querySelectorAll<HTMLButtonElement>('app-rematch button')).find(
        (candidate) => text(candidate) === label,
      )!;
    if (flow !== 'accept') {
      button('Rewanż').click();
      await fixture.whenStable();
    }
    httpTesting
      .expectOne('/api/factions')
      .flush([{ id: 'testers', name: 'Testerzy', description: '' }]);
    await fixture.whenStable();
    root.querySelector<HTMLInputElement>('app-faction-picker input')!.click();
    await fixture.whenStable();
    button(flow === 'accept' ? 'Przyjmij' : 'Rewanż').click();
    httpTesting.expectOne({ method: 'GET', url: '/api/decks' }).flush([
      { id: 'deck-tst-broken', name: 'Stara', factionId: 'testers', cardCount: 30, valid: false },
      { id: 'deck-tst', name: 'Testerzy', factionId: 'testers', cardCount: 30, valid: true },
    ]);
    const url = '/api/matches/' + game.matchId + '/rematch';
    const request = httpTesting.expectOne(
      flow === 'computer' ? '/api/matches' : flow === 'accept' ? url + '/accept' : url,
    );
    expect(request.request.body).toEqual({ deckId: 'deck-tst' });
    if (flow === 'offer') {
      request.flush({ ...game, rematch: { ...offer, byMe: true } });
      await fixture.whenStable();
      expect(text(root.querySelector('app-rematch'))).toContain('Czekamy na przeciwnika');
      button('Anuluj').click();
      const cancel = httpTesting.expectOne(url);
      expect(cancel.request.method).toBe('DELETE');
      cancel.flush(null);
    } else {
      request.flush({ ...matchView(), matchId: 'new-match' });
      await fixture.whenStable();
      expect(root.querySelector('.result')).toBeNull();
    }
  });

  it.each([
    ['LEFT', true, 'Przeciwnik wrócił do lobby — rewanż anulowany'],
    ['WITHDRAWN', false, 'Przeciwnik anulował rewanż'],
    ['EXPIRED', true, 'Propozycja rewanżu wygasła'],
  ] as const)('explains a rematch ending with %s', async (reason, byMe, message) => {
    const root = await renderWithMatch({
      ...finishedView('PLAYER', 'RESIGNED'),
      mode: 'PVP',
      rematch: {
        state: reason === 'EXPIRED' ? 'EXPIRED' : 'CANCELLED',
        factionId: 'testers',
        deckName: 'Testerzy',
        byMe,
        reason,
      },
    });
    expect(text(root.querySelector('app-rematch [role=status]'))).toBe(message);
    expect(text(root.querySelector('app-rematch button'))).toBe(
      reason === 'LEFT' ? 'Wróć do lobby' : 'Rewanż',
    );
  });

  it('shows the loss and the real HP below zero', async () => {
    const element = await renderWithMatch(finishedView('OPPONENT', 'EMPTY_DECK'));

    expect(text(element.querySelector('.result h2'))).toBe('Przegrana');
    expect(text(element.querySelector('.result-reason'))).toBe('Przyczyna: pusta talia');
    expect(text(element.querySelector('.status.player .hp dd'))).toBe('-3/30');
  });

  it('shows the result in English', async () => {
    TestBed.inject(LanguageService).setLanguage('en');

    const element = await renderWithMatch(finishedView('OPPONENT', 'HP_DEPLETED'));

    expect(text(element.querySelector('.result h2'))).toBe('Defeat');
    expect(text(element.querySelector('.result-reason'))).toBe('Reason: HP dropped to 0 or below');
    expect(text(element.querySelector('app-rematch button'))).toBe('Rematch');
  });

  it('renders log entries in chronological order', async () => {
    const element = await renderWithMatch({
      ...matchView(),
      log: [
        { side: 'PLAYER', text: 'Zagrywasz: Junior Dev', reason: false },
        { side: 'OPPONENT', text: 'Przeciwnik zagrywa: Tech Lead', reason: false },
        { side: 'OPPONENT', text: 'Tech Lead atakuje Cię i zadaje 8 obrażeń', reason: false },
      ],
    });

    const entries = Array.from(element.querySelectorAll('.log .log-entry')).map(text);
    expect(entries).toEqual([
      'Zagrywasz: Junior Dev',
      'Przeciwnik zagrywa: Tech Lead',
      'Tech Lead atakuje Cię i zadaje 8 obrażeń',
    ]);
    expect(text(element.querySelector('.log h2'))).toBe('Przebieg partii');
  });

  describe('overlays and states', () => {
    const GRAVEYARD: GraveyardCard[] = [
      {
        instanceId: 50,
        cardId: 'dev-1',
        name: 'Junior Dev',
        type: 'CHARACTER',
        cost: 1,
        faction: 'developers',
        attack: 2,
        health: 3,
        ability: { keyword: 'RUSH', text: 'Atakuje w turze zagrania.' },
        duration: null,
        effects: [],
        text: 'Pierwszy commit.',
      },
      {
        instanceId: 51,
        cardId: 'neu-1',
        name: 'Kawa',
        type: 'EVENT',
        cost: 5,
        faction: 'neutral',
        attack: null,
        health: null,
        ability: null,
        duration: 2,
        effects: [{ kind: 'DRAW', scope: 'SELF', amount: 1, text: 'Dobierz 1 kartę' }],
        text: 'Czarna, bez cukru.',
      },
    ];

    function graveyardView(): MatchView {
      const match = matchView();
      return {
        ...match,
        player: { ...match.player, graveyardCount: 2, graveyard: GRAVEYARD },
      };
    }

    function opener(element: HTMLElement, side: 'player' | 'opponent'): HTMLButtonElement {
      return button(element, `.status.${side} .graveyard-open`);
    }

    function overlay(element: HTMLElement): Element | null {
      return element.querySelector('app-board-overlay.graveyard-overlay');
    }

    it('opens the player graveyard as compact cards from `graveyard` and moves focus to its heading', async () => {
      const fixture = await renderFixture(graveyardView());
      const element = fixture.nativeElement as HTMLElement;
      const open = opener(element, 'player');
      expect(label(open)).toBe('Cmentarz 2 — pokaż karty');
      expect(open.getAttribute('aria-expanded')).toBe('false');
      expect(overlay(element)).toBeNull();

      open.click();
      await fixture.whenStable();

      const dialog = overlay(element)!;
      expect(dialog.closest('main')).not.toBeNull();
      expect(dialog.getAttribute('role')).toBe('dialog');
      const heading = dialog.querySelector('h2')!;
      expect(text(heading)).toBe('Twój cmentarz');
      expect(dialog.getAttribute('aria-labelledby')).toBe(heading.id);
      expect(document.activeElement).toBe(heading);
      expect(open.getAttribute('aria-expanded')).toBe('true');
      const cards = Array.from(dialog.querySelectorAll('.graveyard-card app-card.compact'));
      expect(cards.map((card) => label(card.querySelector('article')))).toEqual([
        'Junior Dev',
        'Kawa',
      ]);
      expect(cards.map((card) => card.getAttribute('data-faction'))).toEqual([
        'developers',
        'neutral',
      ]);
      expect(label(cards[1].querySelector('.cost'))).toBe('Koszt 5');
      expect(text(cards[0].querySelector('.stat.attack'))).toBe('2');
      expect(text(cards[0].querySelector('.stat.hp'))).toBe('3');
      expect(cards[1].querySelector('.stat')).toBeNull();
    });

    it('shows a clicked graveyard card in full with its ability, and hides it on a second click', async () => {
      const fixture = await renderFixture(graveyardView());
      const element = fixture.nativeElement as HTMLElement;
      opener(element, 'player').click();
      await fixture.whenStable();
      const dialog = overlay(element)!;
      const toggles = Array.from(dialog.querySelectorAll<HTMLButtonElement>('.card-toggle'));
      expect(toggles.map(label)).toEqual(['Pokaż kartę: Junior Dev', 'Pokaż kartę: Kawa']);
      expect(dialog.querySelector('app-card.details')).toBeNull();

      toggles[0].click();
      await fixture.whenStable();
      const details = dialog.querySelector('app-card.details')!;
      expect(toggles[0].getAttribute('aria-pressed')).toBe('true');
      expect(label(details.querySelector('article'))).toBe('Junior Dev');
      expect(text(details.querySelector('.ability'))).toBe('Atakuje w turze zagrania.');
      expect(text(details.querySelector('.text'))).toBe('Pierwszy commit.');

      toggles[1].click();
      await fixture.whenStable();
      expect(toggles[0].getAttribute('aria-pressed')).toBe('false');
      expect(text(dialog.querySelector('app-card.details .effect'))).toBe('Dobierz 1 kartę');

      toggles[1].click();
      await fixture.whenStable();
      expect(toggles[1].getAttribute('aria-pressed')).toBe('false');
      expect(dialog.querySelector('app-card.details')).toBeNull();
    });

    it('closes the graveyard with Escape and gives focus back to its button', async () => {
      const fixture = await renderFixture(graveyardView());
      const element = fixture.nativeElement as HTMLElement;
      opener(element, 'player').click();
      await fixture.whenStable();

      overlay(element)!
        .querySelector('h2')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await fixture.whenStable();

      expect(overlay(element)).toBeNull();
      expect(document.activeElement).toBe(opener(element, 'player'));
      expect(opener(element, 'player').getAttribute('aria-expanded')).toBe('false');
    });

    it('closes the graveyard with its close button or its opener, giving focus back', async () => {
      const fixture = await renderFixture(graveyardView());
      const element = fixture.nativeElement as HTMLElement;
      opener(element, 'opponent').click();
      await fixture.whenStable();
      expect(text(overlay(element)!.querySelector('h2'))).toBe('Cmentarz przeciwnika');
      expect(text(overlay(element)!.querySelector('.none'))).toBe('brak');

      button(overlay(element)!, '.overlay-close').click();
      await fixture.whenStable();
      expect(overlay(element)).toBeNull();
      expect(document.activeElement).toBe(opener(element, 'opponent'));

      opener(element, 'opponent').click();
      await fixture.whenStable();
      expect(overlay(element)).not.toBeNull();
      opener(element, 'opponent').click();
      await fixture.whenStable();
      expect(overlay(element)).toBeNull();
    });

    it("switches to the other side's graveyard from its button", async () => {
      const fixture = await renderFixture(graveyardView());
      const element = fixture.nativeElement as HTMLElement;
      opener(element, 'opponent').click();
      await fixture.whenStable();

      opener(element, 'player').click();
      await fixture.whenStable();

      expect(element.querySelectorAll('app-board-overlay.graveyard-overlay').length).toBe(1);
      expect(text(overlay(element)!.querySelector('h2'))).toBe('Twój cmentarz');
      expect(opener(element, 'opponent').getAttribute('aria-expanded')).toBe('false');
      expect(opener(element, 'player').getAttribute('aria-expanded')).toBe('true');
    });

    it('shows the game over as a non-closable dialog that takes focus, with the graveyard above it', async () => {
      const finished = finishedView('OPPONENT', 'HP_DEPLETED');
      const fixture = await renderFixture({
        ...finished,
        player: { ...finished.player, graveyardCount: 2, graveyard: GRAVEYARD },
      });
      const element = fixture.nativeElement as HTMLElement;

      const result = element.querySelector('app-board-overlay.result')!;
      expect(result.getAttribute('role')).toBe('dialog');
      expect(result.querySelector('.overlay-close')).toBeNull();
      expect(document.activeElement).toBe(result.querySelector('h2'));

      // Escape does not close the game over.
      result.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await fixture.whenStable();
      expect(element.querySelector('app-board-overlay.result')).not.toBeNull();

      // The graveyard stays reachable behind it and opens on top of it.
      opener(element, 'player').click();
      await fixture.whenStable();
      expect(element.querySelector('app-board-overlay.result')).not.toBeNull();
      expect(overlay(element)!.querySelectorAll('.graveyard-card').length).toBe(2);
    });

    it('shows "brak" for a zone without active events', async () => {
      const element = await renderWithMatch();

      expect(text(element.querySelector('.zone.player .side .none'))).toBe('brak');
      expect(element.querySelector('.zone.player .events-open')).toBeNull();
    });

    const SPRINT: ActiveEvent = {
      instanceId: 30,
      cardId: 'ev',
      name: 'Sprint',
      turnsLeft: 2,
      effects: [BUFF],
      targetName: 'Tech Lead',
      cost: 3,
      faction: 'neutral',
    };
    const FREEZE: ActiveEvent = {
      instanceId: 31,
      cardId: 'ev2',
      name: 'Code Freeze',
      turnsLeft: 1,
      effects: [{ kind: 'RUSH', scope: 'OWN_BOARD', amount: 0, text: 'Własne postacie: Szarża' }],
      targetName: null,
      cost: 4,
      faction: 'testers',
    };

    function eventsView(): MatchView {
      const match = matchView();
      return {
        ...match,
        player: { ...match.player, activeEvents: [SPRINT, FREEZE] },
        opponent: { ...match.opponent, activeEvents: [FREEZE] },
      };
    }

    function stack(element: HTMLElement, side: 'player' | 'opponent'): HTMLButtonElement {
      return button(element, `.zone.${side} .events-open`);
    }

    function eventsOverlay(element: HTMLElement): Element | null {
      return element.querySelector('app-board-overlay.events-overlay');
    }

    it('stacks the active events with the newest on top and a count', async () => {
      const element = await renderWithMatch(eventsView());
      const open = stack(element, 'player');

      expect(label(open)).toBe('Aktywne wydarzenia 2 — pokaż karty');
      expect(text(open.querySelector('.events-count'))).toBe('2');
      const cards = Array.from(open.querySelectorAll('app-card.compact article'));
      // DOM order is paint order: the last card, the newest event, lies on top.
      expect(cards.map(label)).toEqual(['Sprint', 'Code Freeze']);
    });

    it("opens the zone's active events as full cards with effects, turns left and target", async () => {
      const fixture = await renderFixture(eventsView());
      const element = fixture.nativeElement as HTMLElement;
      const open = stack(element, 'player');
      expect(open.getAttribute('aria-expanded')).toBe('false');
      expect(eventsOverlay(element)).toBeNull();

      open.click();
      await fixture.whenStable();

      const dialog = eventsOverlay(element)!;
      expect(dialog.closest('main')).not.toBeNull();
      const heading = dialog.querySelector('h2')!;
      expect(text(heading)).toBe('Twoje aktywne wydarzenia');
      expect(document.activeElement).toBe(heading);
      expect(stack(element, 'player').getAttribute('aria-expanded')).toBe('true');
      const items = Array.from(dialog.querySelectorAll('.active-event'));
      expect(items.map((item) => label(item.querySelector('app-card article')))).toEqual([
        'Sprint',
        'Code Freeze',
      ]);
      expect(items[0].querySelector('app-card.compact')).toBeNull();
      expect(text(items[0].querySelector('.effect'))).toBe('Wybrana postać: +2 ataku');
      expect(text(items[0].querySelector('.chip.time'))).toBe('Zostało: 2 tury');
      expect(text(items[0].querySelector('.target'))).toBe('Cel: Tech Lead');
      expect(text(items[1].querySelector('.effect'))).toBe('Własne postacie: Szarża');
      expect(text(items[1].querySelector('.chip.time'))).toBe('Zostało: 1 tura');
      expect(items[1].querySelector('.target')).toBeNull();
    });

    it("opens the opponent's active events and closes them with Escape, giving focus back", async () => {
      const fixture = await renderFixture(eventsView());
      const element = fixture.nativeElement as HTMLElement;
      stack(element, 'opponent').click();
      await fixture.whenStable();
      const dialog = eventsOverlay(element)!;
      expect(text(dialog.querySelector('h2'))).toBe('Aktywne wydarzenia przeciwnika');
      expect(dialog.querySelectorAll('.active-event').length).toBe(1);

      dialog
        .querySelector('h2')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await fixture.whenStable();

      expect(eventsOverlay(element)).toBeNull();
      expect(document.activeElement).toBe(stack(element, 'opponent'));
      expect(stack(element, 'opponent').getAttribute('aria-expanded')).toBe('false');
    });

    it('closes the active events with the close button and swaps to a graveyard', async () => {
      const fixture = await renderFixture(eventsView());
      const element = fixture.nativeElement as HTMLElement;
      stack(element, 'player').click();
      await fixture.whenStable();

      button(eventsOverlay(element)!, '.overlay-close').click();
      await fixture.whenStable();
      expect(eventsOverlay(element)).toBeNull();
      expect(document.activeElement).toBe(stack(element, 'player'));

      stack(element, 'player').click();
      await fixture.whenStable();
      button(element, '.status.player .graveyard-open').click();
      await fixture.whenStable();
      expect(eventsOverlay(element)).toBeNull();
      expect(element.querySelectorAll('app-board-overlay').length).toBe(1);
      expect(text(element.querySelector('app-board-overlay.graveyard-overlay h2'))).toBe(
        'Twój cmentarz',
      );
    });

    it('rings only the legal targets of the selected attacker', async () => {
      const fixture = await renderFixture(boardView(true));
      const element = fixture.nativeElement as HTMLElement;
      expect(element.querySelector('app-board-slot.target')).toBeNull();

      characterButtons(element, 'player')[0].click();
      await fixture.whenStable();

      const slots = Array.from(element.querySelectorAll('.zone.opponent app-board-slot'));
      expect(slots.map((slot) => slot.classList.contains('target'))).toEqual([false, true]);
      expect(element.querySelector('.zone.player app-board-slot.target')).toBeNull();
    });

    it('rings the legal event targets on both boards', async () => {
      const fixture = await renderFixture(targetView());
      const element = fixture.nativeElement as HTMLElement;

      playButtons(element)[2].click();
      await fixture.whenStable();

      const ringed = (side: string) =>
        Array.from(element.querySelectorAll(`.zone.${side} app-board-slot`)).map((slot) =>
          slot.classList.contains('target'),
        );
      expect(ringed('player')).toEqual([true]);
      expect(ringed('opponent')).toEqual([false, true]);
    });

    it("dims the player zone during the opponent's turn only", async () => {
      const element = await renderWithMatch(matchView('OPPONENT'));
      expect(element.querySelector('main.opponent-turn')).not.toBeNull();
    });

    it("keeps the player zone undimmed on the player's turn", async () => {
      const element = await renderWithMatch(matchView('PLAYER'));
      expect(element.querySelector('main.opponent-turn')).toBeNull();
    });
  });

  describe('tutorial coaching', () => {
    const LIMIT = 45;

    /** boardView() as a tutorial at `step`, with the step's highlights, End turn and params. */
    function tutorialView(
      step: TutorialStepId,
      {
        highlights = [],
        endTurnAllowed = false,
        params = {},
      }: Partial<Pick<TutorialView, 'highlights' | 'endTurnAllowed' | 'params'>> = {},
    ): MatchView {
      return {
        ...boardView(),
        mode: 'TUTORIAL',
        tutorial: { step, highlights, endTurnAllowed, params },
      };
    }

    const BUDGET_STEP = tutorialView('BUDGET_AND_RUSH', {
      highlights: [
        { kind: 'BUDGET', instanceId: null },
        { kind: 'HAND_CARD', instanceId: 1 },
      ],
      params: { round: 1, card: 'Junior Dev', budget: 3 },
    });

    function coach(element: HTMLElement): Element | null {
      return element.querySelector('app-talking-head');
    }

    function highlighted(element: HTMLElement): Element[] {
      return Array.from(element.querySelectorAll('.tutorial-highlight'));
    }

    function done(): boolean {
      return TestBed.inject(TutorialProgress).done();
    }

    /** Shows a match handed over by the lobby under the fake clock, without a resync. */
    function renderStarted(match: MatchView): ComponentFixture<MatchTable> {
      TestBed.inject(GameService).setStartedMatch(match);
      vi.useFakeTimers();
      const fixture = TestBed.createComponent(MatchTable);
      fixture.detectChanges();
      return fixture;
    }

    function advance(fixture: ComponentFixture<MatchTable>, ms: number): void {
      vi.advanceTimersByTime(ms);
      fixture.detectChanges();
    }

    async function resign(fixture: ComponentFixture<MatchTable>): Promise<void> {
      const element = fixture.nativeElement as HTMLElement;
      button(element, '.aside.right .resign').click();
      await fixture.whenStable();
      button(element, '.resign-confirm').click();
    }

    it("shows the step's text with the round in the mentor's bubble at the left edge", async () => {
      const element = await renderWithMatch(BUDGET_STEP);

      const head = coach(element);
      expect(head).not.toBeNull();
      expect(head!.closest('.aside.left')).not.toBeNull();
      expect(head!.classList).toContain('board');
      expect(text(head!.querySelector('.heading'))).toBe('Samouczek · runda 1');
      expect(text(head!.querySelector('.body'))).toBe(
        'Każda karta kosztuje budżet: to liczba w jej lewym górnym rogu. ' +
          'W tej turze masz do wydania 3. ' +
          'Zagraj „Junior Dev”: z Szarżą zaatakuje jeszcze w turze zagrania.',
      );
      expect(head!.querySelector('.text')?.getAttribute('role')).toBe('status');
      // Only the farewell has an action.
      expect(head!.querySelector('button')).toBeNull();
    });

    it('shows the step in English when English is chosen', async () => {
      TestBed.inject(LanguageService).setLanguage('en');
      const element = await renderWithMatch(BUDGET_STEP);

      expect(text(coach(element)!.querySelector('.heading'))).toBe('Tutorial · round 1');
      expect(text(coach(element)!.querySelector('.body'))).toContain(
        'You have 3 to spend this turn. Play Junior Dev',
      );
    });

    it("hides the bubble while the opponent's round is played back, and shows it after", () => {
      const fixture = renderStarted({
        ...endTurnResponse(),
        mode: 'TUTORIAL',
        tutorial: BUDGET_STEP.tutorial,
      });
      const element = fixture.nativeElement as HTMLElement;

      expect(element.querySelector('.opponent-moving')).not.toBeNull();
      expect(coach(element)).toBeNull();
      expect(highlighted(element)).toEqual([]);

      advance(fixture, PLAYBACK_MS);
      expect(element.querySelector('.opponent-moving')).toBeNull();
      expect(coach(element)).not.toBeNull();
      expect(highlighted(element).length).toBeGreaterThan(0);
    });

    it('hides the bubble while a move is in flight', async () => {
      const fixture = await renderFixture(BUDGET_STEP);
      const element = fixture.nativeElement as HTMLElement;

      playButtons(element)[0].click();
      await fixture.whenStable();
      expect(coach(element)).toBeNull();

      transport.expectSend('play').reply({ ...BUDGET_STEP, version: 1 });
      await fixture.whenStable();
      expect(coach(element)).not.toBeNull();
    });

    it('marks every highlighted element, the budget through the status panel', async () => {
      const element = await renderWithMatch(
        tutorialView('END_TURN', {
          endTurnAllowed: true,
          highlights: [
            { kind: 'HAND_CARD', instanceId: 1 },
            { kind: 'CHARACTER', instanceId: 10 },
            { kind: 'CHARACTER', instanceId: 21 },
            { kind: 'BUDGET', instanceId: null },
            { kind: 'END_TURN', instanceId: null },
            { kind: 'EVENTS', instanceId: null },
            { kind: 'OPPONENT_HERO', instanceId: null },
          ],
        }),
      );

      expect(highlighted(element)).toEqual([
        element.querySelector('.zone.opponent .character[data-instance-id="21"]'),
        element.querySelector('.end-turn'),
        element.querySelector('.zone.player .character[data-instance-id="10"]'),
        element.querySelector('.zone.player app-zone-side'),
        element.querySelector('.hand > li[data-instance-id="1"]'),
        element.querySelector('app-status-panel.status.opponent'),
        element.querySelector('.status.player .budget'),
      ]);
    });

    it('disables End turn on a step that does not allow it, and enables it on one that does', async () => {
      const fixture = await renderFixture(BUDGET_STEP);
      const element = fixture.nativeElement as HTMLElement;
      expect(button(element, '.end-turn').disabled).toBe(true);
      // The step's own move stays playable.
      expect(playButtons(element)[0].disabled).toBe(false);

      transport.emit({
        ...tutorialView('END_TURN', {
          endTurnAllowed: true,
          highlights: [{ kind: 'END_TURN', instanceId: null }],
        }),
        version: 1,
      });
      await fixture.whenStable();

      expect(button(element, '.end-turn').disabled).toBe(false);
      expect(element.querySelector('.end-turn.tutorial-highlight')).not.toBeNull();
      button(element, '.end-turn').click();
      transport.expectSend('end-turn');
    });

    it('sends no end turn at countdown zero while the step blocks it, leaving it to the server', () => {
      const fixture = renderStarted({
        ...BUDGET_STEP,
        turn: { ...BUDGET_STEP.turn, timeLimitSeconds: LIMIT },
      });
      const element = fixture.nativeElement as HTMLElement;
      characterButtons(element, 'player')[0].click();
      fixture.detectChanges();
      expect(element.querySelector('.cancel-attack')).not.toBeNull();

      advance(fixture, LIMIT * 1000);

      expect(text(element.querySelector('.turn-timer'))).toBe('Pozostało: 0 s');
      // The selection is still dropped at zero, as in any match.
      expect(element.querySelector('.cancel-attack')).toBeNull();
      transport.expectNoSend('end-turn');
    });

    it('ends the turn at countdown zero on a step that allows it', () => {
      const view = tutorialView('END_TURN', { endTurnAllowed: true });
      const fixture = renderStarted({ ...view, turn: { ...view.turn, timeLimitSeconds: LIMIT } });

      advance(fixture, LIMIT * 1000);

      transport.expectSend('end-turn');
    });

    it('marks the tutorial done on the farewell, whose "Got it" hides the bubble', async () => {
      const fixture = await renderFixture(BUDGET_STEP);
      const element = fixture.nativeElement as HTMLElement;
      expect(done()).toBe(false);

      transport.emit({ ...tutorialView('FAREWELL', { endTurnAllowed: true }), version: 1 });
      await fixture.whenStable();

      expect(done()).toBe(true);
      expect(text(coach(element)!.querySelector('.heading'))).toBe('Samouczek');
      expect(button(element, '.end-turn').disabled).toBe(false);
      const gotIt = button(coach(element)!, '.actions button.btn.btn-ghost');
      expect(text(gotIt)).toBe('Rozumiem');

      gotIt.click();
      await fixture.whenStable();
      expect(coach(element)).toBeNull();
    });

    it('marks the tutorial done when the player resigns it', async () => {
      const fixture = await renderFixture(BUDGET_STEP);

      await resign(fixture);

      expect(done()).toBe(true);
      transport
        .expectSend('resign')
        .reply({ ...finishedView('OPPONENT', 'RESIGNED'), mode: 'TUTORIAL', version: 1 });
      await fixture.whenStable();
    });

    it('marks the tutorial done when the player exits to the lobby', async () => {
      const fixture = await renderFixture(BUDGET_STEP);
      const element = fixture.nativeElement as HTMLElement;

      button(element, '.aside-top a.exit').click();
      await fixture.whenStable();

      expect(done()).toBe(true);
    });

    it('shows no bubble or highlight in a computer match, and leaves the flag alone', async () => {
      const fixture = await renderFixture(boardView());
      const element = fixture.nativeElement as HTMLElement;

      expect(coach(element)).toBeNull();
      expect(highlighted(element)).toEqual([]);
      expect(button(element, '.end-turn').disabled).toBe(false);

      await resign(fixture);
      transport.expectSend('resign').reply({ ...finishedView('OPPONENT', 'RESIGNED'), version: 1 });
      await fixture.whenStable();
      button(element, '.aside-top a.exit').click();
      await fixture.whenStable();

      expect(done()).toBe(false);
    });
  });
});

const LOG: LogEntry[] = [
  { side: 'PLAYER', text: 'Kończysz turę', reason: false },
  { side: 'OPPONENT', text: 'Tura przeciwnika 6', reason: false },
  { side: 'OPPONENT', text: 'Przeciwnik zagrywa: QA Senior', reason: false },
  { side: 'OPPONENT', text: 'Przeciwnik kończy turę', reason: false },
  { side: 'PLAYER', text: 'Twoja tura 7', reason: false },
];

/**
 * End turn from boardView(): step 1 is the state after the player's end of turn, step 2 the
 * opponent's play (4 damage to the player), step 3 the final state after the opponent ends its turn.
 */
function endTurnResponse(): MatchView {
  const before = boardView();
  const opponentTurn = {
    number: 6,
    active: 'OPPONENT',
    timeLimitSeconds: null,
    bonusSeconds: 0,
  } as const;
  const opponent = {
    ...before.opponent,
    board: [...before.opponent.board, character(22, 'QA Senior', { canAttack: false })],
    lastEvent: {
      instanceId: 40,
      name: 'Code Review',
      effects: [
        {
          kind: 'PLAYER_DAMAGE',
          scope: 'OPPONENT',
          amount: 4,
          text: 'Zadaj przeciwnikowi 4 obrażenia',
        },
      ],
    } satisfies PlayedEvent,
  };
  const player = { ...before.player, hp: 26 };
  const step = (overrides: Partial<ReplayStep>): ReplayStep => ({
    turn: opponentTurn,
    status: 'IN_PROGRESS',
    result: null,
    player: before.player,
    opponent: before.opponent,
    logSize: 0,
    reason: null,
    actions: [],
    fxMs: STEP_MS,
    ...overrides,
  });
  return {
    ...before,
    turn: { number: 7, active: 'PLAYER', timeLimitSeconds: null, bonusSeconds: 0 },
    player,
    opponent,
    log: LOG,
    replay: [
      step({ logSize: 2, fxMs: FIRST_STEP_MS }),
      step({ player, opponent, logSize: 3 }),
      step({
        turn: { number: 7, active: 'PLAYER', timeLimitSeconds: null, bonusSeconds: 0 },
        player,
        opponent,
        logSize: 5,
      }),
    ],
  };
}

/**
 * endTurnResponse() shaped like a real second computer turn: the first step's log still ends with
 * the previous turn's reason, step 1 and step 2 carry the reasons of their moves, the final state
 * ends the playback.
 */
function reasonResponse(): MatchView {
  const response = endTurnResponse();
  const previousTurn = 'Przeciwnik: kończy turę — żaden ruch nie poprawia jego sytuacji';
  const develop = 'Przeciwnik: rozbudowuje stół — wystawia QA Senior';
  const pressure = 'Przeciwnik: naciska — QA Senior zadaje Ci 4 obrażenia';
  const log: LogEntry[] = [
    { side: 'OPPONENT', text: previousTurn, reason: true },
    { side: 'PLAYER', text: 'Kończysz turę', reason: false },
    { side: 'OPPONENT', text: 'Tura przeciwnika 6', reason: false },
    { side: 'OPPONENT', text: develop, reason: true },
    { side: 'OPPONENT', text: 'Przeciwnik zagrywa: QA Senior', reason: false },
    { side: 'OPPONENT', text: pressure, reason: true },
    { side: 'OPPONENT', text: 'QA Senior atakuje Cię i zadaje 4 obrażenia', reason: false },
    { side: 'PLAYER', text: 'Twoja tura 7', reason: false },
  ];
  const [first, second, last] = response.replay;
  return {
    ...response,
    log,
    replay: [
      { ...first, logSize: 3, reason: null },
      { ...first, logSize: 5, reason: develop },
      { ...second, logSize: 7, reason: pressure },
      { ...last, logSize: 8, reason: previousTurn },
    ],
  };
}

function matchViewEn(): MatchView {
  const match = matchView();
  return {
    ...match,
    player: {
      ...match.player,
      faction: { id: 'developers', name: 'Developers' },
      hand: match.player.hand.map((card, index) =>
        index === 0 ? { ...card, text: 'Writes code.' } : card,
      ),
    },
    opponent: { ...match.opponent, faction: { id: 'testers', name: 'Testers' } },
  };
}
