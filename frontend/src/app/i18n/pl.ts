import { TutorialParams } from '../game/match';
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
      `Z komputerem lub ze znajomym · ${maxHp} HP · własne talie po ${deckSize} kart`,
    menuLabel: 'Menu główne',
    userChip: 'Zalogowany gracz',
    provider: { github: 'GitHub', google: 'Google' },
    welcome: (name) => `Witaj, ${name}`,
    newMatch: 'Nowa partia',
    playFriend: 'Zagraj ze znajomym',
    decks: 'Moje talie',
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
    coachHeading: (round) => (round === undefined ? 'Samouczek' : `Samouczek · runda ${round}`),
    steps: {
      BUDGET_AND_RUSH: (p) =>
        'Każda karta kosztuje budżet: to liczba w jej lewym górnym rogu. ' +
        (num(p, 'budget') === undefined
          ? ''
          : `W tej turze masz do wydania ${num(p, 'budget')}. `) +
        `Zagraj ${quoted(p, 'card', 'postać z Szarżą')}: z Szarżą zaatakuje jeszcze w turze zagrania.`,
      ATTACK_GUARD: (p) =>
        `${quoted(p, 'target', 'Ta postać')} ma Ochronę: dopóki stoi, każdy atak musi trafić najpierw w nią. ` +
        `Zaatakuj ją postacią ${quoted(p, 'card', 'ze stołu')}, która przetrwa wymianę ciosów.`,
      TARGETED_EVENT: (p) =>
        'Wydarzenie działa raz i trafia na cmentarz. ' +
        `Zagraj ${quoted(p, 'card', 'wydarzenie')} na ${quoted(p, 'target', 'Ochronę')}` +
        (num(p, 'amount') === undefined ? '.' : `, by zadać ${damage(num(p, 'amount')!)}.`),
      ATTACK_HERO: (p) =>
        'Ochrona padła, droga wolna. ' +
        `Zaatakuj przeciwnika bezpośrednio postacią ${quoted(p, 'card', 'gotową do ataku')}: postać z Szarżą atakuje już w turze zagrania.`,
      END_TURN: (p) => {
        const draw = num(p, 'draw');
        const growth = num(p, 'budgetGrowth');
        return (
          'To wszystko w tej rundzie. Zakończ turę: przeciwnik wykona ruch' +
          (draw === undefined ? '' : `, a potem dobierzesz ${cards(draw)}`) +
          (growth === undefined ? '' : `, a Twój budżet urośnie o ${growth}`) +
          '.'
        );
      },
      OPPONENT_KEYWORDS: (p) =>
        (p['onPlayCard'] === undefined
          ? ''
          : `Po zagraniu „${p['onPlayCard']}” od razu zadaje Ci obrażenia (Obrażenia po zagraniu). `) +
        (p['overtimeCard'] === undefined
          ? ''
          : `„${p['overtimeCard']}” zadaje Ci obrażenia na koniec każdej tury przeciwnika (Nadgodziny). `) +
        `Zacznij od karty ${quoted(p, 'card', 'dodającej budżet')}` +
        (num(p, 'amount') === undefined
          ? '.'
          : `: dodaje ${num(p, 'amount')} do budżetu w tej turze.`),
      HEAL: (p) =>
        `Zagraj ${quoted(p, 'card', 'postać, która leczy')}: po zagraniu leczy Cię` +
        (num(p, 'amount') === undefined ? '.' : ` o ${num(p, 'amount')} HP.`),
      LASTING_EVENT: (p) =>
        `Niektóre wydarzenia trwają dłużej. Zagraj ${quoted(p, 'card', 'wydarzenie')}` +
        (num(p, 'amount') === undefined || num(p, 'turns') === undefined
          ? '. '
          : `: Twoje postacie dostają +${num(p, 'amount')} ataku na ${turnsFor(num(p, 'turns')!)}. `) +
        'Aktywne wydarzenia czekają w kolumnie obok Twojego stołu.',
      ATTACK_BOOSTED: (p) =>
        'Twoje postacie biją teraz mocniej. ' +
        `Zaatakuj przeciwnika postacią ${quoted(p, 'card', 'gotową do ataku')}, a potem każdą, która jeszcze może.`,
      TRAP: (p) =>
        (p['trapped'] === undefined
          ? 'Przeciwnik uwięził Twoją postać'
          : `Przeciwnik uwięził Twoją postać „${p['trapped']}”`) +
        ': dopóki trwa pułapka, nie zaatakuje. ' +
        `Użyj postaci ${quoted(p, 'card', 'gotowej do ataku')} i pokonaj ${quoted(p, 'target', 'postać przeciwnika')}.`,
      OWN_GUARD: (p) =>
        `Zagraj ${quoted(p, 'card', 'postać z Ochroną')}: ma Ochronę, więc przeciwnik musi zaatakować najpierw ją.`,
      FAREWELL: () =>
        'To koniec lekcji! Od teraz komputer gra naprawdę. Dokończ partię i powodzenia.',
    },
    gotIt: 'Rozumiem',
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
    deckLine: (deckSize) => `Twoja talia ${deckSize} kart: karty frakcji + wspólne karty neutralne`,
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
  decks: {
    menu: 'Menu',
    eyebrow: 'Budowanie talii',
    heading: 'Moje talie',
    listLabel: 'Twoje talie',
    loading: 'Wczytywanie talii…',
    loadFailed: 'Nie udało się wczytać talii — odśwież stronę.',
    empty: 'Nie masz jeszcze żadnej talii.',
    cardCount: (count, deckSize) => `${count}/${deckSize}`,
    cardCountLabel: (count, deckSize) => `${count} z ${deckSize} kart`,
    invalid: 'Ta talia nie spełnia już zasad — otwórz ją i popraw.',
    edit: 'Edytuj',
    editLabel: (name) => `Edytuj talię ${name}`,
    delete: 'Usuń',
    deleteLabel: (name) => `Usuń talię ${name}`,
    confirmDelete: (name) => `Usunąć talię „${name}”?`,
    confirmDeleteAction: 'Tak, usuń',
    cancelDelete: 'Anuluj',
    deleting: 'Usuwanie…',
    lastDeck: 'Nie możesz usunąć ostatniej talii.',
    deleteFailed: 'Nie udało się usunąć talii — spróbuj ponownie.',
    newDeck: 'Nowa talia',
    chooseFaction: 'Wybierz frakcję nowej talii',
    loadingFactions: 'Wczytywanie frakcji…',
    loadFactionsFailed: 'Nie udało się wczytać frakcji — spróbuj ponownie.',
    createDeck: 'Złóż talię',
    cancelNewDeck: 'Anuluj',
    noValidDeck: 'Nie masz poprawnej talii tej frakcji — utwórz ją lub popraw w „Moje talie”.',
  },
  deckEditor: {
    back: 'Moje talie',
    newHeading: 'Nowa talia',
    editHeading: 'Edycja talii',
    factionLabel: 'Frakcja',
    nameLabel: 'Nazwa talii',
    poolHeading: 'Dostępne karty',
    poolLabel: 'Karty do dodania',
    poolHint: (maxCopies) =>
      `Kliknij kartę, aby dodać kopię do talii (najwyżej ${maxCopies} każdej).`,
    addCard: (name, copies, maxCopies) => `Dodaj: ${name} (w talii ${copies}/${maxCopies})`,
    copies: (copies, maxCopies) => `${copies}/${maxCopies}`,
    deckHeading: 'Twoja talia',
    deckLabel: 'Karty w talii',
    counter: (count, deckSize) => `${count}/${deckSize}`,
    counterLabel: (count, deckSize) => `${count} z ${deckSize} kart`,
    emptyDeck: 'Talia jest pusta — kliknij karty po lewej, aby je dodać.',
    entryCopies: (copies) => `×${copies}`,
    removeCard: (name, copies) => `Usuń jedną kopię: ${name} (w talii: ${copies})`,
    unknownCard: (cardId) => `Nieznana karta (${cardId})`,
    save: 'Zapisz talię',
    saving: 'Zapisywanie…',
    cancel: 'Anuluj',
    saveHint: (deckSize) => `Zapis wymaga nazwy i dokładnie ${deckSize} kart.`,
    loading: 'Wczytywanie talii…',
    loadFailed: 'Nie udało się wczytać talii — odśwież stronę.',
    notFound: 'Ta talia nie istnieje.',
    unknownFaction: 'Nieznana frakcja — wybierz ją ponownie na liście talii.',
    invalidDeck: 'Ta talia nie spełnia już zasad. Popraw ją i zapisz.',
    nameTaken: 'Masz już talię o tej nazwie.',
    deckLimit: 'Masz już najwięcej talii, ile można — usuń którąś, aby dodać nową.',
    nameInvalid: (maxLength) => `Nazwa talii musi mieć od 1 do ${maxLength} znaków.`,
    saveFailed: 'Nie udało się zapisać talii — spróbuj ponownie.',
    problem: {
      UNKNOWN_FACTION: 'Ta frakcja nie jest już dostępna.',
      UNKNOWN_CARD: (card) => `Karta ${card} już nie istnieje — usuń ją z talii.`,
      FOREIGN_CARD: (card) => `Karta ${card} nie należy do tej frakcji — usuń ją z talii.`,
      COPIES_OUT_OF_RANGE: (card, maxCopies) =>
        `Karta ${card}: dozwolone od 1 do ${maxCopies} kopii.`,
      WRONG_SIZE: (deckSize) => `Talia musi mieć dokładnie ${deckSize} kart.`,
    },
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

/**
 * A tutorial step's card name in Polish quotes (the name stays in the nominative whatever the
 * sentence's case), or `fallback` (a plain description) when the server left it out.
 */
function quoted(params: TutorialParams, key: string, fallback: string): string {
  const value = params[key];
  return value === undefined ? fallback : `„${value}”`;
}

/** A tutorial step's numeric param, if the server sent it. */
function num(params: TutorialParams, key: string): number | undefined {
  const value = params[key];
  return typeof value === 'number' ? value : undefined;
}

/** Polish plural of "obrażenie" in the accusative: 1 obrażenie, 2–4 obrażenia, otherwise obrażeń. */
function damage(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (n === 1) {
    return `${n} obrażenie`;
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${n} obrażenia`;
  }
  return `${n} obrażeń`;
}

/** "na N tur" in the accusative: 1 turę, otherwise as `turns`. */
function turnsFor(n: number): string {
  return n === 1 ? `${n} turę` : turns(n);
}
