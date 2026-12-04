// What GET /api/factions and GET /api/rules answer in Polish, mirrored from the catalog
// (src/main/resources/game/factions.json) and MatchRules, so the screenshots show the real copy.
import type { CardFaceView, FactionSummary, RulesView } from '../../src/app/game/match';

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
