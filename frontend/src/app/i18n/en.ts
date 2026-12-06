import { TutorialParams } from '../game/match';
import { Messages } from './messages';

/** "3 turns in a row timed out", as in the backend's log. */
function timedOut(n: number): string {
  return `${n} ${n === 1 ? 'turn' : 'turns'} in a row timed out`;
}

export const en: Messages = {
  shell: {
    languageGroup: 'Language',
    pl: 'PL',
    en: 'EN',
    brandMark: '</>',
    brandName: 'ITCard',
    brandAccent: 'Brawl',
  },
  signIn: {
    title: 'A card game for people in\u00a0IT',
    lead: 'Developers versus Testers. A short match against the computer or a friend, right in your browser — nothing to install.',
    footnote:
      'You sign in with your GitHub or Google account — the game stores no passwords. An account is required to play.',
    pillDevelopers: 'Developers',
    versus: 'vs',
    pillTesters: 'Testers',
    withGithub: 'Sign in with GitHub',
    withGoogle: 'Sign in with Google',
    loginFailed: 'Sign-in failed — please try again.',
    serverUnavailable: 'Game server unavailable — please try later.',
    loggedOut: 'Signed out.',
  },
  lobby: {
    title: 'Ready for another sprint?',
    subtitle: (maxHp, deckSize) =>
      `Vs computer or a friend · ${maxHp} HP · your own ${deckSize}-card decks`,
    menuLabel: 'Main menu',
    userChip: 'Signed-in player',
    provider: { github: 'GitHub', google: 'Google' },
    welcome: (name) => `Welcome, ${name}`,
    newMatch: 'New match',
    playFriend: 'Play a friend',
    decks: 'My decks',
    rules: 'Rules',
    resumeMatch: 'Resume match',
    logout: 'Sign out',
    logoutFailed: 'Could not sign out — please try again.',
    inviteExpired: 'The invite has expired.',
    inviteCancelled: 'Invite cancelled.',
  },
  tutorial: {
    promptHeading: 'New here? Let me show you around',
    promptBody:
      'A short guided match against the computer: the budget, playing cards, attacking through a Guard, events and ending your turn. You can always find it in the menu under “Tutorial”.',
    play: 'Play the tutorial',
    skip: 'Skip',
    menuEntry: 'Tutorial',
    pvpConflict: 'Finish your match with a friend first.',
    startFailed: 'Could not start the tutorial — please try again.',
    coachHeading: (round) => (round === undefined ? 'Tutorial' : `Tutorial · round ${round}`),
    steps: {
      BUDGET_AND_RUSH: (p) =>
        'Every card costs budget: the number in its top-left corner. ' +
        (num(p, 'budget') === undefined
          ? ''
          : `You have ${num(p, 'budget')} to spend this turn. `) +
        `Play ${param(p, 'card', 'a character with Rush')}: with Rush it can attack in the turn it is played.`,
      ATTACK_GUARD: (p) =>
        `${param(p, 'target', 'That character')} has Guard: while it stands, every attack must hit it first. ` +
        `Attack it with ${param(p, 'card', 'your character')}, which survives the exchange.`,
      TARGETED_EVENT: (p) =>
        'An event works once and goes to the graveyard. ' +
        `Play ${param(p, 'card', 'your event')} on ${param(p, 'target', 'the Guard')}` +
        (num(p, 'amount') === undefined ? '.' : ` to deal ${num(p, 'amount')} damage.`),
      ATTACK_HERO: (p) =>
        'The Guard is gone and the way is clear. ' +
        `Attack the opponent directly with ${param(p, 'card', 'a ready character')}: a character with Rush attacks in the turn it is played.`,
      END_TURN: (p) => {
        const draw = num(p, 'draw');
        const growth = num(p, 'budgetGrowth');
        return (
          "That's it for this round. End your turn: the opponent moves" +
          (draw === undefined ? '' : `, then you draw ${cardsEn(draw)}`) +
          (growth === undefined ? '' : ` and your budget grows by ${growth}`) +
          '.'
        );
      },
      OPPONENT_KEYWORDS: (p) =>
        (p['onPlayCard'] === undefined
          ? ''
          : `${p['onPlayCard']} hurt you the moment it was played (Damage on play). `) +
        (p['overtimeCard'] === undefined
          ? ''
          : `${p['overtimeCard']} hits you at the end of every opponent turn (Overtime). `) +
        `Start with ${param(p, 'card', 'a card that adds budget')}` +
        (num(p, 'amount') === undefined
          ? '.'
          : `: it adds ${num(p, 'amount')} to your budget this turn.`),
      HEAL: (p) =>
        `Play ${param(p, 'card', 'a character that heals')}: it heals you` +
        (num(p, 'amount') === undefined
          ? ' when played.'
          : ` for ${num(p, 'amount')} HP when played.`),
      LASTING_EVENT: (p) =>
        `Some events last. Play ${param(p, 'card', 'your event')}` +
        (num(p, 'amount') === undefined || num(p, 'turns') === undefined
          ? '. '
          : `: your characters get +${num(p, 'amount')} attack for ${num(p, 'turns')} ${num(p, 'turns') === 1 ? 'turn' : 'turns'}. `) +
        'Active events wait in the column next to your board.',
      ATTACK_BOOSTED: (p) =>
        'Your characters hit harder now. ' +
        `Attack the opponent with ${param(p, 'card', 'a ready character')}, then with every character that still can.`,
      TRAP: (p) =>
        `The opponent trapped your ${param(p, 'trapped', 'character')}: it cannot attack while the trap holds. ` +
        `Use ${param(p, 'card', 'another character')} instead and take out ${param(p, 'target', 'an enemy character')}.`,
      OWN_GUARD: (p) =>
        `Play ${param(p, 'card', 'a character with Guard')}: with Guard, the opponent must attack it first.`,
      FAREWELL: () =>
        "That's the lesson! From now on the computer plays for real. Finish the match, and good luck.",
    },
    gotIt: 'Got it',
  },
  newMatch: {
    chooseFaction: 'Choose a faction',
    loadFactionsFailed: 'Could not load factions — refresh the page.',
    startFailed: 'Could not start the match — please try again.',
    // Faction select screen (FactionSelectEn.dc.html).
    menu: 'Menu',
    eyebrow: 'New match · against the computer',
    heading: 'Choose your faction',
    factionsLabel: 'Choose a faction to start the match',
    playAs: (factionName) => `Play as ${factionName}`,
    starting: 'Starting…',
    deckLine: (deckSize) => `Your ${deckSize}-card deck: faction cards + shared neutral cards`,
    footerHint:
      'Click a faction to start right away. The computer plays the other faction; the starting side is random, and the second side gets a Rubber duck.',
    loading: 'Loading factions…',
    empty: 'No factions to choose from — please try again later.',
  },
  playFriend: {
    menu: 'Menu',
    eyebrow: 'Play a friend',
    heading: 'Choose your faction',
    inviteHeading: 'Invite your friend',
    factionsLabel: 'Choose a faction to create the invite',
    invite: 'Invite',
    inviteAs: (factionName) => `Invite a friend as ${factionName}`,
    creating: 'Creating…',
    loadingFactions: 'Loading factions…',
    footerHint:
      'Click a faction to create the invite right away. Your friend picks their faction when they open the link.',
    footerWaiting: 'Send the link to your friend. The match starts by itself once they join.',
    yourFaction: 'Your faction',
    code: 'Invite code',
    link: 'Link for your friend',
    copyLink: 'Copy link',
    linkCopied: 'Link copied.',
    waiting: 'Waiting for your friend to join…',
    validUntil: (time) => `The invite is valid until ${time}`,
    cancel: 'Cancel invite',
    loadFactionsFailed: 'Could not load factions — refresh the page.',
    createFailed: 'Could not create the invite — please try again.',
    cancelFailed: 'Could not cancel the invite — please try again.',
    busy: 'You are already playing a match against another player.',
  },
  joinMatch: {
    menu: 'Menu',
    eyebrow: 'Play a friend · invite',
    heading: 'Join the match',
    invitedBy: (name) => `${name} invites you`,
    hostFaction: 'Their faction',
    factionsLabel: 'Choose a faction to join the match',
    join: 'Join',
    joinAs: (factionName) => `Join as ${factionName}`,
    joining: 'Joining…',
    loading: 'Loading the invite…',
    footerHint: 'Click a faction to join right away. You may pick the same faction as your friend.',
    footerGone: 'Ask your friend for a new invite, or go back to the menu.',
    loadInviteFailed: 'Could not load the invite — refresh the page.',
    loadFactionsFailed: 'Could not load factions — refresh the page.',
    notFound: 'This invite has expired or does not exist.',
    ownCode: 'This is your own invite — send the link to a friend.',
    busy: 'You or the inviting player are already playing a match against another player.',
    joinFailed: 'Could not join — please try again.',
  },
  decks: {
    menu: 'Menu',
    eyebrow: 'Deck building',
    heading: 'My decks',
    listLabel: 'Your decks',
    loading: 'Loading decks…',
    loadFailed: 'Could not load your decks — refresh the page.',
    empty: 'You have no decks yet.',
    cardCount: (count, deckSize) => `${count}/${deckSize}`,
    cardCountLabel: (count, deckSize) => `${count} of ${deckSize} cards`,
    invalid: 'This deck no longer meets the rules — open it to fix it.',
    edit: 'Edit',
    editLabel: (name) => `Edit deck ${name}`,
    delete: 'Delete',
    deleteLabel: (name) => `Delete deck ${name}`,
    confirmDelete: (name) => `Delete the deck “${name}”?`,
    confirmDeleteAction: 'Yes, delete',
    cancelDelete: 'Cancel',
    deleting: 'Deleting…',
    lastDeck: 'You cannot delete your last deck.',
    deleteFailed: 'Could not delete the deck — please try again.',
    newDeck: 'New deck',
    chooseFaction: 'Choose the faction of the new deck',
    loadingFactions: 'Loading factions…',
    loadFactionsFailed: 'Could not load factions — please try again.',
    createDeck: 'Build the deck',
    cancelNewDeck: 'Cancel',
    noValidDeck: 'You have no valid deck of this faction — create or fix one in My decks.',
  },
  deckEditor: {
    back: 'My decks',
    newHeading: 'New deck',
    editHeading: 'Edit deck',
    factionLabel: 'Faction',
    nameLabel: 'Deck name',
    poolHeading: 'Available cards',
    poolLabel: 'Cards to add',
    poolHint: (maxCopies) => `Click a card to add a copy to the deck (up to ${maxCopies} of each).`,
    addCard: (name, copies, maxCopies) => `Add: ${name} (${copies}/${maxCopies} in deck)`,
    copies: (copies, maxCopies) => `${copies}/${maxCopies}`,
    deckHeading: 'Your deck',
    deckLabel: 'Cards in the deck',
    counter: (count, deckSize) => `${count}/${deckSize}`,
    counterLabel: (count, deckSize) => `${count} of ${deckSize} cards`,
    emptyDeck: 'The deck is empty — click cards on the left to add them.',
    entryCopies: (copies) => `×${copies}`,
    removeCard: (name, copies) => `Remove one copy: ${name} (${copies} in deck)`,
    unknownCard: (cardId) => `Unknown card (${cardId})`,
    save: 'Save deck',
    saving: 'Saving…',
    cancel: 'Cancel',
    saveHint: (deckSize) => `Saving needs a name and exactly ${deckSize} cards.`,
    loading: 'Loading the deck…',
    loadFailed: 'Could not load the deck — refresh the page.',
    notFound: 'This deck does not exist.',
    unknownFaction: 'Unknown faction — choose it again on the deck list.',
    invalidDeck: 'This deck no longer meets the rules. Fix it and save.',
    nameTaken: 'You already have a deck with this name.',
    deckLimit: 'You have reached the deck limit — delete a deck to add a new one.',
    nameInvalid: (maxLength) => `A deck name must have 1 to ${maxLength} characters.`,
    saveFailed: 'Could not save the deck — please try again.',
    problem: {
      UNKNOWN_FACTION: 'This faction is no longer available.',
      UNKNOWN_CARD: (card) => `The card ${card} no longer exists — remove it from the deck.`,
      FOREIGN_CARD: (card) =>
        `The card ${card} does not belong to this faction — remove it from the deck.`,
      COPIES_OUT_OF_RANGE: (card, maxCopies) =>
        `The card ${card}: 1 to ${maxCopies} copies allowed.`,
      WRONG_SIZE: (deckSize) => `A deck must have exactly ${deckSize} cards.`,
    },
  },
  matchTable: {
    opponentZone: 'Opponent',
    playerZone: 'You',
    opponentHeading: (factionName) => `Opponent: ${factionName}`,
    playerHeading: (factionName) => `You: ${factionName}`,
    opponentStatus: 'Opponent status',
    playerStatus: 'Your status',
    hp: 'HP',
    budget: 'Budget',
    handCount: 'Cards in hand',
    deckCount: 'Cards in deck',
    turn: (n, mine) => `Turn ${n} — ${mine ? 'your turn' : "opponent's turn"}`,
    yourHand: 'Your hand',
    exit: 'Exit to menu',
    loadFailed: 'Could not load the match — please try again.',
    playCard: (name) => `Play: ${name}`,
    selectAttacker: (name) => `Select attacker: ${name}`,
    attackCard: (name) => `Attack: ${name}`,
    targetCard: (name) => `Target: ${name}`,
    guardedName: (name, guard) => `${name} (${guard})`,
    emptySlot: 'Empty slot',
    endTurn: 'End turn',
    timeLeft: (s) => `Time left: ${s} s`,
    cancelAttack: 'Cancel attack',
    opponentMoving: 'Opponent is moving…',
    waitingForOpponent: 'Waiting for your opponent…',
    opponentTimeLeft: (s) => `Opponent: ${s} s`,
    resign: 'Surrender',
    resignTitle: 'Surrender this match?',
    resignText: 'Your opponent will win this match.',
    resignConfirm: 'Yes, surrender',
    resignCancel: 'Keep playing',
    board: 'Board',
    activeEvents: 'Active events',
    showActiveEvents: (count) => `Active events ${count} — show cards`,
    opponentActiveEvents: "Opponent's active events",
    playerActiveEvents: 'Your active events',
    graveyard: 'Graveyard',
    showGraveyard: (count) => `Graveyard ${count} — show cards`,
    showCardDetails: (name) => `Show card: ${name}`,
    opponentGraveyard: "Opponent's graveyard",
    playerGraveyard: 'Your graveyard',
    close: 'Close',
    none: 'none',
    loading: 'Loading the match…',
    log: 'Match log',
    chooseTarget: 'Choose the event target',
    cancelTarget: 'Cancel',
    eventTarget: (name) => `Target: ${name}`,
    keyword: {
      ON_PLAY_DAMAGE: 'Damage on play',
      HEAL: 'Heal on play',
      GUARD: 'Guard',
      RUSH: 'Rush',
      OVERTIME: 'Overtime',
    },
    moveRejected: 'That move is not allowed.',
    moveFailed: 'Could not make the move — please try again.',
    reconnecting: 'Lost the connection to the game — reconnecting…',
    resultWin: 'Victory',
    resultLose: 'Defeat',
    reason: {
      HP_DEPLETED: 'Reason: HP dropped to 0 or below',
      EMPTY_DECK: 'Reason: empty deck',
    },
    resigned: (won) => (won ? 'You win: your opponent resigned' : 'You lose: you resigned'),
    abandoned: (won, n) =>
      won
        ? `You win: your opponent abandoned the match — ${timedOut(n)}`
        : `You lose: you abandoned the match — ${timedOut(n)}`,
    rematch: 'Rematch',
    waitingRematch: 'Waiting for your opponent…',
    cancelRematch: 'Cancel',
    acceptRematch: 'Accept',
    rematchLEFT: 'Your opponent returned to the lobby — rematch cancelled',
    rematchWITHDRAWN: 'Your opponent withdrew the rematch offer',
    rematchEXPIRED: 'The rematch offer expired',
    rematchFailed: 'Could not update the rematch offer',
    incomingRematch: (name) => `${name} wants a rematch`,
    resultBackToLobby: 'Back to lobby',
  },
  cardType: {
    CHARACTER: 'Character',
    EVENT: 'Event',
  },
  card: {
    cost: (n) => `Cost ${n}`,
    attack: (n) => `Attack ${n}`,
    hp: (n) => `HP ${n}`,
    art: 'Artwork',
    trapped: 'Trapped',
    duration: (n) => `${n} ${n === 1 ? 'turn' : 'turns'}`,
    instant: 'Instant',
    turnsLeft: (n) => `${n} ${n === 1 ? 'turn' : 'turns'} left`,
    faction: {
      developers: 'Developers',
      testers: 'Testers',
      neutral: 'Neutral',
    },
  },
  rules: {
    title: 'How to play',
    backToMenu: 'Back to menu',
    loading: 'Loading the rules…',
    loadFailed: 'Could not load the rules — refresh the page.',
    goalTitle: 'Goal',
    goal: (maxHp) => ({
      before: 'Both sides start with ',
      strong: `${maxHp} HP`,
      after:
        ". You win when the opponent's HP drops to 0 or below, or when the opponent has to draw from an empty deck.",
    }),
    turnTitle: 'Your turn',
    turnBudget: (budgetPerTurn, budgetCap) =>
      `Your max budget grows by ${budgetPerTurn} (up to ${budgetCap}) and refills completely.`,
    turnDraw: (drawPerTurn, handLimit) =>
      `You draw ${drawPerTurn} ${drawPerTurn === 1 ? 'card' : 'cards'}. With a full hand (${handLimit}) the drawn card is burned.`,
    turnPlay: 'You play cards you can afford: characters and events.',
    turnAttack: "Characters attack the opponent's characters or their HP.",
    turnEnd: (turnSeconds) => ({
      before: 'You end your turn — you have ',
      strong: `${turnSeconds} ${turnSeconds === 1 ? 'second' : 'seconds'}`,
      after: ' for it.',
    }),
    firstTurn: (startingHand, startingBudget, secondPlayerBonus) =>
      `Both sides start with ${startingHand} ${startingHand === 1 ? 'card' : 'cards'} in hand. The starting side has a ${startingBudget}/${startingBudget} budget on its first turn and doesn't draw.` +
      (secondPlayerBonus ? ` The other side starts with a ${secondPlayerBonus} card.` : ''),
    anatomyTitle: 'Card anatomy',
    legend: {
      cost: { term: 'Cost', rest: ' — how much budget it uses.' },
      name: { term: 'Name', rest: '' },
      art: { term: 'Artwork', rest: '' },
      stats: { before: 'Character ', attack: 'attack', middle: ' and ', hp: 'HP', after: '.' },
      type: { term: 'Type', rest: ' and faction.' },
      ability: { term: 'Ability', rest: ' — what the card does.' },
      flavor: { term: 'Flavor text', rest: ' — just for fun.' },
    },
    eventsNote: (boardLimit) =>
      `Events have no attack or HP — they work instantly or for the given number of turns. Up to ${boardLimit} of your characters fit on the board.`,
    keywordsTitle: 'Keywords',
    damageNote:
      'Character damage clears at the end of each turn — a character dies only if it loses all its HP within one turn.',
  },
};

/** A tutorial step's param as text, or `fallback` when the server left it out. */
function param(params: TutorialParams, key: string, fallback: string): string {
  const value = params[key];
  return value === undefined ? fallback : String(value);
}

/** A tutorial step's numeric param, if the server sent it. */
function num(params: TutorialParams, key: string): number | undefined {
  const value = params[key];
  return typeof value === 'number' ? value : undefined;
}

function cardsEn(n: number): string {
  return `${n} ${n === 1 ? 'card' : 'cards'}`;
}
