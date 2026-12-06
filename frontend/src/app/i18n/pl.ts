import { Messages } from './messages';

/** Polish plural of "tura": 1 tura, 2–4 tury (not 12–14), otherwise tur. */
function turns(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (n === 1) {
    return `${n} tura`;
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${n} tury`;
  }
  return `${n} tur`;
}

/** Polish form of "raz" after a count: 1 raz, otherwise razy. */
function times(n: number): string {
  return n === 1 ? `${n} raz` : `${n} razy`;
}

export const pl: Messages = {
  shell: {
    languageGroup: 'Język',
    pl: 'PL',
    en: 'EN',
    brandMark: '</>',
    brandName: 'ITCard',
    brandAccent: 'Brawl',
  },
  signIn: {
    title: 'Gra karciana dla ludzi z\u00a0IT',
    lead: 'Developerzy kontra Testerzy. Krótka partia z komputerem lub ze znajomym w przeglądarce — bez instalacji.',
    footnote:
      'Logujesz się kontem GitHub lub Google — gra nie przechowuje haseł. Konto jest potrzebne, żeby zagrać.',
    pillDevelopers: 'Developerzy',
    versus: 'vs',
    pillTesters: 'Testerzy',
    withGithub: 'Zaloguj przez GitHub',
    withGoogle: 'Zaloguj przez Google',
    loginFailed: 'Logowanie nie powiodło się — spróbuj ponownie.',
    serverUnavailable: 'Serwer gry niedostępny — spróbuj później.',
    loggedOut: 'Wylogowano.',
  },
  lobby: {
    title: 'Gotowy na kolejny sprint?',
    subtitle: (maxHp, deckSize) =>
      `Z komputerem lub ze znajomym · ${maxHp} HP · gotowa talia ${deckSize} kart`,
    menuLabel: 'Menu główne',
    userChip: 'Zalogowany gracz',
    provider: { github: 'GitHub', google: 'Google' },
    welcome: (name) => `Witaj, ${name}`,
    newMatch: 'Nowa partia',
    playFriend: 'Zagraj ze znajomym',
    rules: 'Zasady gry',
    resumeMatch: 'Wróć do partii',
    logout: 'Wyloguj',
    logoutFailed: 'Nie udało się wylogować — spróbuj ponownie.',
    inviteExpired: 'Zaproszenie wygasło.',
    inviteCancelled: 'Zaproszenie anulowane.',
  },
  tutorial: {
    promptHeading: 'Pierwszy raz? Pokażę Ci, jak grać',
    promptBody:
      'Krótka partia z przewodnikiem przeciwko komputerowi: budżet, zagrywanie kart, atak przez Ochronę, wydarzenia i koniec tury. Samouczek zawsze znajdziesz w menu.',
    play: 'Zagraj w samouczek',
    skip: 'Pomiń',
    menuEntry: 'Samouczek',
    pvpConflict: 'Najpierw dokończ partię ze znajomym.',
    startFailed: 'Nie udało się rozpocząć samouczka — spróbuj ponownie.',
  },
  newMatch: {
    chooseFaction: 'Wybierz frakcję',
    loadFactionsFailed: 'Nie udało się wczytać frakcji — odśwież stronę.',
    startFailed: 'Nie udało się rozpocząć partii — spróbuj ponownie.',
    // Faction select screen (FactionSelect.dc.html).
    menu: 'Menu',
    eyebrow: 'Nowa partia · przeciwko komputerowi',
    heading: 'Wybierz frakcję',
    factionsLabel: 'Wybierz frakcję, aby rozpocząć partię',
    playAs: (factionName) => `Zagraj jako ${factionName}`,
    starting: 'Rozpoczynanie…',
    deckLine: (deckSize) =>
      `Gotowa talia ${deckSize} kart: karty frakcji + wspólne karty neutralne`,
    footerHint:
      'Kliknij frakcję, żeby od razu zacząć. Komputer zagra drugą frakcją; kto zaczyna — losowo, a druga strona dostaje Gumową kaczkę.',
    loading: 'Wczytywanie frakcji…',
    empty: 'Brak frakcji do wyboru — spróbuj ponownie później.',
  },
  playFriend: {
    menu: 'Menu',
    eyebrow: 'Gra ze znajomym',
    heading: 'Wybierz frakcję',
    inviteHeading: 'Zaproś znajomego',
    factionsLabel: 'Wybierz frakcję, aby utworzyć zaproszenie',
    invite: 'Zaproś',
    inviteAs: (factionName) => `Utwórz zaproszenie jako ${factionName}`,
    creating: 'Tworzenie…',
    loadingFactions: 'Wczytywanie frakcji…',
    footerHint:
      'Kliknij frakcję, żeby od razu utworzyć zaproszenie. Znajomy wybierze swoją frakcję po otwarciu linku.',
    footerWaiting: 'Wyślij link znajomemu. Partia zacznie się sama, gdy dołączy.',
    yourFaction: 'Twoja frakcja',
    code: 'Kod zaproszenia',
    link: 'Link dla znajomego',
    copyLink: 'Kopiuj link',
    linkCopied: 'Skopiowano link.',
    waiting: 'Czekamy, aż znajomy dołączy…',
    validUntil: (time) => `Zaproszenie ważne do ${time}`,
    cancel: 'Anuluj zaproszenie',
    loadFactionsFailed: 'Nie udało się wczytać frakcji — odśwież stronę.',
    createFailed: 'Nie udało się utworzyć zaproszenia — spróbuj ponownie.',
    cancelFailed: 'Nie udało się anulować zaproszenia — spróbuj ponownie.',
    busy: 'Grasz już partię z innym graczem.',
  },
  joinMatch: {
    menu: 'Menu',
    eyebrow: 'Gra ze znajomym · zaproszenie',
    heading: 'Dołącz do partii',
    invitedBy: (name) => `Zaprasza Cię: ${name}`,
    hostFaction: 'Frakcja zapraszającego',
    factionsLabel: 'Wybierz frakcję, aby dołączyć do partii',
    join: 'Dołącz',
    joinAs: (factionName) => `Dołącz jako ${factionName}`,
    joining: 'Dołączanie…',
    loading: 'Wczytywanie zaproszenia…',
    footerHint:
      'Kliknij frakcję, żeby od razu dołączyć. Możesz wybrać tę samą frakcję co zapraszający.',
    footerGone: 'Poproś znajomego o nowe zaproszenie albo wróć do menu.',
    loadInviteFailed: 'Nie udało się wczytać zaproszenia — odśwież stronę.',
    loadFactionsFailed: 'Nie udało się wczytać frakcji — odśwież stronę.',
    notFound: 'To zaproszenie wygasło albo nie istnieje.',
    ownCode: 'To Twoje zaproszenie — wyślij link znajomemu.',
    busy: 'Ty albo zapraszający gracie już partię z innym graczem.',
    joinFailed: 'Nie udało się dołączyć — spróbuj ponownie.',
  },
  matchTable: {
    opponentZone: 'Przeciwnik',
    playerZone: 'Ty',
    opponentHeading: (factionName) => `Przeciwnik: ${factionName}`,
    playerHeading: (factionName) => `Ty: ${factionName}`,
    opponentStatus: 'Status przeciwnika',
    playerStatus: 'Twój status',
    hp: 'HP',
    budget: 'Budżet',
    handCount: 'Kart na ręce',
    deckCount: 'Kart w talii',
    turn: (n, mine) => `Tura ${n} — ${mine ? 'Twoja tura' : 'tura przeciwnika'}`,
    yourHand: 'Twoja ręka',
    exit: 'Wyjdź do menu',
    loadFailed: 'Nie udało się wczytać partii — spróbuj ponownie.',
    playCard: (name) => `Zagraj: ${name}`,
    selectAttacker: (name) => `Wybierz do ataku: ${name}`,
    attackCard: (name) => `Atakuj: ${name}`,
    targetCard: (name) => `Cel: ${name}`,
    guardedName: (name, guard) => `${name} (${guard})`,
    emptySlot: 'Puste miejsce',
    endTurn: 'Zakończ turę',
    timeLeft: (s) => `Pozostało: ${s} s`,
    cancelAttack: 'Anuluj atak',
    opponentMoving: 'Ruch przeciwnika…',
    waitingForOpponent: 'Czekamy na ruch przeciwnika…',
    opponentTimeLeft: (s) => `Przeciwnik: ${s} s`,
    resign: 'Poddaj partię',
    resignTitle: 'Poddać partię?',
    resignText: 'Przeciwnik wygra tę partię.',
    resignConfirm: 'Tak, poddaję',
    resignCancel: 'Graj dalej',
    board: 'Stół',
    activeEvents: 'Aktywne wydarzenia',
    showActiveEvents: (count) => `Aktywne wydarzenia ${count} — pokaż karty`,
    opponentActiveEvents: 'Aktywne wydarzenia przeciwnika',
    playerActiveEvents: 'Twoje aktywne wydarzenia',
    graveyard: 'Cmentarz',
    showGraveyard: (count) => `Cmentarz ${count} — pokaż karty`,
    showCardDetails: (name) => `Pokaż kartę: ${name}`,
    opponentGraveyard: 'Cmentarz przeciwnika',
    playerGraveyard: 'Twój cmentarz',
    close: 'Zamknij',
    none: 'brak',
    loading: 'Ładowanie partii…',
    log: 'Przebieg partii',
    chooseTarget: 'Wybierz cel wydarzenia',
    cancelTarget: 'Anuluj',
    eventTarget: (name) => `Cel: ${name}`,
    keyword: {
      ON_PLAY_DAMAGE: 'Obrażenia po zagraniu',
      HEAL: 'Leczenie po zagraniu',
      GUARD: 'Ochrona',
      RUSH: 'Szarża',
      OVERTIME: 'Nadgodziny',
    },
    moveRejected: 'Ten ruch jest niedozwolony.',
    moveFailed: 'Nie udało się wykonać ruchu — spróbuj ponownie.',
    reconnecting: 'Utracono połączenie z grą — przywracamy je…',
    resultWin: 'Wygrana',
    resultLose: 'Przegrana',
    reason: {
      HP_DEPLETED: 'Przyczyna: HP spadło do 0 lub niżej',
      EMPTY_DECK: 'Przyczyna: pusta talia',
    },
    resigned: (won) => (won ? 'Wygrywasz: przeciwnik się poddał' : 'Przegrywasz: poddajesz partię'),
    abandoned: (won, n) =>
      won
        ? `Wygrywasz: przeciwnik opuścił partię — czas tury minął ${times(n)} z rzędu`
        : `Przegrywasz: opuszczasz partię — czas tury minął ${times(n)} z rzędu`,
    rematch: 'Rewanż',
    waitingRematch: 'Czekamy na przeciwnika…',
    cancelRematch: 'Anuluj',
    acceptRematch: 'Przyjmij',
    rematchLEFT: 'Przeciwnik wrócił do lobby — rewanż anulowany',
    rematchWITHDRAWN: 'Przeciwnik anulował rewanż',
    rematchEXPIRED: 'Propozycja rewanżu wygasła',
    rematchFailed: 'Nie udało się zmienić propozycji rewanżu',
    incomingRematch: (name) => `${name} chce rewanżu`,
    resultBackToLobby: 'Wróć do lobby',
  },
  cardType: {
    CHARACTER: 'Postać',
    EVENT: 'Wydarzenie',
  },
  card: {
    cost: (n) => `Koszt ${n}`,
    attack: (n) => `Atak ${n}`,
    hp: (n) => `HP ${n}`,
    art: 'Ilustracja',
    trapped: 'Uwięziona',
    duration: (n) => turns(n),
    instant: 'Natychmiast',
    turnsLeft: (n) => `Zostało: ${turns(n)}`,
    faction: {
      developers: 'Developerzy',
      testers: 'Testerzy',
      neutral: 'Neutralne',
    },
  },
  rules: {
    title: 'Zasady gry',
    backToMenu: 'Wróć do menu',
    loading: 'Wczytywanie zasad…',
    loadFailed: 'Nie udało się wczytać zasad — odśwież stronę.',
    goalTitle: 'Cel gry',
    goal: (maxHp) => ({
      before: 'Obie strony zaczynają z ',
      strong: `${maxHp} HP`,
      after:
        '. Wygrywasz, gdy HP przeciwnika spadnie do 0 lub niżej, albo gdy przeciwnik musi dobrać kartę z pustej talii.',
    }),
    turnTitle: 'Twoja tura',
    turnBudget: (budgetPerTurn, budgetCap) =>
      `Maksymalny budżet rośnie o ${budgetPerTurn} (najwyżej ${budgetCap}) i odnawia się do pełna.`,
    turnDraw: (drawPerTurn, handLimit) =>
      `Dobierasz ${cards(drawPerTurn)}. Przy pełnej ręce (${handLimit}) dobrana karta przepada.`,
    turnPlay: 'Zagrywasz karty, na które starcza budżetu: postacie i wydarzenia.',
    turnAttack: 'Postacie atakują postacie przeciwnika lub jego HP.',
    turnEnd: (turnSeconds) => ({
      before: 'Kończysz turę — masz na nią ',
      strong: seconds(turnSeconds),
      after: '.',
    }),
    firstTurn: (startingHand, startingBudget, secondPlayerBonus) =>
      `Na start każda strona ma w ręce ${cards(startingHand)}. Zaczynający ma w pierwszej turze budżet ${startingBudget}/${startingBudget} i nie dobiera karty.` +
      (secondPlayerBonus ? ` Druga strona dostaje na start kartę ${secondPlayerBonus}.` : ''),
    anatomyTitle: 'Budowa karty',
    legend: {
      cost: { term: 'Koszt', rest: ' — ile budżetu zużywa.' },
      name: { term: 'Nazwa', rest: '' },
      art: { term: 'Ilustracja', rest: '' },
      stats: { before: '', attack: 'Atak', middle: ' i ', hp: 'HP', after: ' postaci.' },
      type: { term: 'Typ', rest: ' i frakcja.' },
      ability: { term: 'Zdolność', rest: ' — co karta robi.' },
      flavor: { term: 'Opis', rest: ' — tylko dla klimatu.' },
    },
    eventsNote: (boardLimit) =>
      `Wydarzenia nie mają ataku ani HP — działają od razu albo przez podaną liczbę tur. Na stole mieści się do ${boardLimit} Twoich postaci.`,
    keywordsTitle: 'Słowa kluczowe',
    damageNote:
      'Obrażenia postaci znikają na koniec tury — postać ginie tylko, gdy w jednej turze straci całe HP.',
  },
};

/** Polish plural of "karta" in the accusative: 1 kartę, 2–4 karty (not 12–14), otherwise kart. */
function cards(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (n === 1) {
    return `${n} kartę`;
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${n} karty`;
  }
  return `${n} kart`;
}

/** Polish plural of "sekunda": 1 sekunda, 2–4 sekundy (not 12–14), otherwise sekund. */
function seconds(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (n === 1) {
    return `${n} sekunda`;
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${n} sekundy`;
  }
  return `${n} sekund`;
}
