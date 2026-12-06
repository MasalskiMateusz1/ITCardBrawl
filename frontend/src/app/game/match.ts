/**
 * Mirror of the backend JSON contract (MatchController.FactionSummary, MatchView,
 * RulesController.RulesView).
 */

/**
 * `keywords` are the localized labels of the faction's ability keywords; `showcase` the cards the
 * faction select screen shows (the first in full, the rest compact).
 */
export type FactionSummary = {
  id: string;
  name: string;
  description: string;
  keywords: string[];
  showcase: CardFaceView[];
};

/**
 * A catalog card outside a match (MatchView.CardFaceView): `attack`, `health` and `ability` only
 * for characters, `duration` and `effects` only for events (others `null`/empty).
 */
export type CardFaceView = {
  cardId: string;
  name: string;
  type: CardType;
  cost: number;
  faction: string;
  attack: number | null;
  health: number | null;
  ability: AbilityView | null;
  duration: number | null;
  effects: EffectView[];
  text: string;
};

/** A keyword's localized name and its amount-free rule (RulesController.KeywordRuleView). */
export type KeywordRule = {
  keyword: AbilityKeyword;
  name: string;
  description: string;
};

/**
 * The game rules (GET /api/rules): numbers from `MatchRules`, keyword definitions in the order the
 * rules screen lists them (the backend's `RulesController.KEYWORD_ORDER`).
 * `secondPlayerBonus` is the localized card name; `exampleCard` the card the rules screen explains.
 */
export type RulesView = {
  maxHp: number;
  deckSize: number;
  budgetCap: number;
  handLimit: number;
  boardLimit: number;
  startingHand: number;
  turnSeconds: number;
  secondPlayerBonus: string | null;
  keywords: KeywordRule[];
  exampleCard: CardFaceView | null;
  /** The starting side's budget (current and max) in its first turn. */
  startingBudget: number;
  /** How much the max budget grows at the start of each own turn. */
  budgetPerTurn: number;
  drawPerTurn: number;
};

export type FactionRef = {
  id: string;
  name: string;
};

export type Side = 'PLAYER' | 'OPPONENT';

export type CardType = 'CHARACTER' | 'EVENT';

export type MatchStatus = 'IN_PROGRESS' | 'FINISHED';

/** `RESIGNED`: the loser gave up; `ABANDONED`: the loser let several turns in a row time out. */
export type EndReason = 'HP_DEPLETED' | 'EMPTY_DECK' | 'RESIGNED' | 'ABANDONED';

/** Timed-out turns in a row after which a player abandons the match (`MatchRules`). */
export const ABANDON_AFTER_TIMEOUTS = 3;

/** Against the computer, between two signed-in players, or the guided tutorial (against the computer). */
export type MatchMode = 'COMPUTER' | 'PVP' | 'TUTORIAL';

/** The other player's name and avatar (PvP only). */
export type PlayerProfile = {
  displayName: string;
  avatarUrl: string | null;
};

export type AbilityKeyword = 'ON_PLAY_DAMAGE' | 'HEAL' | 'GUARD' | 'RUSH' | 'OVERTIME';

/** Character ability; `text` is already localized by the backend. */
export type AbilityView = {
  keyword: AbilityKeyword;
  text: string;
};

export type EffectKind =
  | 'PLAYER_DAMAGE'
  | 'DAMAGE'
  | 'HEAL'
  | 'DRAW'
  | 'BUDGET_GAIN'
  | 'BUDGET_MAX'
  | 'ATTACK'
  | 'HEALTH'
  | 'GUARD'
  | 'RUSH'
  | 'TRAP';

export type EffectScope =
  | 'TARGET'
  | 'OPPONENT'
  | 'SELF'
  | 'OWN_BOARD'
  | 'ENEMY_BOARD'
  | 'OWN_ALL'
  | 'ENEMY_ALL'
  | 'ALL_BOARDS';

/** An event effect; `text` is already localized by the backend. */
export type EffectView = {
  kind: EffectKind;
  scope: EffectScope;
  amount: number;
  text: string;
};

/**
 * A target of an event or an attack (MatchView.TargetView / MatchController.TargetRequest):
 * a character by `instanceId` or a player by `side`. The backend sends the unused field as `null`;
 * the SPA omits it in requests.
 */
export type Target =
  | { kind: 'CHARACTER'; instanceId: number; side?: null }
  | { kind: 'PLAYER'; side: Side; instanceId?: null };

/** The last event a side played; `effects` are already localized. */
export type PlayedEvent = {
  instanceId: number;
  name: string;
  effects: EffectView[];
};

export type BudgetView = {
  current: number;
  max: number;
};

/**
 * `attack`, `health` and `ability` are set only for characters, `duration` and `effects` only for
 * events (`duration 0` = instant). `playable` and `targets` come from the backend's legal moves.
 */
export type HandCard = {
  instanceId: number;
  cardId: string;
  name: string;
  type: CardType;
  cost: number;
  text: string;
  neutral: boolean;
  attack: number | null;
  health: number | null;
  ability: AbilityView | null;
  duration: number | null;
  effects: EffectView[];
  requiresTarget: boolean;
  playable: boolean;
  targets: Target[];
  /** The card's own faction id (`neutral` for neutral cards in a faction deck). */
  faction: string;
};

/**
 * A character on the board. `attack` and `health` are effective (active events applied), remaining HP
 * is `health - damage`. `keywords` are effective; `attackTargets` is empty for opponent characters.
 */
export type BoardCharacter = {
  instanceId: number;
  cardId: string;
  name: string;
  attack: number;
  health: number;
  damage: number;
  canAttack: boolean;
  ability: AbilityView | null;
  baseAttack: number;
  baseHealth: number;
  keywords: AbilityKeyword[];
  trapped: boolean;
  attackTargets: Target[];
  cost: number;
  /** The card's own faction id, the same ids as `FactionRef.id` (plus `neutral`). */
  faction: string;
};

export type ActiveEvent = {
  instanceId: number;
  cardId: string;
  name: string;
  turnsLeft: number;
  effects: EffectView[];
  /** The target character's name, or `null` when the event has no character target. */
  targetName: string | null;
  cost: number;
  /** The card's own faction id, the same ids as `FactionRef.id` (plus `neutral`). */
  faction: string;
};

/**
 * A card in a side's graveyard, oldest first, with its catalog content: `attack`, `health` and
 * `ability` only for characters, `duration` and `effects` only for events (others `null`/empty).
 */
export type GraveyardCard = {
  instanceId: number;
  cardId: string;
  name: string;
  type: CardType;
  cost: number;
  faction: string;
  attack: number | null;
  health: number | null;
  ability: AbilityView | null;
  duration: number | null;
  effects: EffectView[];
  text: string;
};

export type PlayerView = {
  faction: FactionRef;
  hp: number;
  maxHp: number;
  budget: BudgetView;
  deckCount: number;
  hand: HandCard[];
  board: BoardCharacter[];
  activeEvents: ActiveEvent[];
  graveyardCount: number;
  lastEvent: PlayedEvent | null;
  graveyard: GraveyardCard[];
};

export type OpponentView = {
  faction: FactionRef;
  hp: number;
  maxHp: number;
  budget: BudgetView;
  deckCount: number;
  handCount: number;
  board: BoardCharacter[];
  activeEvents: ActiveEvent[];
  graveyardCount: number;
  lastEvent: PlayedEvent | null;
  graveyard: GraveyardCard[];
  /** The other player in PvP; `null` for the computer. */
  profile: PlayerProfile | null;
};

export type MatchResult = {
  winner: Side;
  reason: EndReason;
};

/**
 * A log line, already localized by the backend. `reason` marks the computer's explanation of its
 * next move; it precedes that move's entries.
 */
export type LogEntry = {
  side: Side;
  text: string;
  reason: boolean;
};

/**
 * `timeLimitSeconds` is the turn limit of a human's turn (the player's, or the other player's in
 * PvP; null on the computer's turn); the SPA counts it down from the end of the playback, the
 * backend keeps its own deadline. `bonusSeconds` is the card-play bonus granted so far in that turn
 * (0 otherwise); the SPA adds its growth to the countdown.
 */
export type TurnView = {
  number: number;
  active: Side;
  timeLimitSeconds: number | null;
  bonusSeconds: number;
};

/**
 * A per-target outcome of an effect or ability: `instanceId` is the character (`null` for a hero),
 * `side` the owner of the character or the hero's side, `delta` the health change actually applied
 * (negative for damage, 0 for a trap or a heal on a full-HP target).
 */
export type Hit = {
  instanceId: number | null;
  side: Side;
  delta: number;
};

/** The face of a played card, as the card component needs it; texts are already localized. */
export type CardFace = {
  cardId: string;
  faction: string;
  type: CardType;
  name: string;
  cost: number;
  attack: number | null;
  health: number | null;
  /** A character's ability (keyword and its localized text); `null` for none and for events. */
  ability: AbilityView | null;
  text: string;
  effects: string[];
  duration: number | null;
};

/** A card played from `side`'s hand, shown face-up. */
export type PlayAction = {
  type: 'PLAY';
  side: Side;
  instanceId: number;
  card: CardFace;
  durationMs: number;
};

/** An event card's effect with its per-target outcomes (a TRAP: one hit with delta 0). */
export type EffectAction = {
  type: 'EFFECT';
  side: Side;
  sourceInstanceId: number;
  kind: EffectKind;
  scope: EffectScope;
  amount: number;
  targets: Hit[];
  durationMs: number;
};

/** A character ability that fired (ON_PLAY_DAMAGE, HEAL, OVERTIME); `targets` are the heroes hit. */
export type AbilityAction = {
  type: 'ABILITY';
  side: Side;
  sourceInstanceId: number;
  keyword: AbilityKeyword;
  targets: Hit[];
  durationMs: number;
};

/** `targetId === null`: the attack hit the opponent's hero. */
export type AttackAction = {
  type: 'ATTACK';
  side: Side;
  attackerId: number;
  targetId: number | null;
  damageDealt: number;
  damageTaken: number;
  durationMs: number;
};

/** `instanceId` is `null` for the opponent: their hand never leaves the server. */
export type DrawAction = {
  type: 'DRAW';
  side: Side;
  instanceId: number | null;
  durationMs: number;
};

/** `side` is the owner of the defeated character. */
export type DefeatedAction = {
  type: 'DEFEATED';
  side: Side;
  instanceId: number;
  durationMs: number;
};

/**
 * `side` is the side whose budget changed; `current` and `max` are after the change, `previous`
 * is the current value before it.
 */
export type BudgetAction = {
  type: 'BUDGET';
  side: Side;
  current: number;
  max: number;
  previous: number;
  durationMs: number;
};

/** An active event of `side` that expired; `targetId` is its target character, if it had one. */
export type ExpiredAction = {
  type: 'EXPIRED';
  side: Side;
  instanceId: number;
  targetId: number | null;
  trap: boolean;
  durationMs: number;
};

/**
 * One step of what a move did, in log order (MatchView `ActionView`, discriminated by `type`).
 * `durationMs` is how long the SPA shows it; the backend's deadline allows exactly that.
 */
export type Action =
  | PlayAction
  | EffectAction
  | AbilityAction
  | AttackAction
  | DrawAction
  | DefeatedAction
  | BudgetAction
  | ExpiredAction;

/**
 * The table after one computer move. The log is sent once, in the final state:
 * the step's log is `final.log.slice(0, logSize)`. `reason` is the computer's reason for the move
 * that led to this step; null for the first step (the state before the computer's first move).
 */
export type ReplayStep = {
  turn: TurnView;
  status: MatchStatus;
  result: MatchResult | null;
  player: PlayerView;
  opponent: OpponentView;
  logSize: number;
  reason: string | null;
  /** What this computer move did, played over the step (see `fxMs`). */
  actions: Action[];
  /** How long the step is shown (ms): the sum of its actions, at least the minimum step. */
  fxMs: number;
};

/**
 * `replay` lists the computer's moves to play back before the final state; usually empty.
 * `actions` are what the player's own move (play or attack) did, empty otherwise; `fxMs` is their
 * total duration.
 */
export type RematchOffer = {
  state: 'OFFERED' | 'CANCELLED' | 'EXPIRED';
  byMe: boolean;
  /** The faction and name of the offering player's deck; null in a LEFT view without an offer. */
  factionId: string | null;
  deckName: string | null;
  reason: 'LEFT' | 'WITHDRAWN' | 'EXPIRED' | null;
};

/** A board element the current tutorial step talks about; `instanceId` only for cards. */
export type HighlightView = {
  kind: 'HAND_CARD' | 'CHARACTER' | 'BUDGET' | 'END_TURN' | 'EVENTS' | 'OPPONENT_HERO';
  instanceId: number | null;
};

/**
 * The tutorial's steps, in script order: the names of the backend's `TutorialStep` enum, and the
 * keys of the mentor's texts (`Messages.tutorial.steps`).
 */
export const TUTORIAL_STEPS = [
  'BUDGET_AND_RUSH',
  'ATTACK_GUARD',
  'TARGETED_EVENT',
  'ATTACK_HERO',
  'END_TURN',
  'OPPONENT_KEYWORDS',
  'HEAL',
  'LASTING_EVENT',
  'ATTACK_BOOSTED',
  'TRAP',
  'OWN_GUARD',
  'FAREWELL',
] as const;

export type TutorialStepId = (typeof TUTORIAL_STEPS)[number];

/**
 * The numbers and card names a step's text needs, already in the request language. A value the
 * board lacks (e.g. a card no longer in play) is left out by the server.
 */
export type TutorialParams = Partial<Record<string, string | number>>;

/**
 * The current tutorial step: its id (the key of its text), what to highlight, whether the turn may
 * end, and the numbers and card names its text needs (already in the request language).
 */
export type TutorialView = {
  step: TutorialStepId;
  highlights: HighlightView[];
  endTurnAllowed: boolean;
  params: TutorialParams;
};

export type MatchView = {
  rematch?: RematchOffer | null;
  matchId: string;
  /** The server's stored entry version this view shows; it grows with every committed change. */
  version: number;
  status: MatchStatus;
  turn: TurnView;
  player: PlayerView;
  opponent: OpponentView;
  result: MatchResult | null;
  log: LogEntry[];
  replay: ReplayStep[];
  actions: Action[];
  fxMs: number;
  mode: MatchMode;
  /** The current step while a tutorial's script runs; null otherwise. */
  tutorial: TutorialView | null;
};

/**
 * A move sent to the backend (MatchMessageController's messages, sent to `/app/match.<kind>`
 * with a `requestId`). `kind` names the move; `turn` lets the backend reject a move made against a
 * stale view (a resign, allowed on either side's turn, carries none); `target` is `null` for a card that takes no target; `targetId === null` attacks the
 * opponent player.
 */
export type MatchMoveRequest =
  | { kind: 'play'; matchId: string; turn: number; instanceId: number; target: Target | null }
  | { kind: 'attack'; matchId: string; turn: number; attackerId: number; targetId: number | null }
  | { kind: 'end-turn'; matchId: string; turn: number }
  | { kind: 'resign'; matchId: string };

/**
 * A view delivered by the match transport. `requestId` is the id `send` returned for the move this
 * view answers; `null` for a view no move of this table asked for (a resync, or a push).
 */
export type MatchPush = {
  requestId: string | null;
  view: MatchView;
};

/**
 * Why a move or a resync failed. From the server's error queue: `STALE` (the view was out of
 * date), `REJECTED` (an illegal move), `NOT_FOUND` (no such match; also a resync's 404). Client-side
 * only: `UNAUTHORIZED` (a resync's 401, signed out; the auth interceptor redirects), `FAILED`
 * (anything else, e.g. a server error, or a move sent while the socket was down or lost with it).
 */
export type MatchErrorCode = 'STALE' | 'REJECTED' | 'NOT_FOUND' | 'UNAUTHORIZED' | 'FAILED';

/**
 * A failed move (`requestId` from `send`) or a failed resync (`requestId === null`). `message` is
 * the backend's message, when it sent one.
 */
export type MatchError = {
  requestId: string | null;
  code: MatchErrorCode;
  message: string | null;
};
