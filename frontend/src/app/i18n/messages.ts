import { AbilityKeyword, CardType, TutorialParams, TutorialStepId } from '../game/match';

/** Every user-visible UI text, grouped per screen. Each language must provide all of them. */
export interface Messages {
  shell: {
    languageGroup: string;
    pl: string;
    en: string;
    /** The brand mark (ui/brand-mark): the tile glyph and the wordmark, its accented end last. */
    brandMark: string;
    brandName: string;
    brandAccent: string;
  };
  signIn: {
    // Sign-in screen (Login.dc.html): headline, lead, footnote and the decorative pills.
    title: string;
    lead: string;
    footnote: string;
    pillDevelopers: string;
    versus: string;
    pillTesters: string;
    withGithub: string;
    withGoogle: string;
    loginFailed: string;
    serverUnavailable: string;
    loggedOut: string;
  };
  lobby: {
    // Lobby menu (Main.dc.html): headline, rule-number subtitle, nav label and the user chip.
    title: string;
    /** The rule numbers come from game/rules.ts (a mirror of MatchRules). */
    subtitle: (maxHp: number, deckSize: number) => string;
    menuLabel: string;
    /** Accessible name of the user chip (avatar, name, provider). */
    userChip: string;
    /** The sign-in provider's name, after the player's name in the user chip. */
    provider: Record<'github' | 'google', string>;
    welcome: (name: string) => string;
    newMatch: string;
    /** The link to the invite screen (a match against a friend). */
    playFriend: string;
    /** The link to the rules screen. */
    rules: string;
    resumeMatch: string;
    logout: string;
    logoutFailed: string;
    /** Shown after the waiting screen sent the host back: the invite expired or was cancelled. */
    inviteExpired: string;
    inviteCancelled: string;
  };
  /** The guided tutorial: the lobby's first-time prompt and menu entry. */
  tutorial: {
    /** The mentor's prompt (a modal dialog on a first lobby visit). */
    promptHeading: string;
    promptBody: string;
    play: string;
    skip: string;
    /** The lobby menu entry. */
    menuEntry: string;
    /** 409: the player is in a match against another player. */
    pvpConflict: string;
    startFailed: string;
    /** The mentor on the match table: the heading names the lesson's round (none in the farewell). */
    coachHeading: (round: number | undefined) => string;
    /**
     * The mentor's line for each step, built from the step's params (card names and rule numbers
     * come from the server, never literals here). A param the server left out is talked around.
     */
    steps: Record<TutorialStepId, (params: TutorialParams) => string>;
    /** Hides the farewell bubble. */
    gotIt: string;
  };
  newMatch: {
    /** Also the legend of the rematch faction picker. */
    chooseFaction: string;
    loadFactionsFailed: string;
    startFailed: string;
    // Faction select screen (FactionSelect.dc.html): header, tiles and footer.
    /** The back link to the lobby. */
    menu: string;
    eyebrow: string;
    heading: string;
    /** Accessible name of the tiles' nav. */
    factionsLabel: string;
    /** The tile's accessible name (the tile has no idle pill: a click starts the match). */
    playAs: (factionName: string) => string;
    /** The clicked tile's pill while the match is starting. */
    starting: string;
    /** The deck size comes from game/rules.ts (a mirror of MatchRules). */
    deckLine: (deckSize: number) => string;
    footerHint: string;
    /** The status line while the factions load. */
    loading: string;
    /** Shown in the grid's place when the server lists no factions. */
    empty: string;
  };
  /** The host's screen: a faction tile creates the invite, then share it and wait. */
  playFriend: {
    /** The back link to the lobby. */
    menu: string;
    eyebrow: string;
    /** The h1 while the host picks a faction. */
    heading: string;
    /** The h1 once the invite exists. */
    inviteHeading: string;
    /** Accessible name of the tiles' nav. */
    factionsLabel: string;
    /** The pill on a tile. */
    invite: string;
    /** A tile's accessible name. */
    inviteAs: (factionName: string) => string;
    /** The clicked tile's pill while the invite is being created. */
    creating: string;
    /** Status shown while the factions load. */
    loadingFactions: string;
    footerHint: string;
    /** The footer once the invite exists. */
    footerWaiting: string;
    /** Label of the chosen faction in the invite panel. */
    yourFaction: string;
    code: string;
    link: string;
    copyLink: string;
    linkCopied: string;
    waiting: string;
    /** When the invite stops working (a local time, e.g. 14:05). */
    validUntil: (time: string) => string;
    cancel: string;
    loadFactionsFailed: string;
    createFailed: string;
    cancelFailed: string;
    /** 409: the host is already playing a match against another player. */
    busy: string;
  };
  /** The joining player's screen: who invites, pick a faction, join. */
  joinMatch: {
    /** The back link to the lobby. */
    menu: string;
    eyebrow: string;
    heading: string;
    invitedBy: (name: string) => string;
    /** Label before the host's faction name (shown in the faction's accent). */
    hostFaction: string;
    /** Accessible name of the tiles' nav. */
    factionsLabel: string;
    /** The pill on a tile. */
    join: string;
    /** A tile's accessible name. */
    joinAs: (factionName: string) => string;
    /** The clicked tile's pill while joining. */
    joining: string;
    /** Status shown while the invite and the factions load. */
    loading: string;
    footerHint: string;
    /** The footer once the code is known to be gone. */
    footerGone: string;
    /** The invite lookup failed for a reason other than a gone code (server, network). */
    loadInviteFailed: string;
    loadFactionsFailed: string;
    /** 404: the code is unknown, used, cancelled or expired. */
    notFound: string;
    /** 422: the player opened their own invite. */
    ownCode: string;
    /** 409: one of the players is already in a match against another player. */
    busy: string;
    joinFailed: string;
  };
  matchTable: {
    opponentZone: string;
    playerZone: string;
    opponentHeading: (factionName: string) => string;
    playerHeading: (factionName: string) => string;
    /** Accessible names of the aside status panels. */
    opponentStatus: string;
    playerStatus: string;
    hp: string;
    budget: string;
    handCount: string;
    deckCount: string;
    turn: (n: number, mine: boolean) => string;
    yourHand: string;
    /** The exit link at the bottom of the aside (to the lobby). */
    exit: string;
    loadFailed: string;
    /** Accessible names of the card buttons: the action plus the card (or player) name. */
    playCard: (name: string) => string;
    selectAttacker: (name: string) => string;
    attackCard: (name: string) => string;
    targetCard: (name: string) => string;
    /** A board character's name with its Guard keyword, for its button's accessible name. */
    guardedName: (name: string, guard: string) => string;
    /** An empty board slot (read by screen readers only). */
    emptySlot: string;
    endTurn: string;
    /** Remaining time of the player's turn, shown next to the end-turn button. */
    timeLeft: (seconds: number) => string;
    cancelAttack: string;
    opponentMoving: string;
    /** The other player's turn in a match between two players. */
    waitingForOpponent: string;
    /** Remaining time of the other player's turn (PvP). */
    opponentTimeLeft: (seconds: number) => string;
    /** The resign button and its confirm step (an overlay over the board). */
    resign: string;
    resignTitle: string;
    resignText: string;
    resignConfirm: string;
    resignCancel: string;
    board: string;
    activeEvents: string;
    /** Accessible name of a zone's active events stack (opens the active events overlay). */
    showActiveEvents: (count: number) => string;
    /** Titles of the active events overlays. */
    opponentActiveEvents: string;
    playerActiveEvents: string;
    graveyard: string;
    /** Accessible name of a status panel's graveyard button (opens the graveyard overlay). */
    showGraveyard: (count: number) => string;
    /** A graveyard card's button: shows the whole card with its ability. */
    showCardDetails: (name: string) => string;
    /** Titles of the graveyard overlays. */
    opponentGraveyard: string;
    playerGraveyard: string;
    /** Close button of an overlay. */
    close: string;
    /** Empty list placeholder (no active events, empty graveyard). */
    none: string;
    /** Status shown while the match is loading. */
    loading: string;
    log: string;
    chooseTarget: string;
    cancelTarget: string;
    /** The target character of an active event. */
    eventTarget: (name: string) => string;
    /** Names of the keywords a character has. */
    keyword: Record<AbilityKeyword, string>;
    moveRejected: string;
    moveFailed: string;
    /** The notice while an established match connection is down and being restored. */
    reconnecting: string;
    resultWin: string;
    resultLose: string;
    reason: Record<'HP_DEPLETED' | 'EMPTY_DECK', string>;
    /** Mirrors the backend's log sentence (MatchLogFormatter) for a resigned match. */
    resigned: (won: boolean) => string;
    /** … and for an abandoned one (`turns` timed-out turns in a row). */
    abandoned: (won: boolean, turns: number) => string;
    rematch: string;
    waitingRematch: string;
    cancelRematch: string;
    acceptRematch: string;
    rematchLEFT: string;
    rematchWITHDRAWN: string;
    rematchEXPIRED: string;
    rematchFailed: string;
    incomingRematch: (name: string) => string;
    /** Leaves the result overlay for the lobby. */
    resultBackToLobby: string;
  };
  cardType: Record<CardType, string>;
  /** Labels of the shared card (ui/card). */
  card: {
    /** Accessible name of the cost badge. */
    cost: (n: number) => string;
    /** Accessible name of the attack badge. */
    attack: (n: number) => string;
    /** Accessible name of the HP badge (remaining HP). */
    hp: (n: number) => string;
    /** Placeholder text in the art window when there is no image. */
    art: string;
    trapped: string;
    /** Event duration; `instant` is used for `duration 0`. */
    duration: (turns: number) => string;
    instant: string;
    /** Turns left of an active event. */
    turnsLeft: (turns: number) => string;
    /** Faction names on the type line, by faction id; unknown ids show the type only. */
    faction: Record<string, string>;
  };
  /**
   * The rules screen (Rules.dc.html). Every rule number is a parameter taken from `RulesView`;
   * keyword names and definitions come from the response too.
   */
  rules: {
    title: string;
    backToMenu: string;
    loading: string;
    loadFailed: string;
    goalTitle: string;
    goal: (maxHp: number) => Emphasis;
    turnTitle: string;
    turnBudget: (budgetPerTurn: number, budgetCap: number) => string;
    turnDraw: (drawPerTurn: number, handLimit: number) => string;
    turnPlay: string;
    turnAttack: string;
    turnEnd: (turnSeconds: number) => Emphasis;
    /** The footnote; the bonus card sentence is left out when the response has none. */
    firstTurn: (
      startingHand: number,
      startingBudget: number,
      secondPlayerBonus: string | null,
    ) => string;
    anatomyTitle: string;
    /** The numbered legend next to the example card, in the card's top-to-bottom order. */
    legend: {
      cost: LegendTerm;
      name: LegendTerm;
      art: LegendTerm;
      stats: StatsLegend;
      type: LegendTerm;
      ability: LegendTerm;
      flavor: LegendTerm;
    };
    eventsNote: (boardLimit: number) => string;
    keywordsTitle: string;
    damageNote: string;
  };
}

/** A sentence with one emphasised part: `before` + **`strong`** + `after`. */
export type Emphasis = { before: string; strong: string; after: string };

/** A legend entry: the emphasised term, then the rest of the line (may be empty). */
export type LegendTerm = { term: string; rest: string };

/** The stats legend entry: the attack and HP words are emphasised in their stat colours. */
export type StatsLegend = {
  before: string;
  attack: string;
  middle: string;
  hp: string;
  after: string;
};
