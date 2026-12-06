import {
  AnimationCallbackEvent,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  afterRenderEffect,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../auth.service';
import { GameService } from '../game/game.service';
import {
  ABANDON_AFTER_TIMEOUTS,
  Action,
  BoardCharacter,
  CardType,
  HandCard,
  HighlightView,
  MatchError,
  MatchMoveRequest,
  MatchPush,
  MatchView,
  ReplayStep,
  Side,
  Target,
} from '../game/match';
import { MatchTransport } from '../game/match-transport';
import { LanguageSwitch } from '../i18n/language-switch';
import { LanguageService } from '../i18n/language.service';
import { Messages } from '../i18n/messages';
import { Card } from '../ui/card/card';
import { Notice } from '../ui/notice/notice';
import { TalkingHead } from '../ui/talking-head/talking-head';
import { TutorialProgress } from '../tutorial/tutorial-progress';
import { ActiveEventsList } from './active-events-list/active-events-list';
import { AimArrow } from './aim-arrow/aim-arrow';
import { BoardOverlay } from './board-overlay/board-overlay';
import { Rematch } from './rematch/rematch';
import { BoardSkeleton } from './board-skeleton/board-skeleton';
import { BoardSlot } from './board-slot/board-slot';
import { DamageFloats, FxCue, FxDirective, leaveBoard } from './fx/attack-fx';
import { FxLayer } from './fx/fx-layer';
import { FxPlayer, FxRects, fxHandKey, fxKey } from './fx/fx-player';
import { centre } from './fx/geometry';
import { DragGhost } from './drag-ghost/drag-ghost';
import { DropZone } from './drop-zone/drop-zone';
import { GraveyardList } from './graveyard-list/graveyard-list';
import { HandSlot } from './hand-slot/hand-slot';
import { HoverAnchor, HoverCard, HoverPlacement } from './hover-card/hover-card';
import { LiftedCard } from './lifted-card/lifted-card';
import { OpponentHand } from './opponent-hand/opponent-hand';
import { Resign } from './resign/resign';
import { SideCards } from './side-cards/side-cards';
import { StatusPanel } from './status-panel/status-panel';
import { TurnTimer } from './turn-timer/turn-timer';
import { ZoneSide } from './zone-side/zone-side';

type MatchTableError = 'loadMatch' | 'moveRejected' | 'moveFailed';

/** The overlay opened over the main column; the game over shows on its own (see the template). */
type BoardOverlayKind =
  'graveyard-player' | 'graveyard-opponent' | 'events-player' | 'events-opponent';

/** The countdown is highlighted from this many seconds left. */
const URGENT_SECONDS = 10;

/** A move left unanswered this long is given up: the table resyncs instead (ms). */
const MOVE_TIMEOUT_MS = 10_000;

/**
 * The move in flight: the `requestId` its answer carries, where its FX elements were on screen
 * before it was sent, and its timeout.
 */
type PendingMove = {
  requestId: string;
  rects?: FxRects;
  timer: ReturnType<typeof setTimeout>;
};

/** Board slots per side (`MatchRules.BOARD_LIMIT`); free ones render as dashed empty slots. */
const BOARD_SLOTS = 5;

/** Where a clickable card sits: the player's hand or a side's board. */
type CardZone = 'HAND' | Side;

/** What a click on a card (or a status panel) does in the current state. */
type CardAction = 'play' | 'cancelEvent' | 'select' | 'cancelAttack' | 'attack' | 'target';

/**
 * The hovered or focused card the enlarged hover card shows, and where it sits on screen;
 * resolved against the current view on every render.
 */
type PreviewRef = {
  zone: CardZone;
  instanceId: number;
  anchor: HoverAnchor;
};

/** The `app-card` inputs of one card, taken from its view object. */
type CardProps = {
  cardId: string;
  faction: string;
  type: CardType;
  name: string;
  cost: number;
  attack: number | null;
  health: number | null;
  baseAttack: number | null;
  baseHealth: number | null;
  damaged: boolean;
  keyword: string | null;
  ability: string | null;
  text: string | null;
  effects: string[];
  duration: number | null;
  turnsLeft: number | null;
  trapped: boolean;
};

/**
 * A card on the table with its props and the action a click performs (`null` = none legal).
 * `guard`: a board character whose effective keywords include Guard (shield plate, named in the label).
 */
type CardItem<T> = {
  item: T;
  props: CardProps;
  action: CardAction | null;
  label: string;
  guard: boolean;
};

/** Pointer travel (screen px) after which a press on a card becomes a drag, not a click. */
const DRAG_THRESHOLD_PX = 6;
/** Ghost tilt per px of horizontal travel between two pointer moves, its limit (degrees) … */
const DRAG_TILT_PER_PX = 0.6;
const DRAG_TILT_MAX = 10;
/** … and how long the pointer rests before the ghost straightens up again. */
const DRAG_TILT_REST_MS = 90;

/** Distance (px) from the newest log entry within which the log keeps following new entries. */
const LOG_STICK_PX = 24;

/** Viewport the board is drawn for at `--ui-scale: 1` (CSS px); smaller ones tighten in CSS. */
const DESIGN_WIDTH = 1600;
const DESIGN_HEIGHT = 900;

/**
 * A card pressed with the pointer: a hand card to play (`HAND`) or an own character to attack with
 * (`PLAYER`). `pressed` is still a click; past the threshold it is `dragging`; Escape (or the card
 * losing its action) makes it `cancelled` until the pointer is released, so the release does not
 * click the card either.
 */
type DragPress = {
  zone: DragZone;
  instanceId: number;
  pointerId: number;
  source: HTMLElement;
  startX: number;
  startY: number;
  lastX: number;
  grab: { x: number; y: number };
  state: 'pressed' | 'dragging' | 'cancelled';
};

type DragZone = 'HAND' | 'PLAYER';

/**
 * What a dragged card is dropped (or aimed) on: a character (`instanceId`) or the player of `side`;
 * `element` is the board item or status panel under the pointer.
 */
type DropTarget = { instanceId: number | null; side: Side; element: Element };

/** A point on screen (px). */
type Point = { x: number; y: number };

/**
 * The aim arrow: from the attacker's card (or the dragged event card parked at the board centre) to
 * the pointer, or to the legal target it is over.
 */
type Aim = { from: Point; to: Point; locked: boolean };

@Component({
  imports: [
    RouterLink,
    NgTemplateOutlet,
    Card,
    ActiveEventsList,
    AimArrow,
    BoardOverlay,
    Rematch,
    BoardSkeleton,
    BoardSlot,
    DamageFloats,
    FxDirective,
    FxLayer,
    DragGhost,
    DropZone,
    GraveyardList,
    HandSlot,
    HoverCard,
    LiftedCard,
    OpponentHand,
    Resign,
    SideCards,
    StatusPanel,
    TurnTimer,
    ZoneSide,
    LanguageSwitch,
    Notice,
    TalkingHead,
  ],
  selector: 'app-match-table',
  styleUrl: './match-table.css',
  templateUrl: './match-table.html',
  // One FX engine per table: its cues, floats and timers live and die with the table.
  providers: [FxPlayer],
  // The hover card is fixed to the viewport: it would drift from its card on scroll or resize.
  host: {
    '(scroll)': 'hidePreview()',
    '(pointerdown)': 'onTablePointerDown($event)',
    '(window:resize)': 'onResize()',
    '[style.--ui-scale]': 'uiScale()',
  },
})
export class MatchTable {
  protected readonly user = inject(AuthService).user;
  private readonly gameService = inject(GameService);
  private readonly transport = inject(MatchTransport);
  private readonly router = inject(Router);
  private readonly languageService = inject(LanguageService);
  /** Plays the actions of moves: attacks, and the FX of each replay step. */
  protected readonly fx = inject(FxPlayer);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly tutorialProgress = inject(TutorialProgress);

  protected readonly texts = this.languageService.texts;
  /**
   * How much the board grows past its design size (`--ui-scale`, zoom of the board regions):
   * 1 up to 1600×900, then uniformly with the viewport, so a big screen shows the same board larger.
   */
  protected readonly uiScale = signal(boardScale());
  protected readonly rematchPanel = viewChild(Rematch);
  protected readonly match = signal<MatchView | null>(null);
  /** True while a move request is in flight — every move button is disabled then. */
  protected readonly pending = signal(false);
  /** True while the computer's moves are played back — every move button is disabled then. */
  protected readonly replaying = signal(false);
  /** The player's character chosen to attack; targets are offered only while one is selected. */
  protected readonly selectedAttacker = signal<number | null>(null);
  /**
   * The event card waiting for its target; event targets are offered only while one is selected.
   * Never set together with `selectedAttacker`.
   */
  protected readonly selectedEvent = signal<number | null>(null);
  /** A key, not text — the message is taken from the dictionary at render time. */
  protected readonly error = signal<MatchTableError | null>(null);
  protected readonly errorText = computed(() => {
    switch (this.error()) {
      case 'loadMatch':
        return this.texts().matchTable.loadFailed;
      case 'moveRejected':
        return this.texts().matchTable.moveRejected;
      case 'moveFailed':
        return this.texts().matchTable.moveFailed;
      default:
        return null;
    }
  });

  protected readonly finished = computed(() => this.match()?.status === 'FINISHED');
  /**
   * An established match connection is lost and being restored: never before the first CONNECT
   * succeeded, nor while a first attempt is refused (see `MatchConnection`).
   */
  protected readonly connectionLost = computed(() => this.transport.connection() === 'down');
  /**
   * The graveyard overlay opened from a status panel, or the active events overlay opened from a
   * zone's event stack; `null` when none is. It stacks above the game-over overlay, which renders
   * whenever `result` is set.
   */
  protected readonly openOverlay = signal<BoardOverlayKind | null>(null);
  /** The computer is moving (its turn, or its moves being played back): the player zone dims. */
  protected readonly opponentTurn = computed(() => {
    const match = this.match();
    return (
      this.replaying() ||
      (match !== null && match.status === 'IN_PROGRESS' && match.turn.active === 'OPPONENT')
    );
  });
  /** A match between two players (else against the computer). */
  protected readonly pvp = computed(() => this.match()?.mode === 'PVP');
  /** The other player's turn in a match between two players: they move, the player waits. */
  protected readonly waitingForOpponent = computed(() => {
    const match = this.match();
    return (
      match !== null &&
      match.mode === 'PVP' &&
      match.status === 'IN_PROGRESS' &&
      match.turn.active === 'OPPONENT'
    );
  });
  /**
   * The game-over overlay's reason; a resign or an abandonment is told as the backend's log tells
   * it (who won and why).
   */
  protected readonly resultReason = computed(() => {
    const result = this.match()?.result;
    if (result === null || result === undefined) {
      return null;
    }
    const t = this.texts().matchTable;
    const won = result.winner === 'PLAYER';
    switch (result.reason) {
      case 'RESIGNED':
        return t.resigned(won);
      case 'ABANDONED':
        return t.abandoned(won, ABANDON_AFTER_TIMEOUTS);
      default:
        return t.reason[result.reason];
    }
  });
  /** The player may act: the match is running and it is the player's turn. */
  protected readonly myTurn = computed(() => {
    const match = this.match();
    return match !== null && match.status === 'IN_PROGRESS' && match.turn.active === 'PLAYER';
  });
  /** The tutorial's current step while its script runs (from the server); `null` otherwise. */
  private readonly tutorial = computed(() => {
    const match = this.match();
    return match?.mode === 'TUTORIAL' ? match.tutorial : null;
  });
  /** The current tutorial step allows only its own moves: End turn waits for an end-turn step. */
  protected readonly endTurnBlocked = computed(() => {
    const tutorial = this.tutorial();
    return tutorial !== null && !tutorial.endTurnAllowed;
  });
  /** The match whose farewell bubble the player dismissed ("Got it"). */
  private readonly farewellDismissed = signal<string | null>(null);
  /**
   * The mentor's bubble for the current tutorial step: only while the player can act (their turn,
   * nothing in flight or playing back), so it never talks over a replay. The farewell stays until
   * dismissed; the server drops the step after the next end of turn anyway.
   */
  protected readonly tutorialStep = computed(() => {
    const tutorial = this.tutorial();
    if (tutorial === null || !this.myTurn() || this.busy()) {
      return null;
    }
    const farewell = tutorial.step === 'FAREWELL';
    if (farewell && this.farewellDismissed() === this.match()?.matchId) {
      return null;
    }
    const t = this.texts().tutorial;
    // A step id this build does not know (a newer server) gets no bubble.
    const steps: Partial<Messages['tutorial']['steps']> = t.steps;
    const line = steps[tutorial.step];
    if (line === undefined) {
      return null;
    }
    const round = tutorial.params['round'];
    return {
      heading: t.coachHeading(typeof round === 'number' ? round : undefined),
      text: line(tutorial.params),
      farewell,
    };
  });
  /**
   * The elements the shown step talks about, for the `.tutorial-highlight` class bindings: hand
   * cards and board characters by instance id, and the fixed elements by kind. Empty while no
   * bubble shows.
   */
  protected readonly highlights = computed(() => {
    const hand = new Set<number>();
    const characters = new Set<number>();
    const kinds = new Set<HighlightView['kind']>();
    const tutorial = this.tutorialStep() === null ? null : this.tutorial();
    for (const highlight of tutorial?.highlights ?? []) {
      if (highlight.kind === 'HAND_CARD' && highlight.instanceId !== null) {
        hand.add(highlight.instanceId);
      } else if (highlight.kind === 'CHARACTER' && highlight.instanceId !== null) {
        characters.add(highlight.instanceId);
      } else {
        kinds.add(highlight.kind);
      }
    }
    return { hand, characters, kinds };
  });
  /** The reason of the playback step currently shown, as sent by the backend. */
  private readonly replayReason = signal<string | null>(null);
  /**
   * The computer's reason for the move shown in the current playback step. Taken from the step,
   * not from the log: the first step's log still ends with the previous turn's reasons.
   */
  protected readonly moveReason = computed(() => (this.replaying() ? this.replayReason() : null));
  /**
   * Seconds left in the current turn, counted from `turn.timeLimitSeconds` once playback ends: the
   * player's turn, or in PvP also the other player's; null when no countdown runs.
   */
  protected readonly secondsLeft = signal<number | null>(null);
  /** The countdown bar's full length: the turn limit plus the card-play bonus granted so far. */
  protected readonly countdownLimit = signal(0);
  protected readonly urgent = computed(() => {
    const seconds = this.secondsLeft();
    return seconds !== null && seconds <= URGENT_SECONDS;
  });
  /**
   * The card dragged with the pointer (past the threshold): a hand card, whose ghost follows
   * `dragPoint` held at `dragGrab`, or an own character aiming an attack. A drag is a shortcut for
   * the card's click (see `onCardPointerDown`).
   */
  private readonly drag = signal<{ zone: DragZone; instanceId: number } | null>(null);
  protected readonly dragPoint = signal({ x: 0, y: 0, tilt: 0 });
  protected readonly dragGrab = signal({ x: 0, y: 0 });
  /** The player's zone on screen while a card is dragged, and whether the pointer is over it. */
  private readonly dropZoneRect = signal<HoverAnchor | null>(null);
  protected readonly dragOverZone = signal(false);
  /** The dragged hand card while it can still be played; `null` ends the drag's ghost. */
  protected readonly dragged = computed(() => {
    const drag = this.drag();
    const item =
      drag?.zone === 'HAND'
        ? this.hand().find((c) => c.item.instanceId === drag.instanceId)
        : undefined;
    return item !== undefined && item.action === 'play' ? item : null;
  });
  /** The character dragged to attack while it can still attack; `null` ends the drag. */
  protected readonly draggedAttacker = computed(() => {
    const drag = this.drag();
    const item =
      drag?.zone === 'PLAYER'
        ? this.playerBoard().find((c) => c.item.instanceId === drag.instanceId)
        : undefined;
    return item !== undefined && isAttackerAction(item.action) ? item.item.instanceId : null;
  });
  /**
   * The dragged hand card that needs a target: it does not follow the pointer but parks at the
   * board centre (as the lifted card) and aims the arrow from there.
   */
  protected readonly draggedEvent = computed(() => {
    const dragged = this.dragged();
    return dragged?.item.requiresTarget ? dragged : null;
  });
  /** The dragged hand card that follows the pointer as a ghost: one that needs no target. */
  protected readonly ghost = computed(() => {
    const dragged = this.dragged();
    return dragged?.item.requiresTarget === false ? dragged : null;
  });
  /** Where a dragged card that needs no target can be dropped: the player's zone. */
  protected readonly dropZone = computed(() =>
    this.ghost() !== null ? this.dropZoneRect() : null,
  );
  /**
   * The attacker whose targets are offered: the dragged one, else the selected one. Dragging
   * selects nothing, so a cancelled drag leaves the selection as it was.
   */
  private readonly aimedAttacker = computed(
    () => this.draggedAttacker() ?? this.selectedAttacker(),
  );
  /** The legal attack targets of the aimed attacker, as sent by the backend. */
  private readonly attackTargets = computed(() => this.attackTargetsOf(this.aimedAttacker()));
  /**
   * The event card whose targets are offered: the dragged targeted event, else the selected one.
   * Dragging selects nothing, so a cancelled drag leaves target mode as it was.
   */
  private readonly aimedEvent = computed(() => {
    const drag = this.drag();
    const dragged =
      drag?.zone === 'HAND'
        ? this.match()?.player.hand.find((c) => c.instanceId === drag.instanceId)
        : undefined;
    return dragged?.requiresTarget ? dragged.instanceId : this.selectedEvent();
  });
  /**
   * The aim arrow from the attacker to the pointer, while an attacker is dragged or selected and
   * the pointer has moved; hidden while busy.
   */
  private readonly aim = signal<Aim | null>(null);
  protected readonly shownAim = computed(() => (this.busy() ? null : this.aim()));
  /** The legal targets of the aimed event card, as sent by the backend. */
  private readonly eventTargets = computed(() => {
    const eventId = this.aimedEvent();
    return this.match()?.player.hand.find((c) => c.instanceId === eventId)?.targets ?? [];
  });

  /** The player is aiming: an attacker or a targeted event is selected. */
  protected readonly targeting = computed(
    () => this.selectedAttacker() !== null || this.selectedEvent() !== null,
  );
  /** The pointer is over a legal target; the lifted card fades so the target stays visible. */
  protected readonly targetingHover = signal(false);
  /** The card hovered or focused for the hover card. */
  protected readonly previewed = signal<PreviewRef | null>(null);
  /**
   * Hand cards drawn since the previous view (instanceId → order among them), animated in from the
   * deck. Every hand card the player has seen in this match is in `seenHand`.
   */
  protected readonly drawn = signal<ReadonlyMap<number, number>>(new Map());
  private readonly seenHand = new Set<number>();
  private seenMatchId: string | null = null;

  protected readonly hand = computed(() =>
    (this.match()?.player.hand ?? []).map((card) =>
      this.cardItem('HAND', card, handProps(card, this.texts())),
    ),
  );
  protected readonly playerBoard = computed(() => this.boardItems('PLAYER'));
  protected readonly opponentBoard = computed(() => this.boardItems('OPPONENT'));
  protected readonly playerEmptySlots = computed(() =>
    emptySlots(this.match()?.player.board.length ?? 0),
  );
  protected readonly opponentEmptySlots = computed(() =>
    emptySlots(this.match()?.opponent.board.length ?? 0),
  );
  /** The accessible name of the opponent panel's target button; `null` while it is no target. */
  protected readonly opponentTargetLabel = computed(() => {
    const t = this.texts().matchTable;
    if (this.finished()) {
      return null;
    }
    if (this.aimedEvent() !== null) {
      return this.canTargetEvent(null, 'OPPONENT') ? t.targetCard(t.opponentZone) : null;
    }
    return this.aimedAttacker() !== null && this.canAttackTarget(null)
      ? t.attackCard(t.opponentZone)
      : null;
  });
  /** The accessible name of the player panel's target button; `null` while it is no target. */
  protected readonly playerTargetLabel = computed(() => {
    const t = this.texts().matchTable;
    return !this.finished() && this.aimedEvent() !== null && this.canTargetEvent(null, 'PLAYER')
      ? t.targetCard(t.playerZone)
      : null;
  });
  /** The selected attacker or targeted event card. */
  private readonly selectionProps = computed<CardProps | null>(() => {
    const match = this.match();
    if (match === null) {
      return null;
    }
    const attacker = match.player.board.find((c) => c.instanceId === this.selectedAttacker());
    if (attacker !== undefined) {
      return boardProps(attacker, this.texts());
    }
    const event = match.player.hand.find((c) => c.instanceId === this.selectedEvent());
    return event === undefined ? null : handProps(event, this.texts());
  });
  /**
   * The card lifted into the board centre while aiming: a dragged targeted event (the aim arrow
   * starts at it), else the selected card; hidden while busy and while the aim arrow of an attacker
   * already shows the attack, so the two never cross.
   */
  protected readonly liftedProps = computed(() => {
    if (this.busy()) {
      return null;
    }
    const dragged = this.draggedEvent();
    if (dragged !== null) {
      return dragged.props;
    }
    return this.shownAim() !== null ? null : this.selectionProps();
  });

  /** Where the lifted card starts its flight, relative to the board centre (screen px). */
  protected readonly liftFrom = signal({ x: 0, y: 0 });

  /** Changes with the selection (or the dragged event), so switching cards replays the fly-in. */
  protected readonly liftKey = computed(
    () =>
      `${this.draggedEvent()?.item.instanceId ?? ''}|` +
      `${this.selectedAttacker() ?? ''}:${this.selectedEvent() ?? ''}`,
  );
  /**
   * The enlarged card for the hovered/focused card: its props, where it opens (below the
   * opponent's cards, above the player's) and a key that changes with the card, so a swap replays
   * the grow-in. Hidden while busy and when the card is gone from the view.
   */
  protected readonly hoverCard = computed(() => {
    const match = this.match();
    const ref = this.previewed();
    if (match === null || ref === null || this.busy() || this.drag() !== null) {
      return null;
    }
    const id = ref.instanceId;
    const texts = this.texts();
    let props: CardProps | null = null;
    if (ref.zone === 'HAND') {
      const card = match.player.hand.find((c) => c.instanceId === id);
      props = card ? handProps(card, texts) : null;
    } else {
      const side = ref.zone === 'PLAYER' ? match.player : match.opponent;
      const character = side.board.find((c) => c.instanceId === id);
      props = character ? boardProps(character, texts) : null;
    }
    if (props === null) {
      return null;
    }
    const placement: HoverPlacement = ref.zone === 'OPPONENT' ? 'below' : 'above';
    return { key: `${ref.zone}:${id}`, props, anchor: ref.anchor, placement };
  });

  /** The move sent and not answered yet; `pending` is true while it is set. */
  private pendingMove: PendingMove | null = null;
  /**
   * A resync was asked for and its view has not arrived yet: that view replaces the table at once,
   * like a reload. Cleared when a playback starts (the resync is redone after it, see `show`).
   */
  private awaitingResync = false;
  /**
   * Views no move of this table asked for that arrived while it was busy: shown in order once it
   * is idle, so they never cut a playback or a move's FX. A resync drops them (it is newer).
   */
  private readonly queuedViews: MatchView[] = [];
  /**
   * The highest server entry version shown for a match (a replay's steps are intermediate states,
   * so it is never read from the board). A view of that match strictly older than it is ignored,
   * whatever its source; a view of another match starts afresh.
   */
  private accepted: { matchId: string; version: number } | null = null;
  private replayTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * A resync in flight when a playback started is redone once playback ends (a playback cut short
   * owes it no more, see `stopReplay`).
   */
  private resyncAfterReplay = false;
  /**
   * A language change during playback refetches the table once playback ends, or once a view cuts
   * it short: that view was rendered before the change (see `show`).
   */
  private languageReloadOwed = false;
  private countdownTimer: ReturnType<typeof setInterval> | null = null;
  /** The match and turn the countdown runs for; a response for the same turn keeps it running. */
  private countdownTurn: string | null = null;
  /** Whose turn the countdown runs for; only the player's own turn is ended at zero. */
  private countdownSide: Side | null = null;
  /** The card-play bonus of the countdown turn already added to the countdown (s). */
  private countdownBonus = 0;
  /** The countdown hit zero while a request was in flight; the turn is ended once it settles. */
  private endTurnWhenIdle = false;
  /** The card pressed with the pointer; document listeners run only while it is set. */
  private press: DragPress | null = null;
  /** The click that follows a drag's release is the drag itself, not a second action. */
  private swallowClick = false;
  private tiltTimer: ReturnType<typeof setTimeout> | null = null;
  /** The latest pointer move waiting for the next animation frame (see queueMove). */
  private queuedMove: { event: PointerEvent; apply: (event: PointerEvent) => void } | null = null;
  private moveFrame: number | null = null;
  /** The pointer is followed for the aim arrow while an attacker is selected by click. */
  private aimTracking = false;
  /** The battle log container; it follows the newest entry unless the player scrolled away. */
  private readonly logBox = viewChild<ElementRef<HTMLElement>>('logBox');
  private logPinned = true;
  private logLastTop = 0;

  constructor() {
    this.fx.attach(this.host.nativeElement, () => this.uiScale());
    this.transport.views.pipe(takeUntilDestroyed()).subscribe((push) => this.onView(push));
    this.transport.errors.pipe(takeUntilDestroyed()).subscribe((error) => this.onError(error));
    // The first run is the entry (the start response handed over by new-match, or GET /current);
    // each later run follows a language change.
    let entry = true;
    effect(() => {
      this.languageService.language();
      untracked(() => {
        const started = entry ? this.gameService.takeStartedMatch() : null;
        entry = false;
        if (started !== null) {
          this.show(started);
        } else if (this.replaying()) {
          this.languageReloadOwed = true;
        } else {
          this.loadMatch();
        }
      });
    });
    // A reconnect (down → up): a move failed by the drop may have been applied, and the resync
    // that follows the reconnect shows the board as it is, so its "moveFailed" no longer holds.
    // Other errors are not about the connection and stay.
    let connection = this.transport.connection();
    effect(() => {
      const previous = connection;
      connection = this.transport.connection();
      if (previous === 'down' && connection === 'up' && untracked(this.error) === 'moveFailed') {
        untracked(() => this.error.set(null));
      }
    });
    // The player has seen the tutorial through once its farewell step shows: no more lobby prompt.
    effect(() => {
      const match = this.match();
      if (match?.mode === 'TUTORIAL' && match.tutorial?.step === 'FAREWELL') {
        untracked(() => this.tutorialProgress.markDone());
      }
    });
    // A target button removed while hovered never fires mouseleave: reset once aiming ends.
    effect(() => {
      if (!this.targeting()) {
        untracked(() => this.targetingHover.set(false));
      }
    });
    // The dragged card lost its action (a move in flight, playback, time up, match over).
    effect(() => {
      if (this.drag() !== null && this.dragged() === null && this.draggedAttacker() === null) {
        untracked(() => this.cancelDrag());
      }
    });
    // A click-selected attacker aims at the pointer: follow it only while the selection lasts.
    effect(() => {
      const follow = this.selectedAttacker() !== null && !this.busy();
      untracked(() => this.trackAim(follow));
    });
    // New log entries: show the newest one, unless the player scrolled back through the log.
    afterRenderEffect(() => {
      const log = this.match()?.log;
      const box = this.logBox()?.nativeElement;
      if (log !== undefined && box !== undefined) {
        untracked(() => this.followLog(box));
      }
    });
    inject(DestroyRef).onDestroy(() => {
      this.endPress();
      this.trackAim(false);
      this.fx.cancel();
      this.stopReplay();
      this.stopCountdown();
      this.forgetPendingMove();
    });
  }

  /** Legality comes from the backend; the SPA does not repeat the rules. */
  protected canPlay(card: HandCard): boolean {
    return !this.busy() && card.playable;
  }

  /** A card that needs a target enters target mode; any other card is played at once. */
  protected play(card: HandCard): void {
    if (card.requiresTarget) {
      this.selectedAttacker.set(null);
      this.selectedEvent.set(card.instanceId);
      return;
    }
    this.sendPlay(card.instanceId, null);
  }

  /** `instanceId === null` targets the player of `side`. */
  protected canTargetEvent(instanceId: number | null, side: Side): boolean {
    return this.eventTargets().some((target) => sameTarget(target, instanceId, side));
  }

  protected chooseTarget(instanceId: number | null, side: Side): void {
    const eventId = this.selectedEvent();
    if (eventId === null) {
      return;
    }
    this.playOn(eventId, instanceId, side);
  }

  /**
   * Plays the event on a character (`instanceId`) or on the player of `side`. `fromCentre`: the
   * card is already at the board centre (dragged there), so its reveal starts there.
   */
  private playOn(eventId: number, instanceId: number | null, side: Side, fromCentre = false): void {
    const target: Target =
      instanceId === null ? { kind: 'PLAYER', side } : { kind: 'CHARACTER', instanceId };
    this.sendPlay(eventId, target, fromCentre);
  }

  protected cancelTarget(): void {
    this.selectedEvent.set(null);
  }

  /** `targetId === null` is the opponent player. */
  protected canAttackTarget(targetId: number | null): boolean {
    return this.attackTargets().some((target) => sameTarget(target, targetId, 'OPPONENT'));
  }

  protected selectAttacker(character: BoardCharacter): void {
    this.selectedEvent.set(null);
    this.selectedAttacker.set(character.instanceId);
  }

  protected cancelAttack(): void {
    this.selectedAttacker.set(null);
  }

  /**
   * While aiming, a press on anything that is not a live control (an illegal target, whose button
   * is disabled, an empty slot, the board itself) drops the selected attacker or event. Legal
   * targets, the cancel button and other enabled controls keep their own click. `pointerdown`
   * because a disabled button swallows the click but still lets the press reach the table.
   */
  protected onTablePointerDown(event: PointerEvent): void {
    if (!this.targeting() || this.busy() || event.button !== 0 || this.press !== null) {
      return;
    }
    const target = event.target;
    if (target instanceof Element && target.closest('button:enabled, a[href]') !== null) {
      return;
    }
    this.cancelAttack();
    this.cancelTarget();
  }

  /**
   * `targetId === null` attacks the opponent player; the attacker is the selected one. The
   * response's `ATTACK` action plays the animation, measured on the board as it is now (the
   * attacker may not survive the attack).
   */
  protected attack(targetId: number | null, attackerId = this.selectedAttacker()): void {
    const match = this.match();
    if (match === null || attackerId === null) {
      return;
    }
    const rects = new Map<string, DOMRect>();
    const attackerRect = this.fx.rect('PLAYER', attackerId);
    const targetRect = this.fx.rect('OPPONENT', targetId);
    if (attackerRect !== null) {
      rects.set(fxKey('PLAYER', attackerId), attackerRect);
    }
    if (targetRect !== null) {
      rects.set(fxKey('OPPONENT', targetId), targetRect);
    }
    this.move(
      {
        kind: 'attack',
        matchId: match.matchId,
        turn: match.turn.number,
        attackerId,
        targetId,
      },
      rects,
    );
  }

  /** The FX cue of a board item or of a status panel (`instanceId === null`). */
  protected fxCue(side: Side, instanceId: number | null): FxCue | null {
    return this.fx.cue(side, instanceId);
  }

  /** A character leaves the board: it fades out, once the impact that defeated it has landed. */
  protected leaveCharacter(event: AnimationCallbackEvent): void {
    leaveBoard(event.target, event.animationComplete, this.fx.impactMs());
  }

  /**
   * The card is the action: one click plays a hand card, selects or cancels an attacker, attacks an
   * opponent character or targets a character with the selected event (see `cardAction`).
   */
  protected onCardClick(zone: CardZone, item: HandCard | BoardCharacter, event?: Event): void {
    if (this.swallowClick) {
      this.swallowClick = false;
      return;
    }
    const action = this.cardAction(zone, item);
    if (action === 'select' || action === 'play') {
      this.recordLiftOrigin(event?.currentTarget);
    }
    switch (action) {
      case 'play':
        this.play(item as HandCard);
        break;
      case 'cancelEvent':
        this.cancelTarget();
        break;
      case 'select':
        this.selectAttacker(item as BoardCharacter);
        // A pointer click aims from where it is (`detail` 0 is a keyboard click: the lifted card).
        if (event instanceof MouseEvent && event.detail > 0) {
          this.aimAt(item.instanceId, event.clientX, event.clientY);
        }
        break;
      case 'cancelAttack':
        this.cancelAttack();
        break;
      case 'attack':
        this.attack(item.instanceId);
        break;
      case 'target':
        this.chooseTarget(item.instanceId, zone === 'OPPONENT' ? 'OPPONENT' : 'PLAYER');
        break;
    }
  }

  /**
   * Offset (screen px) from the turn bar centre to the clicked card, so the lifted card
   * flies in from its slot instead of popping up in the middle.
   */
  private recordLiftOrigin(source?: EventTarget | null): void {
    if (!(source instanceof HTMLElement)) {
      this.liftFrom.set({ x: 0, y: 0 });
      return;
    }
    const bar = source.closest('main')?.querySelector('.turn-bar');
    if (!bar) {
      this.liftFrom.set({ x: 0, y: 0 });
      return;
    }
    const from = source.getBoundingClientRect();
    const to = bar.getBoundingClientRect();
    this.liftFrom.set({
      x: from.left + from.width / 2 - (to.left + to.width / 2),
      y: from.top + from.height / 2 - (to.top + to.height / 2),
    });
  }

  /** A click on the opponent panel: the attack or event target is the opponent player. */
  protected targetOpponent(): void {
    if (this.selectedEvent() !== null) {
      this.chooseTarget(null, 'OPPONENT');
    } else {
      this.attack(null);
    }
  }

  protected targetPlayer(): void {
    this.chooseTarget(null, 'PLAYER');
  }

  /**
   * Cursor of a hand or own board card button: cards that can be dragged can be grabbed; a dragged
   * attacker aims (`null` keeps the CSS one).
   */
  protected cardCursor(zone: DragZone, c: CardItem<HandCard | BoardCharacter>): string | null {
    if (!this.canDrag(zone, c.action)) {
      return null;
    }
    if (zone === 'PLAYER') {
      return this.draggedAttacker() === c.item.instanceId ? 'var(--cursor-target)' : 'grab';
    }
    if (this.draggedEvent()?.item.instanceId === c.item.instanceId) {
      return 'var(--cursor-target)';
    }
    return this.dragged()?.item.instanceId === c.item.instanceId ? 'grabbing' : 'grab';
  }

  /** A hand card is dragged to be played, an own character to attack. */
  protected canDrag(zone: DragZone, action: CardAction | null): boolean {
    return zone === 'HAND' ? action === 'play' : isAttackerAction(action);
  }

  /**
   * A primary-button (or touch) press on a hand card the player can play, or on an own character
   * that can attack, arms a drag. Below `DRAG_THRESHOLD_PX` of travel it stays a click; past it a
   * hand card follows the pointer (a targeted event parks at the board centre and aims the arrow),
   * an attacker aims the arrow, and the release drops it (see
   * `dropCard` / `dropAttack`). Click and keyboard flows are untouched.
   */
  protected onCardPointerDown(
    zone: DragZone,
    item: HandCard | BoardCharacter,
    event: PointerEvent,
  ): void {
    if (
      this.press !== null ||
      event.button !== 0 ||
      !event.isPrimary ||
      !this.canDrag(zone, this.cardAction(zone, item)) ||
      !(event.currentTarget instanceof HTMLElement)
    ) {
      return;
    }
    const source = event.currentTarget;
    const rect = source.getBoundingClientRect();
    this.press = {
      zone,
      instanceId: item.instanceId,
      pointerId: event.pointerId,
      source,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      grab: { x: event.clientX - rect.left, y: event.clientY - rect.top },
      state: 'pressed',
    };
    const doc = this.host.nativeElement.ownerDocument;
    doc.addEventListener('pointermove', this.onPointerMove);
    doc.addEventListener('pointerup', this.onPointerUp);
    doc.addEventListener('pointercancel', this.onPointerCancel);
    doc.addEventListener('keydown', this.onDragKey);
    // Card art is a native image drag (which would cancel the pointer); text must not get selected.
    doc.addEventListener('dragstart', preventDefault);
    doc.addEventListener('selectstart', preventDefault);
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    const press = this.press;
    if (press === null || event.pointerId !== press.pointerId || press.state === 'cancelled') {
      return;
    }
    if (press.state === 'pressed') {
      const travel = Math.hypot(event.clientX - press.startX, event.clientY - press.startY);
      if (travel <= DRAG_THRESHOLD_PX) {
        return;
      }
      this.startDrag(press);
    }
    this.queueMove(event, this.applyDragMove);
  };

  /** The layout-reading part of a drag move, run at most once per animation frame. */
  private readonly applyDragMove = (event: PointerEvent): void => {
    const press = this.press;
    if (press === null || press.state !== 'dragging') {
      return;
    }
    if (press.zone === 'PLAYER') {
      this.aimAt(press.instanceId, event.clientX, event.clientY);
      return;
    }
    const aimed = this.draggedEvent();
    if (aimed !== null) {
      this.aimEventAt(aimed.item, event.clientX, event.clientY);
      return;
    }
    const dx = event.clientX - press.lastX;
    press.lastX = event.clientX;
    const tilt = Math.max(-DRAG_TILT_MAX, Math.min(DRAG_TILT_MAX, dx * DRAG_TILT_PER_PX));
    this.dragPoint.set({ x: event.clientX, y: event.clientY, tilt });
    if (this.tiltTimer !== null) {
      clearTimeout(this.tiltTimer);
    }
    this.tiltTimer = setTimeout(() => {
      this.tiltTimer = null;
      this.dragPoint.update((point) => ({ ...point, tilt: 0 }));
    }, DRAG_TILT_REST_MS);
    const hit = this.elementAt(event.clientX, event.clientY);
    this.dragOverZone.set(hit?.closest('section.zone.player') != null);
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    const press = this.press;
    if (press === null || event.pointerId !== press.pointerId) {
      return;
    }
    const dragging = press.state === 'dragging';
    const card = dragging ? this.dragged()?.item : undefined;
    const attackerId = dragging ? this.draggedAttacker() : null;
    const wasClick = press.state === 'pressed';
    this.endPress();
    if (wasClick) {
      return;
    }
    // The click that follows this release belongs to the drag.
    this.swallowClick = true;
    setTimeout(() => (this.swallowClick = false));
    const hit = this.elementAt(event.clientX, event.clientY);
    if (card !== undefined) {
      this.dropCard(card, press.source, hit);
    } else if (attackerId !== null) {
      this.dropAttack(attackerId, hit);
    }
  };

  private readonly onPointerCancel = (event: PointerEvent): void => {
    if (this.press !== null && event.pointerId === this.press.pointerId) {
      this.endPress();
    }
  };

  private readonly onDragKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && this.press?.state === 'dragging') {
      event.preventDefault();
      this.cancelDrag();
    }
  };

  /**
   * The press travelled past the threshold: a hand card leaves its slot and follows the pointer (a
   * targeted event flies to the board centre instead, the arrow aims from there); an attacker stays
   * in its slot and aims the arrow.
   */
  private startDrag(press: DragPress): void {
    press.state = 'dragging';
    try {
      // Keeps the pointer's events (and its cursor) on the card while it travels over the board.
      press.source.setPointerCapture?.(press.pointerId);
    } catch {
      // Not an active pointer (e.g. a synthetic event); the document listeners still follow it.
    }
    if (press.zone === 'HAND' && this.handCard(press.instanceId)?.requiresTarget) {
      this.recordLiftOrigin(press.source);
    } else if (press.zone === 'HAND') {
      const zone = this.host.nativeElement.querySelector('section.zone.player');
      const rect = zone?.getBoundingClientRect();
      this.dropZoneRect.set(
        rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null,
      );
      this.dragGrab.set(press.grab);
    }
    this.hidePreview();
    this.drag.set({ zone: press.zone, instanceId: press.instanceId });
  }

  /** Ends the drag without a move; the release that follows clicks nothing. */
  private cancelDrag(): void {
    if (this.press !== null) {
      this.press.state = 'cancelled';
    }
    this.clearDrag();
  }

  /**
   * Drops a dragged card on the element under the pointer. A targeted event on one of its legal
   * targets (a character or a status panel) is played on it, revealed from the board centre where
   * it was parked; any card on the player's zone does what its click does (play, or target mode for
   * a targeted event); anywhere else nothing happens.
   */
  private dropCard(card: HandCard, source: HTMLElement, hit: Element | null): void {
    if (hit === null || !this.host.nativeElement.contains(hit)) {
      return;
    }
    if (card.requiresTarget) {
      const target = this.eventTargetAt(card, hit);
      if (target !== null) {
        this.playOn(card.instanceId, target.instanceId, target.side, true);
        return;
      }
    }
    if (hit.closest('section.zone.player') !== null) {
      if (card.requiresTarget) {
        // Already lifted at the centre while dragged: target mode keeps it there.
        this.liftFrom.set({ x: 0, y: 0 });
      } else {
        this.recordLiftOrigin(source);
      }
      this.play(card);
    }
  }

  /** The legal target of the event card `card` under the pointer (`hit`), if any. */
  private eventTargetAt(card: HandCard, hit: Element | null): DropTarget | null {
    if (hit === null || !this.host.nativeElement.contains(hit)) {
      return null;
    }
    const target = dropTarget(hit);
    return target !== null &&
      card.targets.some((t) => sameTarget(t, target.instanceId, target.side))
      ? target
      : null;
  }

  private handCard(instanceId: number): HandCard | undefined {
    return this.match()?.player.hand.find((c) => c.instanceId === instanceId);
  }

  /** Drops a dragged attacker: on a legal attack target it attacks, anywhere else nothing. */
  private dropAttack(attackerId: number, hit: Element | null): void {
    const target = this.attackTargetAt(attackerId, hit);
    if (target !== null) {
      this.attack(target.instanceId, attackerId);
    }
  }

  /** The legal attack target of `attackerId` under the pointer (`hit`), if any. */
  private attackTargetAt(attackerId: number, hit: Element | null): DropTarget | null {
    if (hit === null || !this.host.nativeElement.contains(hit)) {
      return null;
    }
    const target = dropTarget(hit);
    return target !== null &&
      target.side === 'OPPONENT' &&
      this.attackTargetsOf(attackerId).some((t) => sameTarget(t, target.instanceId, 'OPPONENT'))
      ? target
      : null;
  }

  /** The legal attack targets of a player's character, as sent by the backend. */
  private attackTargetsOf(attackerId: number | null): Target[] {
    return this.match()?.player.board.find((c) => c.instanceId === attackerId)?.attackTargets ?? [];
  }

  /**
   * Points the aim arrow from the attacker's card to (x, y), or to the centre of the legal attack
   * target there (the arrow then locks on).
   */
  private aimAt(attackerId: number, x: number, y: number): void {
    const source = this.host.nativeElement.querySelector(
      `.zone.player .character[data-instance-id="${attackerId}"] .card-action`,
    );
    if (source === null) {
      this.aim.set(null);
      return;
    }
    const target = this.attackTargetAt(attackerId, this.elementAt(x, y));
    this.aim.set({
      from: centre(source.getBoundingClientRect()),
      to: target === null ? { x, y } : centre(target.element.getBoundingClientRect()),
      locked: target !== null,
    });
  }

  /**
   * Points the aim arrow from the board centre, where the dragged event card is parked, to (x, y),
   * or to the centre of the card's legal target there (the arrow then locks on).
   */
  private aimEventAt(card: HandCard, x: number, y: number): void {
    const bar = this.host.nativeElement.querySelector('.turn-bar');
    if (bar === null) {
      this.aim.set(null);
      return;
    }
    const target = this.eventTargetAt(card, this.elementAt(x, y));
    this.aim.set({
      from: centre(bar.getBoundingClientRect()),
      to: target === null ? { x, y } : centre(target.element.getBoundingClientRect()),
      locked: target !== null,
    });
  }

  /** The current drag aims the arrow: an attacker, or a hand card that needs a target. */
  private dragAims(): boolean {
    const drag = this.drag();
    if (drag === null) {
      return false;
    }
    return drag.zone === 'PLAYER' || this.handCard(drag.instanceId)?.requiresTarget === true;
  }

  /** Follows the pointer for the arrow of a click-selected attacker (`on`), or stops. */
  private trackAim(on: boolean): void {
    if (on === this.aimTracking) {
      return;
    }
    this.aimTracking = on;
    const doc = this.host.nativeElement.ownerDocument;
    if (on) {
      doc.addEventListener('pointermove', this.onAimMove);
    } else {
      doc.removeEventListener('pointermove', this.onAimMove);
      if (this.press === null) {
        this.cancelMove();
      }
      if (!this.dragAims()) {
        this.aim.set(null);
      }
    }
  }

  private readonly onAimMove = (event: PointerEvent): void => {
    this.queueMove(event, this.applyAimMove);
  };

  private readonly applyAimMove = (event: PointerEvent): void => {
    const attackerId = this.selectedAttacker();
    // A drag aims for itself (see onPointerMove).
    if (this.aimTracking && attackerId !== null && this.press?.state !== 'dragging') {
      this.aimAt(attackerId, event.clientX, event.clientY);
    }
  };

  /**
   * Coalesces pointer moves: only the latest one is applied, once per animation frame, so
   * high-rate pointers don't force several layout reads and signal writes per frame.
   */
  private queueMove(event: PointerEvent, apply: (event: PointerEvent) => void): void {
    this.queuedMove = { event, apply };
    const win = this.host.nativeElement.ownerDocument.defaultView;
    if (typeof win?.requestAnimationFrame !== 'function') {
      this.flushMove();
      return;
    }
    this.moveFrame ??= win.requestAnimationFrame(() => {
      this.moveFrame = null;
      this.flushMove();
    });
  }

  private flushMove(): void {
    const queued = this.queuedMove;
    this.queuedMove = null;
    queued?.apply(queued.event);
  }

  private cancelMove(): void {
    if (this.moveFrame !== null) {
      this.host.nativeElement.ownerDocument.defaultView?.cancelAnimationFrame(this.moveFrame);
      this.moveFrame = null;
    }
    this.queuedMove = null;
  }

  /** The element under a viewport point; the ghost, drop area and arrow are click-through. */
  private elementAt(x: number, y: number): Element | null {
    // Optional: jsdom (specs) has no layout and no elementFromPoint.
    return this.host.nativeElement.ownerDocument.elementFromPoint?.(x, y) ?? null;
  }

  /** Forgets the press: drops the ghost or arrow and the document listeners. */
  private endPress(): void {
    const press = this.press;
    if (press === null) {
      return;
    }
    this.press = null;
    this.cancelMove();
    const doc = this.host.nativeElement.ownerDocument;
    doc.removeEventListener('pointermove', this.onPointerMove);
    doc.removeEventListener('pointerup', this.onPointerUp);
    doc.removeEventListener('pointercancel', this.onPointerCancel);
    doc.removeEventListener('keydown', this.onDragKey);
    doc.removeEventListener('dragstart', preventDefault);
    doc.removeEventListener('selectstart', preventDefault);
    if (press.source.hasPointerCapture?.(press.pointerId)) {
      press.source.releasePointerCapture(press.pointerId);
    }
    this.clearDrag();
  }

  private clearDrag(): void {
    if (this.tiltTimer !== null) {
      clearTimeout(this.tiltTimer);
      this.tiltTimer = null;
    }
    // A click-selected attacker's arrow comes back with the next pointer move.
    if (this.dragAims()) {
      this.aim.set(null);
    }
    this.drag.set(null);
    this.dragOverZone.set(false);
    this.dropZoneRect.set(null);
  }

  /** Called on every log scroll: scrolling up away from the newest entry stops following it. */
  protected onLogScroll(): void {
    const box = this.logBox()?.nativeElement;
    if (box === undefined) {
      return;
    }
    if (box.scrollHeight - box.scrollTop - box.clientHeight <= LOG_STICK_PX) {
      this.logPinned = true;
    } else if (box.scrollTop < this.logLastTop) {
      // Upwards only: the log's own smooth scroll to the newest entry moves down.
      this.logPinned = false;
    }
    this.logLastTop = box.scrollTop;
  }

  /** Scrolls the log (oldest first) to its newest entry at the bottom while it follows them. */
  private followLog(box: HTMLElement): void {
    if (!this.logPinned) {
      return;
    }
    const top = Math.max(0, box.scrollHeight - box.clientHeight);
    const view = box.ownerDocument.defaultView;
    // Optional: jsdom (specs) has no matchMedia and no Element.scrollTo.
    const smooth = view?.matchMedia?.('(prefers-reduced-motion: no-preference)').matches ?? false;
    this.logLastTop = box.scrollTop;
    if (smooth && typeof box.scrollTo === 'function') {
      box.scrollTo({ top, behavior: 'smooth' });
    } else {
      box.scrollTop = top;
      this.logLastTop = box.scrollTop;
    }
  }

  /** `event.currentTarget` is the hovered/focused card's `<li>`; the hover card opens at it. */
  protected showPreview(zone: PreviewRef['zone'], instanceId: number, event: Event): void {
    const rect = (event.currentTarget as Element).getBoundingClientRect();
    const anchor = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    this.previewed.set({ zone, instanceId, anchor });
  }

  protected hidePreview(): void {
    this.previewed.set(null);
  }

  protected onResize(): void {
    this.hidePreview();
    this.uiScale.set(boardScale());
  }

  /** A status panel's graveyard button: opens that side's graveyard, or closes it when open. */
  protected toggleGraveyard(side: Side): void {
    this.toggleOverlay(side === 'PLAYER' ? 'graveyard-player' : 'graveyard-opponent');
  }

  /** A zone's active events stack: opens that side's active events, or closes them when open. */
  protected toggleEvents(side: Side): void {
    this.toggleOverlay(side === 'PLAYER' ? 'events-player' : 'events-opponent');
  }

  private toggleOverlay(kind: BoardOverlayKind): void {
    if (this.openOverlay() === kind) {
      this.closeOverlay();
    } else {
      this.openOverlay.set(kind);
    }
  }

  /** Closes the open overlay and gives focus back to the button that opened it. */
  protected closeOverlay(): void {
    const kind = this.openOverlay();
    if (kind === null) {
      return;
    }
    this.openOverlay.set(null);
    const zone = kind.endsWith('-player') ? 'player' : 'opponent';
    const opener = kind.startsWith('graveyard')
      ? `.status.${zone} .graveyard-open`
      : `.zone.${zone} .events-open`;
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(opener)?.focus(), {
      injector: this.injector,
    });
  }

  /** Fades the lifted card while the pointer is over a legal target. */
  protected hoverTarget(action: CardAction | null, over: boolean): void {
    this.targetingHover.set(over && (action === 'attack' || action === 'target'));
  }

  /** "Got it" on the farewell bubble: hides it for this match. */
  protected dismissFarewell(): void {
    this.farewellDismissed.set(this.match()?.matchId ?? null);
  }

  /** Exit to the lobby (the link navigates): leaving a tutorial counts as done with it. */
  protected exit(): void {
    if (this.match()?.mode === 'TUTORIAL') {
      this.tutorialProgress.markDone();
    }
  }

  protected endTurn(): void {
    const match = this.match();
    if (match === null) {
      return;
    }
    this.move({ kind: 'end-turn', matchId: match.matchId, turn: match.turn.number });
  }

  /**
   * Gives up the match (confirmed in `app-resign`), on either side's turn: it is sent even during a
   * playback or the FX of a move (its answer, the finished match, cuts them), but not while another
   * move is in flight.
   */
  protected resign(): void {
    const match = this.match();
    if (match === null || match.status !== 'IN_PROGRESS') {
      return;
    }
    if (match.mode === 'TUTORIAL') {
      // Giving up the tutorial counts as done with it: the lobby stops prompting.
      this.tutorialProgress.markDone();
    }
    this.clearSelection();
    this.move({ kind: 'resign', matchId: match.matchId }, undefined, true);
  }

  /**
   * Plays a hand card. Its slot is measured before the request (which takes the card out of the
   * hand): the reveal of the response's `PLAY` action flies from there — or, `fromCentre`, starts at
   * the board centre (the turn bar), where the dragged card was parked.
   */
  private sendPlay(instanceId: number, target: Target | null, fromCentre = false): void {
    const match = this.match();
    if (match === null) {
      return;
    }
    const rects = new Map<string, DOMRect>();
    const slot = this.host.nativeElement.querySelector(
      fromCentre ? '.turn-bar' : `.hand > li[data-instance-id="${instanceId}"]`,
    );
    if (slot !== null) {
      rects.set(fxHandKey(instanceId), slot.getBoundingClientRect());
    }
    this.move(
      { kind: 'play', matchId: match.matchId, turn: match.turn.number, instanceId, target },
      rects,
    );
  }

  /** The legal action of a click on the card in this state; legality comes from the backend. */
  private cardAction(zone: CardZone, item: HandCard | BoardCharacter): CardAction | null {
    if (this.finished()) {
      return null;
    }
    if (zone === 'HAND') {
      const card = item as HandCard;
      if (!this.canPlay(card)) {
        return null;
      }
      return this.selectedEvent() === card.instanceId ? 'cancelEvent' : 'play';
    }
    if (this.aimedEvent() !== null) {
      return this.canTargetEvent(item.instanceId, zone) ? 'target' : null;
    }
    if (zone === 'OPPONENT') {
      return this.aimedAttacker() !== null && this.canAttackTarget(item.instanceId)
        ? 'attack'
        : null;
    }
    if (this.selectedAttacker() === item.instanceId) {
      return 'cancelAttack';
    }
    return (item as BoardCharacter).canAttack && this.myTurn() ? 'select' : null;
  }

  private cardItem<T extends HandCard | BoardCharacter>(
    zone: CardZone,
    item: T,
    props: CardProps,
  ): CardItem<T> {
    const action = this.cardAction(zone, item);
    const t = this.texts().matchTable;
    // Effective keywords: a Guard granted by an event counts, a removed one does not.
    const guard = zone !== 'HAND' && (item as BoardCharacter).keywords.includes('GUARD');
    const name = guard ? t.guardedName(item.name, t.keyword.GUARD) : item.name;
    let label: string;
    switch (action) {
      case 'play':
      case 'cancelEvent':
        label = t.playCard(name);
        break;
      case 'select':
      case 'cancelAttack':
        label = t.selectAttacker(name);
        break;
      case 'attack':
        label = t.attackCard(name);
        break;
      case 'target':
        label = t.targetCard(name);
        break;
      default:
        label = name;
    }
    return { item, props, action, label, guard };
  }

  private boardItems(side: Side): CardItem<BoardCharacter>[] {
    const match = this.match();
    if (match === null) {
      return [];
    }
    const board = side === 'PLAYER' ? match.player.board : match.opponent.board;
    const texts = this.texts();
    return board.map((character) => this.cardItem(side, character, boardProps(character, texts)));
  }

  /**
   * A move request is in flight, the computer's moves are being played back or the FX of the
   * player's own move are running.
   */
  protected busy(): boolean {
    return this.pending() || this.replaying() || this.fx.playing();
  }

  /**
   * Sends a move; its answer is the view (or error) carrying the returned `requestId` (see
   * `onView`/`onError`). `rects`: where the move's FX elements were on screen before it was sent.
   * `anyTime`: the move does not wait for a playback or FX to end (a resign), only for a move in
   * flight.
   */
  private move(move: MatchMoveRequest, rects?: FxRects, anyTime = false): void {
    // Guards a second click that lands before the disabled state is rendered.
    if (anyTime ? this.pending() : this.busy()) {
      return;
    }
    this.error.set(null);
    this.pending.set(true);
    const requestId = this.transport.send(move);
    this.pendingMove = {
      requestId,
      rects,
      timer: setTimeout(() => this.moveTimedOut(requestId), MOVE_TIMEOUT_MS),
    };
  }

  /**
   * A view from the transport. The answer to the move in flight is shown with that move's FX. A
   * resync's view replaces the table at once. Any other view (e.g. an answer that came after its
   * move timed out) waits until the table is idle, so it never cuts a playback or FX. A view older
   * than one already shown is ignored; the answer to the move in flight still settles the move.
   */
  private onView({ requestId, view }: MatchPush): void {
    const pending = this.pendingMove;
    if (pending !== null && requestId === pending.requestId) {
      this.forgetPendingMove();
      this.clearSelection();
      if (!this.isStale(view)) {
        this.show(view, pending.rects);
      }
      this.pending.set(false);
      this.whenIdle();
    } else if (this.isStale(view)) {
      if (requestId === null && this.awaitingResync) {
        // The resync's answer, older than a view shown meanwhile (e.g. a move's answer): the
        // board is already newer, so the resync is over.
        this.awaitingResync = false;
        this.error.set(null);
      }
    } else if (requestId === null && this.awaitingResync) {
      this.awaitingResync = false;
      this.show(view);
      this.error.set(null);
    } else if (this.busy()) {
      this.queuedViews.push(view);
    } else {
      this.showIfChanged(view);
    }
  }

  /**
   * Shows a view nobody asked for unless it repeats the table as shown (e.g. the resync after the
   * socket connects): showing the same state again would cut the hand's fly-in. A repeat still
   * counts as seen, so a view older than it is ignored.
   */
  protected showIfChanged(view: MatchView): void {
    // A newer version alone (e.g. a pending replay cleared) changes nothing on the table.
    const shown = this.match();
    const same =
      shown !== null &&
      JSON.stringify({ ...view, version: shown.version }) === JSON.stringify(shown);
    if (same) {
      this.accept(view);
    } else {
      this.show(view);
    }
  }

  /** The view is of the match shown and strictly older than a view of it already shown. */
  private isStale(view: MatchView): boolean {
    const accepted = this.accepted;
    return (
      accepted !== null && view.matchId === accepted.matchId && view.version < accepted.version
    );
  }

  /** Records a view as shown: its version is the newest of its match (see `accepted`). */
  private accept(view: MatchView): void {
    const accepted = this.accepted;
    if (accepted === null || accepted.matchId !== view.matchId) {
      this.accepted = { matchId: view.matchId, version: view.version };
    } else if (view.version > accepted.version) {
      accepted.version = view.version;
    }
  }

  /** An error from the transport: a failed resync (`requestId === null`) or a failed move. */
  private onError(error: MatchError): void {
    if (error.requestId === null) {
      this.resyncFailed(error);
      return;
    }
    if (this.pendingMove?.requestId !== error.requestId) {
      // The answer to a move that already timed out: the resync then replaced it.
      return;
    }
    this.forgetPendingMove();
    this.clearSelection();
    switch (error.code) {
      case 'STALE':
      case 'NOT_FOUND':
        // STALE: the view was stale (another turn or match) — refresh it silently.
        // NOT_FOUND: the match is gone (e.g. backend restart) — the resync sends the player to
        // /new-match. The refreshed view decides the turn — an end of turn owed by the countdown
        // is dropped.
        this.endTurnWhenIdle = false;
        this.loadMatch();
        break;
      case 'REJECTED':
        this.error.set('moveRejected');
        break;
      case 'UNAUTHORIZED':
        // Handled by authInterceptor, which redirects to /sign-in.
        break;
      default:
        this.error.set('moveFailed');
    }
    this.pending.set(false);
    this.whenIdle();
  }

  /** The move got no answer in time: it is given up and the table resyncs. */
  private moveTimedOut(requestId: string): void {
    if (this.pendingMove?.requestId !== requestId) {
      return;
    }
    this.pendingMove = null;
    this.clearSelection();
    this.pending.set(false);
    this.endTurnWhenIdle = false;
    this.loadMatch();
  }

  private forgetPendingMove(): void {
    if (this.pendingMove !== null) {
      clearTimeout(this.pendingMove.timer);
      this.pendingMove = null;
    }
  }

  /**
   * Runs once a move settles or a playback or FX ends: the views that waited are shown, then an
   * end of turn owed by the countdown is sent.
   */
  private whenIdle(): void {
    while (this.queuedViews.length > 0 && !this.busy()) {
      const view = this.queuedViews.shift()!;
      // Checked again here: a view shown after this one was queued (e.g. the answer to the move in
      // flight) can be newer.
      if (!this.isStale(view)) {
        this.showIfChanged(view);
      }
    }
    this.endTurnIfTimeUp();
  }

  private clearSelection(): void {
    this.selectedAttacker.set(null);
    this.selectedEvent.set(null);
  }

  /**
   * Shows a response. Without `replay` the state is set at once, or, when the response carries the
   * actions of the player's move, at their first impact while they play (`rects`: their elements
   * before the request). With `replay` each step plays its actions over the previous state, shows
   * its state at their first impact and stays for its `fxMs`; the final state replaces the last
   * step's state (see finishReplay for what follows it).
   */
  private show(match: MatchView, rects?: FxRects): void {
    this.accept(match);
    this.stopReplay();
    // A new view cuts running FX to the new state.
    this.fx.cancel();
    const steps = match.replay;
    // A language change owed to a playback this view cut short: the view predates the change, so
    // fetch it again (a view that starts a playback of its own leaves it to finishReplay).
    if (this.languageReloadOwed && steps.length <= 1) {
      this.languageReloadOwed = false;
      this.loadMatch();
    }
    if (steps.length <= 1) {
      if (match.actions.length === 0) {
        this.setMatch(match);
        // The countdown follows the response at once (e.g. the card-play bonus).
        this.updateCountdown(match);
        return;
      }
      // A turn that starts with these actions (the end of the other side's turn in PvP) is counted
      // once they end, as after a replay (the server allows for their playback); within the same
      // turn the countdown follows the response at once (e.g. the card-play bonus).
      const newTurn = countdownKey(match) !== this.countdownTurn;
      if (newTurn) {
        this.stopCountdown();
      } else {
        this.updateCountdown(match);
      }
      this.fx.play(match.actions, {
        before: this.match(),
        apply: () => this.setMatch(match),
        done: () => {
          if (newTurn) {
            this.updateCountdown(match);
          }
          this.whenIdle();
        },
        rects,
      });
      return;
    }
    // The turn changes with the playback — the countdown starts again once it ends.
    this.stopCountdown();
    // A resync still in flight would overwrite the playback — redo it once playback ends (its
    // view, if it still comes, waits in the queue that the redone resync drops).
    if (this.awaitingResync) {
      this.awaitingResync = false;
      this.resyncAfterReplay = true;
    }
    this.replaying.set(true);
    const playStep = (index: number): void => {
      const step = steps[index];
      const last = index === steps.length - 1;
      // The last step is captioned with no reason, as before it was played.
      this.replayReason.set(last ? null : step.reason);
      // The last step shows the final view. It is the end of the computer's turn (its OVERTIME,
      // expiring events) and the start of the player's (budget growth), or the computer's winning
      // move; the player's own draws are left to the final view's hand fly-in.
      this.fx.play(last ? step.actions.filter((action) => !isPlayerDraw(action)) : step.actions, {
        before: this.match(),
        apply: () => this.setMatch(last ? match : stepView(match, step)),
      });
      this.replayTimer = setTimeout(
        () => (last ? this.finishReplay(match) : playStep(index + 1)),
        step.fxMs,
      );
    };
    playStep(0);
  }

  /**
   * Ends the playback once the last step's `fxMs` has passed (the server allows for every step):
   * the countdown starts and the controls are released.
   */
  private finishReplay(match: MatchView): void {
    this.replayTimer = null;
    this.updateCountdown(match);
    this.replaying.set(false);
    this.replayReason.set(null);
    if (this.resyncAfterReplay || this.languageReloadOwed) {
      this.resyncAfterReplay = false;
      this.languageReloadOwed = false;
      this.loadMatch();
    }
    this.whenIdle();
  }

  /**
   * Shows a view and marks the hand cards the player has not seen yet in this match as drawn
   * (a new match, or no match, starts afresh — the opening hand counts as drawn).
   */
  private setMatch(match: MatchView | null): void {
    if (match === null || match.matchId !== this.seenMatchId) {
      this.seenHand.clear();
      this.seenMatchId = match?.matchId ?? null;
    }
    const drawn = new Map<number, number>();
    for (const card of match?.player.hand ?? []) {
      if (!this.seenHand.has(card.instanceId)) {
        drawn.set(card.instanceId, drawn.size);
        this.seenHand.add(card.instanceId);
      }
    }
    this.drawn.set(drawn);
    this.match.set(match);
    if (drawn.size > 0) {
      afterNextRender(() => this.aimDraws(), { injector: this.injector });
    }
  }

  /** Points each drawn card's fly-in at the player's deck pile (offsets in screen px). */
  private aimDraws(): void {
    const root = this.host.nativeElement;
    const deck = root.querySelector('.aside.right .deck-pile');
    if (deck === null) {
      return;
    }
    const from = deck.getBoundingClientRect();
    for (const card of Array.from(root.querySelectorAll<HTMLElement>('.hand > li.drawn'))) {
      const to = card.getBoundingClientRect();
      card.style.setProperty(
        '--draw-x',
        `${from.left + from.width / 2 - (to.left + to.width / 2)}px`,
      );
      card.style.setProperty(
        '--draw-y',
        `${from.top + from.height / 2 - (to.top + to.height / 2)}px`,
      );
    }
  }

  /**
   * Cuts a playback short. A resync owed for after it is dropped: the view that cuts it replaces
   * the table, as the resync's view would.
   */
  private stopReplay(): void {
    if (this.replayTimer !== null) {
      clearTimeout(this.replayTimer);
      this.replayTimer = null;
    }
    this.resyncAfterReplay = false;
    this.replaying.set(false);
    this.replayReason.set(null);
  }

  /**
   * Starts the countdown when the player's turn begins (in PvP also the other player's), keeps it
   * for another response in the same turn (adding the card-play bonus granted since) and stops it
   * outside a counted turn. At zero of the player's own turn the target selection is cancelled and
   * the turn is ended; the other player's turn is ended by the server.
   */
  private updateCountdown(match: MatchView): void {
    const limit = match.turn.timeLimitSeconds;
    const side = match.turn.active;
    const counted = side === 'PLAYER' || match.mode === 'PVP';
    if (match.status !== 'IN_PROGRESS' || !counted || limit === null) {
      this.stopCountdown();
      return;
    }
    const bonus = match.turn.bonusSeconds;
    const turn = countdownKey(match);
    if (turn === this.countdownTurn) {
      // The backend extended the turn (a card played): the added seconds show at once.
      const added = bonus - this.countdownBonus;
      if (added > 0) {
        this.secondsLeft.update((left) => (left ?? 0) + added);
      }
      this.countdownBonus = bonus;
      this.countdownLimit.set(limit + bonus);
      return;
    }
    this.stopCountdown();
    this.countdownTurn = turn;
    this.countdownSide = side;
    this.countdownBonus = bonus;
    this.countdownLimit.set(limit + bonus);
    this.secondsLeft.set(limit + bonus);
    this.countdownTimer = setInterval(() => {
      const left = Math.max(0, (this.secondsLeft() ?? 0) - 1);
      this.secondsLeft.set(left);
      if (left === 0) {
        this.clearCountdownTimer();
        if (this.countdownSide === 'PLAYER') {
          this.timeUp();
        }
      }
    }, 1000);
  }

  /**
   * The turn time is up: any attack or event target selection is cancelled and the turn is ended.
   * With a request in flight the end of turn waits until it settles (see `endTurnIfTimeUp`).
   */
  private timeUp(): void {
    this.clearSelection();
    this.endTurnWhenIdle = true;
    this.endTurnIfTimeUp();
  }

  /**
   * Sends the end of turn owed by an expired countdown once nothing is in flight. Not while a
   * tutorial step blocks End turn, which the server would reject: a safety net, since the server
   * sends the scripted turns without a time limit (and the farewell, the only timed step, allows
   * ending the turn).
   */
  private endTurnIfTimeUp(): void {
    if (this.endTurnWhenIdle && this.countdownTurn !== null && !this.busy()) {
      this.endTurnWhenIdle = false;
      if (!this.endTurnBlocked()) {
        this.endTurn();
      }
    }
  }

  private stopCountdown(): void {
    this.clearCountdownTimer();
    this.countdownTurn = null;
    this.countdownSide = null;
    this.countdownBonus = 0;
    this.endTurnWhenIdle = false;
    this.secondsLeft.set(null);
  }

  private clearCountdownTimer(): void {
    if (this.countdownTimer !== null) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
  }

  /**
   * Resyncs the table with the current match (see `onView`); views that waited are dropped, the
   * resync's view is newer.
   */
  private loadMatch(): void {
    this.queuedViews.length = 0;
    this.awaitingResync = true;
    this.transport.resync();
  }

  private resyncFailed(error: MatchError): void {
    if (!this.awaitingResync) {
      // A resync the table no longer waits for (a playback started meanwhile).
      return;
    }
    this.awaitingResync = false;
    if (error.code === 'NOT_FOUND') {
      // No match in progress (e.g. after a backend restart) — pick a faction again.
      void this.router.navigateByUrl('/new-match');
    } else if (error.code !== 'UNAUTHORIZED') {
      // UNAUTHORIZED is handled by authInterceptor, which redirects to /sign-in.
      // Drop data from an earlier load so it isn't shown in the old language next to the error.
      this.setMatch(null);
      this.stopCountdown();
      this.error.set('loadMatch');
    }
  }
}

/** The turn a countdown runs for: the match, the turn number and the side to move. */
function countdownKey(match: MatchView): string {
  return `${match.matchId}:${match.turn.number}:${match.turn.active}`;
}

function isPlayerDraw(action: Action): boolean {
  return action.type === 'DRAW' && action.side === 'PLAYER';
}

/** The final state with the step's table and the part of the log visible at that step. */
function stepView(final: MatchView, step: ReplayStep): MatchView {
  return {
    ...final,
    turn: step.turn,
    status: step.status,
    result: step.result,
    player: step.player,
    opponent: step.opponent,
    log: final.log.slice(0, step.logSize),
    replay: [],
    actions: [],
    fxMs: 0,
  };
}

/** The board's zoom past the design size: the tighter of the width and height ratios, at least 1. */
function boardScale(): number {
  const scale = Math.min(window.innerWidth / DESIGN_WIDTH, window.innerHeight / DESIGN_HEIGHT);
  return Math.max(1, Math.round(scale * 1000) / 1000);
}

function emptySlots(used: number): number[] {
  return Array.from({ length: Math.max(0, BOARD_SLOTS - used) }, (_, index) => index);
}

/** The keyword line names the card's own ability keyword. */
function handProps(card: HandCard, texts: Messages): CardProps {
  return {
    cardId: card.cardId,
    faction: card.faction,
    type: card.type,
    name: card.name,
    cost: card.cost,
    attack: card.attack,
    health: card.health,
    baseAttack: card.attack,
    baseHealth: card.health,
    damaged: false,
    keyword: card.ability ? texts.matchTable.keyword[card.ability.keyword] : null,
    ability: card.ability?.text ?? null,
    text: card.text,
    effects: card.effects.map((effect) => effect.text),
    duration: card.duration,
    turnsLeft: null,
    trapped: false,
  };
}

/** Displayed health is the remaining HP; the keyword line lists the effective keywords. */
function boardProps(character: BoardCharacter, texts: Messages): CardProps {
  const keywords = character.keywords.map((keyword) => texts.matchTable.keyword[keyword]);
  return {
    cardId: character.cardId,
    faction: character.faction,
    type: 'CHARACTER',
    name: character.name,
    cost: character.cost,
    attack: character.attack,
    health: character.health - character.damage,
    baseAttack: character.baseAttack,
    baseHealth: character.baseHealth,
    damaged: character.damage > 0,
    keyword: keywords.length > 0 ? keywords.join(', ') : null,
    ability: character.ability?.text ?? null,
    text: null,
    effects: [],
    duration: null,
    turnsLeft: null,
    trapped: character.trapped,
  };
}

function preventDefault(event: Event): void {
  event.preventDefault();
}

function isAttackerAction(action: CardAction | null): boolean {
  return action === 'select' || action === 'cancelAttack';
}

/** The character (board `li[data-instance-id]`) or status panel a card is dropped on, if any. */
function dropTarget(hit: Element): DropTarget | null {
  const panel = hit.closest('app-status-panel');
  if (panel !== null) {
    return {
      instanceId: null,
      side: panel.classList.contains('opponent') ? 'OPPONENT' : 'PLAYER',
      element: panel,
    };
  }
  const character = hit.closest<HTMLElement>('.board .character[data-instance-id]');
  const zone = character?.closest('section.zone');
  if (!character || !zone) {
    return null;
  }
  return {
    instanceId: Number(character.dataset['instanceId']),
    side: zone.classList.contains('opponent') ? 'OPPONENT' : 'PLAYER',
    element: character,
  };
}

/** `instanceId === null` means the player of `side`; a character target ignores `side`. */
function sameTarget(target: Target, instanceId: number | null, side: Side): boolean {
  return instanceId === null
    ? target.kind === 'PLAYER' && target.side === side
    : target.kind === 'CHARACTER' && target.instanceId === instanceId;
}
