// What GET /api/factions, GET /api/rules and the deck endpoints answer in Polish, mirrored from the
// catalog (src/main/resources/game/factions.json) and MatchRules, so the screenshots show the real
// copy.
import type { DeckCardEntry, DeckDetails, DeckPool, DeckSummary } from '../../src/app/game/deck';
import type {
  AbilityKeyword,
  CardFaceView,
  CardType,
  FactionSummary,
  RulesView,
} from '../../src/app/game/match';

const techLead: CardFaceView = {
  cardId: 'dev-tech-lead',
  name: 'Tech Lead',
  type: 'CHARACTER',
  cost: 10,
  faction: 'developers',
  attack: 7,
  health: 8,
  ability: { keyword: 'ON_PLAY_DAMAGE', text: 'Po zagraniu: zadaj przeciwnikowi 4 obrażenia' },
  duration: null,
  effects: [],
  text: 'Ostatni commit: 2019. Ostatnie code review: dziś, bezlitosne.',
};

const junior: CardFaceView = {
  cardId: 'dev-junior',
  name: 'Junior Developer',
  type: 'CHARACTER',
  cost: 1,
  faction: 'developers',
  attack: 1,
  health: 1,
  ability: { keyword: 'RUSH', text: 'Szarża: atakuje od razu' },
  duration: null,
  effects: [],
  text: 'Pisze szybko, commituje jeszcze szybciej. Testy? Jakie testy?',
};

const forcePush: CardFaceView = {
  cardId: 'dev-force-push',
  name: 'git push --force',
  type: 'EVENT',
  cost: 2,
  faction: 'developers',
  attack: null,
  health: null,
  ability: null,
  duration: 0,
  effects: [
    {
      kind: 'DAMAGE',
      scope: 'TARGET',
      amount: 3,
      text: 'Zadaj 3 obrażenia wybranej postaci lub graczowi',
    },
  ],
  text: 'Historię piszą zwycięzcy.',
};

const qaLead: CardFaceView = {
  cardId: 'tst-qa-lead',
  name: 'QA Lead',
  type: 'CHARACTER',
  cost: 10,
  faction: 'testers',
  attack: 10,
  health: 10,
  ability: { keyword: 'GUARD', text: 'Ochrona: musi zostać zaatakowana pierwsza' },
  duration: null,
  effects: [],
  text: 'Release zablokowany. Do odwołania.',
};

const intern: CardFaceView = {
  cardId: 'tst-intern',
  name: 'Stażysta QA',
  type: 'CHARACTER',
  cost: 1,
  faction: 'testers',
  attack: 1,
  health: 1,
  ability: { keyword: 'ON_PLAY_DAMAGE', text: 'Po zagraniu: zadaj przeciwnikowi 1 obrażenie' },
  duration: null,
  effects: [],
  text: 'Kliknął wszystko naraz. Aplikacja tego nie przeżyła.',
};

const edgeCase: CardFaceView = {
  cardId: 'tst-edge-case',
  name: 'Przypadek brzegowy',
  type: 'EVENT',
  cost: 3,
  faction: 'testers',
  attack: null,
  health: null,
  ability: null,
  duration: 0,
  effects: [
    {
      kind: 'DAMAGE',
      scope: 'TARGET',
      amount: 4,
      text: 'Zadaj 4 obrażenia wybranej postaci lub graczowi',
    },
  ],
  text: 'Wpisał emoji w pole PESEL.',
};

/** The two playable factions; keywords in enum order, as MatchController lists them. */
export const factions: FactionSummary[] = [
  {
    id: 'developers',
    name: 'Developerzy',
    description: 'Piszą kod szybciej, niż ktokolwiek zdąży go przetestować.',
    keywords: ['Obrażenia po zagraniu', 'Leczenie po zagraniu', 'Ochrona', 'Szarża'],
    showcase: [techLead, junior, forcePush],
  },
  {
    id: 'testers',
    name: 'Testerzy',
    description: 'Znajdą błąd w każdym kodzie — zwłaszcza tuż przed releasem.',
    keywords: ['Obrażenia po zagraniu', 'Ochrona', 'Nadgodziny'],
    showcase: [qaLead, intern, edgeCase],
  },
];

/** MatchRules' numbers, the keyword definitions in the rules screen order and the example card (tst-manual). */
export const rules: RulesView = {
  maxHp: 30,
  deckSize: 30,
  budgetCap: 10,
  handLimit: 10,
  boardLimit: 5,
  startingHand: 5,
  turnSeconds: 45,
  secondPlayerBonus: 'Gumowa kaczka',
  keywords: [
    { keyword: 'GUARD', name: 'Ochrona', description: 'Musi zostać zaatakowana jako pierwsza.' },
    { keyword: 'RUSH', name: 'Szarża', description: 'Atakuje już w turze zagrania.' },
    {
      keyword: 'OVERTIME',
      name: 'Nadgodziny',
      description: 'Na koniec Twojej tury zadaje przeciwnikowi 1 obrażenie.',
    },
    {
      keyword: 'ON_PLAY_DAMAGE',
      name: 'Obrażenia po zagraniu',
      description: 'Po zagraniu zadaje przeciwnikowi podane obrażenia.',
    },
    {
      keyword: 'HEAL',
      name: 'Leczenie po zagraniu',
      description: 'Po zagraniu przywraca Ci podaną liczbę HP (najwyżej do 30).',
    },
  ],
  exampleCard: {
    cardId: 'tst-manual',
    name: 'Tester manualny',
    type: 'CHARACTER',
    cost: 3,
    faction: 'testers',
    attack: 2,
    health: 5,
    ability: { keyword: 'GUARD', text: 'Ochrona: musi zostać zaatakowana pierwsza' },
    duration: null,
    effects: [],
    text: 'Przeklikał ścieżkę 47 razy. Za 48. razem znalazł buga.',
  },
  startingBudget: 1,
  budgetPerTurn: 1,
  drawPerTurn: 1,
};

/**
 * One pool card (GET /api/decks/pool): what a compact `ui/card` shows. The ability and effect
 * texts stay empty: the editor's compact cards never show them.
 */
type PoolRow = [
  cardId: string,
  name: string,
  type: CardType,
  cost: number,
  attack: number | null,
  health: number | null,
  keyword: AbilityKeyword | null,
  duration: number | null,
];

function poolCard([cardId, name, type, cost, attack, health, keyword, duration]: PoolRow) {
  const faction = cardId.startsWith('dev-') ? 'developers' : 'neutral';
  const card: CardFaceView = {
    cardId,
    name,
    type,
    cost,
    faction,
    attack,
    health,
    ability: keyword === null ? null : { keyword, text: '' },
    duration,
    effects: [],
    text: '',
  };
  return card;
}

/** The developers' pool in catalog order: the faction's cards, then the neutral ones. */
export const developersPool: DeckPool = {
  factionId: 'developers',
  maxCopies: 2,
  deckSize: 30,
  cards: (
    [
      ['dev-junior', 'Junior Developer', 'CHARACTER', 1, 1, 1, 'RUSH', null],
      ['dev-stackoverflow', 'Kopiuj-wklej ze Stack Overflow', 'EVENT', 3, null, null, null, 0],
      ['dev-fullstack', 'Full-stack Developer', 'CHARACTER', 2, 2, 3, null, null],
      ['dev-works-on-my-machine', 'U mnie działa', 'EVENT', 1, null, null, null, 0],
      ['dev-friday-hotfix', 'Hotfix w piątek o 16:59', 'EVENT', 4, null, null, null, 2],
      ['dev-backend', 'Backendowiec', 'CHARACTER', 5, 4, 6, 'GUARD', null],
      ['dev-force-push', 'git push --force', 'EVENT', 2, null, null, null, 0],
      ['dev-senior', 'Senior Developer', 'CHARACTER', 7, 6, 7, 'HEAL', null],
      ['dev-legacy-refactor', 'Refaktoryzacja legacy', 'EVENT', 7, null, null, null, 2],
      ['dev-tech-lead', 'Tech Lead', 'CHARACTER', 10, 7, 8, 'ON_PLAY_DAMAGE', null],
      ['neu-coffee', 'Kawa z automatu', 'EVENT', 1, null, null, null, 0],
      ['neu-daily-standup', 'Daily standup', 'EVENT', 2, null, null, null, 0],
      ['neu-rubber-duck', 'Gumowa kaczka', 'CHARACTER', 2, 1, 3, 'HEAL', null],
      ['neu-scrum-master', 'Scrum Master', 'CHARACTER', 3, 1, 6, 'GUARD', null],
      ['neu-sprint-planning', 'Planowanie sprintu', 'EVENT', 3, null, null, null, 2],
      ['neu-devops', 'DevOps', 'CHARACTER', 5, 5, 4, 'OVERTIME', null],
      ['neu-project-manager', 'Project Manager', 'CHARACTER', 6, 4, 5, 'ON_PLAY_DAMAGE', null],
      ['neu-meeting', 'Spotkanie, które mogło być mailem', 'EVENT', 5, null, null, null, 0],
      ['neu-deadline', 'Nieprzesuwalny deadline', 'EVENT', 3, null, null, null, 0],
      [
        'neu-requirements-change',
        'Nagła zmiana założeń projektowych',
        'EVENT',
        6,
        null,
        null,
        null,
        2,
      ],
      ['neu-client', 'Klient', 'CHARACTER', 10, 8, 7, 'ON_PLAY_DAMAGE', null],
    ] satisfies PoolRow[]
  ).map(poolCard),
};

/** The developers' starter deck (factions.json `decks.developers`): 30 cards. */
export const developersStarter: DeckCardEntry[] = [
  { cardId: 'dev-junior', copies: 2 },
  { cardId: 'dev-stackoverflow', copies: 2 },
  { cardId: 'dev-fullstack', copies: 2 },
  { cardId: 'dev-works-on-my-machine', copies: 2 },
  { cardId: 'dev-friday-hotfix', copies: 2 },
  { cardId: 'dev-backend', copies: 2 },
  { cardId: 'dev-force-push', copies: 2 },
  { cardId: 'dev-senior', copies: 2 },
  { cardId: 'dev-legacy-refactor', copies: 2 },
  { cardId: 'dev-tech-lead', copies: 2 },
  { cardId: 'neu-coffee', copies: 1 },
  { cardId: 'neu-requirements-change', copies: 1 },
  { cardId: 'neu-rubber-duck', copies: 1 },
  { cardId: 'neu-scrum-master', copies: 1 },
  { cardId: 'neu-sprint-planning', copies: 1 },
  { cardId: 'neu-devops', copies: 1 },
  { cardId: 'neu-project-manager', copies: 1 },
  { cardId: 'neu-meeting', copies: 1 },
  { cardId: 'neu-deadline', copies: 1 },
  { cardId: 'neu-client', copies: 1 },
];

/** The player's decks as GET /api/decks lists them: the two seeded starters and an own one. */
export const decks: DeckSummary[] = [
  { id: 'deck-own', name: 'Szybki atak', factionId: 'developers', cardCount: 30, valid: true },
  { id: 'deck-dev', name: 'Developerzy', factionId: 'developers', cardCount: 30, valid: true },
  { id: 'deck-tst', name: 'Testerzy', factionId: 'testers', cardCount: 30, valid: true },
];

/** The same list with a deck the catalog broke (a card was removed): listed, but not playable. */
export const decksWithInvalid: DeckSummary[] = [
  ...decks,
  { id: 'deck-old', name: 'Stara talia', factionId: 'testers', cardCount: 29, valid: false },
];

/** The seeded developers deck opened in the editor: the full starter. */
export const developersDeck: DeckDetails = {
  id: 'deck-dev',
  name: 'Developerzy',
  factionId: 'developers',
  cards: developersStarter,
  valid: true,
  problems: [],
};
