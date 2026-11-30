import { Injectable, signal } from '@angular/core';
import {
  AbilityAction,
  Action,
  AttackAction,
  BudgetAction,
  DrawAction,
  EffectAction,
  ExpiredAction,
  Hit,
  MatchView,
  PlayAction,
  Side,
} from '../../game/match';
import { ATTACK_IMPACT_MS, DamageFloat, FLOAT_MS, FxCue } from './attack-fx';
import {
  drawTravelMs,
  effectLook,
  effectTargets,
  effectTone,
  revealTravelMs,
  sweepZones,
  travelMs,
} from './effect-fx';
import { DrawSprite, FxSprite, ImpactSprite, ProjectileSprite } from './fx-layer';
import { Box, Point, centre } from './geometry';

/** Screen rects captured before a request, by cue key (`fxKey`); they win over live lookups. */
export type FxRects = ReadonlyMap<string, DOMRect>;

export type FxPlayOptions = {
  /** The view shown when the actions start (the state before them). */
  before: MatchView | null;
  /** Shows the next state: called at the first impact, or at the start without one. */
  apply: () => void;
  /** Called once every action has had its slot (`Σ durationMs`); not called on `cancel()`. */
  done?: () => void;
  /** Rects measured before the request (e.g. an attacker that may die). */
  rects?: FxRects;
};

/** The key of a board character's cue, or of a side's status panel (`instanceId === null`). */
export function fxKey(side: Side, instanceId: number | null): string {
  return `${side}:${instanceId ?? 'panel'}`;
}

/** The key of a hand card's slot in the captured rects: where the reveal of its play starts. */
export function fxHandKey(instanceId: number): string {
  return `hand:${instanceId}`;
}

/** How far a trap's chain ring reaches past its target on each side (screen px). */
const RING_MARGIN = 12;

/**
 * An action placed in the sequence: when its slot starts and when its impact lands (ms). `hold`:
 * how long the action's sprites stay; longer than its slot for a reveal its effects follow.
 * `gain`: how much a BUDGET action raised its side's budget since the state before it (else 0).
 * `back`: the slot of the opponent's hand an opponent DRAW lands in (its index, else 0).
 */
type Slot = {
  action: Action;
  start: number;
  impact: number | null;
  hold: number;
  gain: number;
  back: number;
};

/**
 * The table's one owner of animations. Given the actions of a move (as sent by the backend), it
 * plays them back-to-back, each in the slot of its `durationMs`, and tells the table when to show
 * the next state (`apply`, at the first impact) and when the move's FX are over (`done`). What it
 * plays is exposed as signals: `cues` for the `[appFx]` hosts, `floats` for the floating numbers,
 * `overlay` for `app-fx-layer` and `impactMs` for characters leaving the board.
 *
 * Reduced motion: the cues and floats are set exactly the same and the timing is unchanged; the
 * hosts (FxDirective) and the CSS keep everything in place.
 *
 * Provided by `MatchTable`, which attaches its host so rects can be looked up on the board.
 */
@Injectable()
export class FxPlayer {
  /** The cue of each element being animated, keyed `SIDE:instanceId` or `SIDE:panel`. */
  readonly cues = signal<ReadonlyMap<string, FxCue>>(new Map());
  /** The floating numbers on screen; each leaves on its own after `FLOAT_MS`. */
  readonly floats = signal<DamageFloat[]>([]);
  /** What the FX overlay draws. */
  readonly overlay = signal<FxSprite[]>([]);
  /**
   * How long a character leaving the board now waits before it fades (ms): until the impact that
   * defeated it. 0 outside a sequence.
   */
  readonly impactMs = signal(0);
  /** A sequence is running: from `play()` until its `done` (or `cancel()`). */
  readonly playing = signal(false);
  /**
   * How many of the last card backs of the opponent's hand are still flying in: drawn in the state
   * already shown, but their draw has not landed yet. 0 outside a sequence.
   */
  readonly landingBacks = signal(0);

  private root: HTMLElement | null = null;
  private scale: () => number = () => 1;
  /** The running sequence's timers; floats have their own, so a new sequence does not cut them. */
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly floatTimers = new Set<ReturnType<typeof setTimeout>>();
  private cueKey = 0;

  /** The board the rects are looked up on, and its zoom (screen px per board px). */
  attach(root: HTMLElement, scale: () => number): void {
    this.root = root;
    this.scale = scale;
  }

  /** The cue of a board character or of a side's status panel (`instanceId === null`). */
  cue(side: Side, instanceId: number | null): FxCue | null {
    return this.cues().get(fxKey(side, instanceId)) ?? null;
  }

  /** Where a side's board character, or its status panel (`instanceId === null`), is on screen. */
  rect(side: Side, instanceId: number | null): DOMRect | null {
    const zone = side === 'PLAYER' ? 'player' : 'opponent';
    const element = this.root?.querySelector(
      instanceId === null
        ? `app-status-panel.status.${zone}`
        : `.zone.${zone} .character[data-instance-id="${instanceId}"]`,
    );
    return element?.getBoundingClientRect() ?? null;
  }

  /** Whether `side`'s card `instanceId` is being revealed (its hand slot then stays empty). */
  revealing(side: Side, instanceId: number): boolean {
    return this.overlay().some(
      (sprite) =>
        sprite.kind === 'reveal' && sprite.side === side && sprite.instanceId === instanceId,
    );
  }

  /** The board centre, where a played card is revealed: the turn bar's centre (else the viewport's). */
  private boardCentre(): Point {
    const bar = this.root?.querySelector('.turn-bar');
    if (bar) {
      return centre(bar.getBoundingClientRect());
    }
    const view = this.root?.ownerDocument.defaultView;
    return { x: (view?.innerWidth ?? 0) / 2, y: (view?.innerHeight ?? 0) / 2 };
  }

  /** Where a side's hand is: the player's hand row, the opponent's card backs at the top edge. */
  private handRect(side: Side): DOMRect | null {
    const selector = side === 'PLAYER' ? '.hand-zone' : '.opponent-hand';
    return this.root?.querySelector(selector)?.getBoundingClientRect() ?? null;
  }

  /** Where a side's board (its row of characters) is on screen. */
  private boardRect(side: Side): DOMRect | null {
    const zone = side === 'PLAYER' ? 'player' : 'opponent';
    const element =
      this.root?.querySelector(`.zone.${zone} .board`) ??
      this.root?.querySelector(`.zone.${zone}`) ??
      null;
    return element?.getBoundingClientRect() ?? null;
  }

  /** A character's or panel's rect: the one captured before the request, else the live one. */
  private lookup(
    rects: FxRects | undefined,
    side: Side,
    instanceId: number | null,
  ): DOMRect | null {
    return rects?.get(fxKey(side, instanceId)) ?? this.rect(side, instanceId);
  }

  /**
   * Plays `actions` back-to-back, each in its `durationMs` slot; a running sequence is stopped
   * first (its floats keep rising). `apply` runs at the first impact (at once without one), `done`
   * after the last slot.
   */
  play(actions: Action[], options: FxPlayOptions): void {
    this.stop();
    const slots = schedule(actions, options.before);
    const total = slots.reduce((sum, slot) => sum + slot.action.durationMs, 0);
    const impactSlot = slots.find((slot) => slot.impact !== null) ?? null;
    const applyAt = impactSlot?.impact ?? 0;
    // The opponent's draws that land after the state is shown: their backs wait for them.
    const landing = slots.filter(
      (slot) => isOpponentDraw(slot.action) && slot.impact !== null && slot.impact > applyAt,
    );
    this.playing.set(true);
    const apply = () => {
      this.impactMs.set(leaveDelay(slots, applyAt));
      this.landingBacks.set(landing.length);
      options.apply();
    };
    if (impactSlot === null) {
      apply();
    }
    for (const slot of slots) {
      this.at(slot.start, () => this.begin(slot, options));
    }
    if (impactSlot !== null) {
      // Before the end timer: an impact at the very end (a reveal's hand-off) still applies.
      this.at(applyAt, apply);
    }
    for (const slot of landing) {
      this.at(slot.impact!, () => this.landingBacks.update((count) => Math.max(0, count - 1)));
    }
    this.at(total, () => {
      this.stop();
      options.done?.();
    });
  }

  /** Stops everything: the running sequence, its cues, the overlay and the floats. */
  cancel(): void {
    this.stop();
    for (const timer of this.floatTimers) {
      clearTimeout(timer);
    }
    this.floatTimers.clear();
    this.floats.set([]);
  }

  /** Stops the running sequence without calling its `done`; the floats keep rising. */
  private stop(): void {
    for (const timer of this.timers) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.cues.set(new Map());
    this.overlay.set([]);
    this.impactMs.set(0);
    this.landingBacks.set(0);
    this.playing.set(false);
  }

  /** Runs `run` in `ms` as part of the running sequence; at once for 0. */
  private at(ms: number, run: () => void): void {
    if (ms <= 0) {
      run();
      return;
    }
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      run();
    }, ms);
    this.timers.add(timer);
  }

  /** Starts an action's slot. */
  private begin(slot: Slot, options: FxPlayOptions): void {
    const { action } = slot;
    const impact = slot.impact === null ? 0 : slot.impact - slot.start;
    switch (action.type) {
      case 'PLAY':
        this.reveal(action, options.rects, slot.hold);
        break;
      case 'EFFECT':
      case 'ABILITY':
        this.effect(action, options.rects, impact);
        break;
      case 'ATTACK':
        this.attack(action, options.rects, impact);
        break;
      case 'EXPIRED':
        this.breakFree(action, options.before);
        break;
      case 'DRAW':
        this.draw(action, slot.back, impact);
        break;
      case 'BUDGET':
        this.budget(action, slot.gain);
        break;
      default:
        // No visuals of their own yet; they keep their slot.
        break;
    }
  }

  /**
   * The played card, face-up, flies from its hand (the slot captured before the request for the
   * player's own play) to the board centre and holds there for `hold`: to the end of its slot, or
   * while the card's effects fly from it, then hands off.
   */
  private reveal(action: PlayAction, rects: FxRects | undefined, hold: number): void {
    const at = this.boardCentre();
    const origin = rects?.get(fxHandKey(action.instanceId)) ?? this.handRect(action.side);
    const from = origin === null ? at : centre(origin);
    this.addSprites(
      [
        {
          key: `${++this.cueKey}:reveal`,
          kind: 'reveal',
          side: action.side,
          instanceId: action.instanceId,
          card: action.card,
          at,
          from: { x: from.x - at.x, y: from.y - at.y },
          travelMs: revealTravelMs(action.durationMs),
          ms: hold,
        },
      ],
      hold,
    );
  }

  /**
   * An event's effect or a character's ability travels to its targets and lands at `impact` (ms
   * into its slot): a bolt (damage) or an orb (trap) along the arc, a beam (heal), or a band
   * sweeping each affected zone (area scopes). An effect starts at the revealed card, an ability at
   * its character (at the revealed card while that is not on the board yet). Each Hit lands with a
   * hit or heal cue and its number; a trap bursts into a chain ring, a heal into sparkles.
   */
  private effect(
    action: EffectAction | AbilityAction,
    rects: FxRects | undefined,
    impact: number,
  ): void {
    const look = effectLook(action);
    if (look === null) {
      return;
    }
    const tone = effectTone(action);
    const key = ++this.cueKey;
    const duration = action.durationMs;
    if (look === 'sweep' && action.type === 'EFFECT') {
      this.sweep(action, tone === 'heal' ? 'heal' : 'damage', key, impact);
      return;
    }
    const source =
      action.type === 'ABILITY' ? this.lookup(rects, action.side, action.sourceInstanceId) : null;
    const from = source === null ? this.boardCentre() : centre(source);
    const projectiles: ProjectileSprite[] = [];
    const impacts: ImpactSprite[] = [];
    const cues = new Map<string, FxCue>();
    const floats: DamageFloat[] = [];
    effectTargets(action).forEach((hit, index) => {
      const rect = this.lookup(rects, hit.side, hit.instanceId);
      if (rect === null) {
        return;
      }
      const kind = look === 'sweep' ? 'bolt' : look;
      projectiles.push({ key: `${key}:${index}`, kind, from, to: centre(rect), ms: impact });
      if (tone === 'trap') {
        impacts.push({ key: `${key}:${index}:ring`, kind: 'ring', box: grow(rect, RING_MARGIN) });
        return;
      }
      if (tone === 'heal') {
        impacts.push({ key: `${key}:${index}:sparkles`, kind: 'sparkles', box: rect });
      }
      cues.set(fxKey(hit.side, hit.instanceId), {
        key,
        role: tone === 'heal' ? 'heal' : 'hit',
        vector: { x: 0, y: 0 },
      });
      const float = hitFloat(`${key}:${index}`, hit, rect);
      if (float !== null) {
        floats.push(float);
      }
    });
    this.addSprites(projectiles, duration);
    this.at(impact, () => {
      this.addSprites(impacts, duration - impact);
      this.setCues(cues, duration - impact);
      this.addFloats(floats);
    });
  }

  /**
   * A band sweeps across each zone the area effect affects, in the effect's colour; each Hit gets
   * its cue and number as the band passes it. The band has passed everything at `impact`.
   */
  private sweep(action: EffectAction, tone: 'damage' | 'heal', key: number, impact: number): void {
    const duration = action.durationMs;
    const sprites: FxSprite[] = [];
    sweepZones(action.side, action.scope).forEach((zone, index) => {
      const box = zone.hero ? this.rect(zone.side, null) : this.boardRect(zone.side);
      if (box !== null) {
        sprites.push({ key: `${key}:sweep:${index}`, kind: 'sweep', box, tone, ms: impact });
      }
    });
    this.addSprites(sprites, duration);
    action.targets.forEach((hit, index) => {
      const rect = this.rect(hit.side, hit.instanceId);
      if (rect === null) {
        return;
      }
      // When the band reaches the Hit: across its board, or halfway for a hero panel.
      const zone = hit.instanceId === null ? null : this.boardRect(hit.side);
      const share =
        zone === null || zone.width <= 0
          ? 0.5
          : clamp((centre(rect).x - zone.left) / zone.width, 0, 1);
      const at = Math.round(impact * share);
      const float = hitFloat(`${key}:${index}`, hit, rect);
      this.at(at, () => {
        this.setCues(
          new Map([
            [
              fxKey(hit.side, hit.instanceId),
              { key, role: tone === 'heal' ? 'heal' : 'hit', vector: { x: 0, y: 0 } },
            ],
          ]),
          duration - at,
        );
        if (float !== null) {
          this.addFloats([float]);
        }
      });
    });
  }

  /**
   * An expired trap's character breaks free: a short shatter cue on it, before the state without
   * the trap is applied (at the end of the slot).
   */
  private breakFree(action: ExpiredAction, before: MatchView | null): void {
    if (!action.trap || action.targetId === null) {
      return;
    }
    const side = this.sideOf(action.targetId, before);
    if (side === null) {
      return;
    }
    this.setCues(
      new Map([
        [
          fxKey(side, action.targetId),
          { key: ++this.cueKey, role: 'break-free', vector: { x: 0, y: 0 } },
        ],
      ]),
      action.durationMs,
    );
  }

  /**
   * The opponent's draw: a card back flies from its deck pile into slot `back` of its hand and
   * lands at `impact` (ms into its slot), when its back shows in the hand. The player's own draw has
   * no slot: the hand animates its new cards itself.
   */
  private draw(action: DrawAction, back: number, impact: number): void {
    if (action.side !== 'OPPONENT' || impact <= 0) {
      return;
    }
    const deck = this.root?.querySelector('app-side-cards.opponent-cards .deck-pile');
    const box = this.backBox(back);
    if (!deck || box === null) {
      return;
    }
    const from = centre(deck.getBoundingClientRect());
    const at = centre(box);
    const sprite: DrawSprite = {
      key: `${++this.cueKey}:draw`,
      kind: 'draw',
      box,
      from: { x: from.x - at.x, y: from.y - at.y },
      ms: impact,
    };
    this.addSprites([sprite], impact);
  }

  /**
   * Where slot `index` of the opponent's hand is on screen: its back when it is already there
   * (hidden while it flies in), else past the last back, where the centred row will put it.
   */
  private backBox(index: number): Box | null {
    const backs = Array.from(this.root?.querySelectorAll('.opponent-hand .hand-back') ?? []);
    const rects = backs.map((back) => back.getBoundingClientRect());
    if (index < rects.length) {
      return rects[index];
    }
    const last = rects.at(-1);
    if (last === undefined) {
      const row = this.handRect('OPPONENT');
      if (row === null) {
        return null;
      }
      const width = (row.height * 5) / 7;
      return { left: row.left + (row.width - width) / 2, top: row.top, width, height: row.height };
    }
    const before = rects.at(-2);
    const step = before === undefined ? last.width : last.left - before.left;
    // Each new back adds a step; the centred row moves half a step left for it.
    const shift = ((index - rects.length + 1) * step) / 2;
    return { left: last.left + shift, top: last.top, width: last.width, height: last.height };
  }

  /**
   * A budget gain: the side's budget glows (`budget` cue on its status panel) and its `+gain`
   * rises above the budget figure. Nothing shows when the budget did not go up.
   */
  private budget(action: BudgetAction, gain: number): void {
    if (gain <= 0) {
      return;
    }
    const zone = action.side === 'PLAYER' ? 'player' : 'opponent';
    const panel = this.root?.querySelector(`app-status-panel.status.${zone}`);
    const figure = panel?.querySelector('.budget') ?? panel;
    if (!figure) {
      return;
    }
    const rect = figure.getBoundingClientRect();
    const key = ++this.cueKey;
    this.setCues(
      new Map([[fxKey(action.side, null), { key, role: 'budget', vector: { x: 0, y: 0 } }]]),
      action.durationMs,
    );
    this.addFloats([
      { key: `${key}:budget`, x: centre(rect).x, y: rect.top, amount: gain, variant: 'budget' },
    ]);
  }

  /** The board a character is on: in the view shown, else on the screen; `null` if on neither. */
  private sideOf(instanceId: number, before: MatchView | null): Side | null {
    if (before?.player.board.some((c) => c.instanceId === instanceId)) {
      return 'PLAYER';
    }
    if (before?.opponent.board.some((c) => c.instanceId === instanceId)) {
      return 'OPPONENT';
    }
    if (this.rect('OPPONENT', instanceId) !== null) {
      return 'OPPONENT';
    }
    return this.rect('PLAYER', instanceId) !== null ? 'PLAYER' : null;
  }

  /**
   * The attacker lunges at the target, which shakes at the impact; the damage numbers rise from
   * both at the impact. Without either rect (not on screen) nothing shows; the slot is kept.
   */
  private attack(action: AttackAction, rects: FxRects | undefined, impact: number): void {
    const enemy: Side = action.side === 'PLAYER' ? 'OPPONENT' : 'PLAYER';
    const attackerKey = fxKey(action.side, action.attackerId);
    const targetKey = fxKey(enemy, action.targetId);
    const attackerRect = rects?.get(attackerKey) ?? this.rect(action.side, action.attackerId);
    const targetRect = rects?.get(targetKey) ?? this.rect(enemy, action.targetId);
    if (attackerRect === null || targetRect === null) {
      return;
    }
    const key = ++this.cueKey;
    const from = centre(attackerRect);
    const to = centre(targetRect);
    // Screen px; the lunge runs inside the zoomed board, so in board px.
    const scale = this.scale();
    const vector = { x: (to.x - from.x) / scale, y: (to.y - from.y) / scale };
    this.setCues(
      new Map<string, FxCue>([
        [attackerKey, { key, role: 'lunge', vector }],
        [targetKey, { key, role: 'hit', vector, delay: impact }],
      ]),
      action.durationMs,
    );
    const floats: DamageFloat[] = [];
    if (action.damageDealt > 0) {
      floats.push({
        key: `${key}:target`,
        x: to.x,
        y: targetRect.top,
        amount: action.damageDealt,
        variant: 'damage',
      });
    }
    if (action.damageTaken > 0) {
      floats.push({
        key: `${key}:attacker`,
        x: from.x,
        y: attackerRect.top,
        amount: action.damageTaken,
        variant: 'damage',
      });
    }
    this.at(impact, () => this.addFloats(floats));
  }

  /** Adds cues for the slot of an action; they are dropped when it ends, unless replaced. */
  private setCues(cues: ReadonlyMap<string, FxCue>, durationMs: number): void {
    this.cues.update((current) => new Map([...current, ...cues]));
    this.at(durationMs, () =>
      this.cues.update((current) => {
        const next = new Map(current);
        for (const [element, cue] of cues) {
          if (next.get(element) === cue) {
            next.delete(element);
          }
        }
        return next;
      }),
    );
  }

  /** Adds sprites to the overlay for `durationMs`; they are dropped then (or when the sequence stops). */
  private addSprites(sprites: FxSprite[], durationMs: number): void {
    if (sprites.length === 0) {
      return;
    }
    this.overlay.update((current) => [...current, ...sprites]);
    this.at(durationMs, () =>
      this.overlay.update((current) => current.filter((sprite) => !sprites.includes(sprite))),
    );
  }

  private addFloats(floats: DamageFloat[]): void {
    if (floats.length === 0) {
      return;
    }
    this.floats.update((current) => [...current, ...floats]);
    const timer = setTimeout(() => {
      this.floatTimers.delete(timer);
      this.floats.update((current) => current.filter((f) => !floats.includes(f)));
    }, FLOAT_MS);
    this.floatTimers.add(timer);
  }
}

/**
 * Places the actions back-to-back and finds their impacts. Follows the budgets and the opponent's
 * hand size from the state before them (`before`), for each budget gain and the slot each opponent
 * draw lands in.
 */
function schedule(actions: Action[], before: MatchView | null): Slot[] {
  let start = 0;
  const budgets: Record<Side, number | null> = {
    PLAYER: before?.player.budget.current ?? null,
    OPPONENT: before?.opponent.budget.current ?? null,
  };
  let backs = before?.opponent.handCount ?? 0;
  return actions.map((action, index) => {
    const offset = impactOffset(actions, index);
    const impact = offset === null ? null : start + offset;
    let gain = 0;
    let back = 0;
    if (action.type === 'BUDGET') {
      const previous = budgets[action.side];
      gain = previous === null ? 0 : action.current - previous;
      budgets[action.side] = action.current;
    } else if (action.side === 'OPPONENT' && action.type === 'PLAY') {
      backs = Math.max(0, backs - 1);
    } else if (isOpponentDraw(action)) {
      back = backs;
      backs += 1;
    }
    const slot = { action, start, impact, hold: holdMs(actions, index), gain, back };
    start += action.durationMs;
    return slot;
  });
}

function isOpponentDraw(action: Action): boolean {
  return action.type === 'DRAW' && action.side === 'OPPONENT';
}

/**
 * When the impact of `actions[index]` lands within its slot (ms), or `null` for actions without
 * one: an attack's hit, an effect's or ability's landing, a reveal's hand-off at its end (unless
 * an effect of the card lands later, so the state waits for it), an expired trap's break-free and
 * the landing of the opponent's draw in its hand. A budget gain plays over the state around it.
 */
function impactOffset(actions: Action[], index: number): number | null {
  const action = actions[index];
  switch (action.type) {
    case 'ATTACK':
      return Math.min(ATTACK_IMPACT_MS, action.durationMs);
    case 'EFFECT':
    case 'ABILITY': {
      const look = effectLook(action);
      return look === null ? null : travelMs(look, action.durationMs);
    }
    case 'PLAY':
      return cardLandsLater(actions, index) ? null : action.durationMs;
    case 'EXPIRED':
      return action.trap && action.targetId !== null ? action.durationMs : null;
    case 'DRAW':
      return action.side === 'OPPONENT' && action.durationMs > 0
        ? drawTravelMs(action.durationMs)
        : null;
    default:
      return null;
  }
}

/**
 * How long the sprites of `actions[index]` stay (ms): its slot, and for a PLAY also the slots of
 * the card's effects and abilities that follow it, up to the last one with a visual, so the
 * revealed card stays at the centre while they fly from it.
 */
function holdMs(actions: Action[], index: number): number {
  const action = actions[index];
  let hold = action.durationMs;
  if (action.type !== 'PLAY') {
    return hold;
  }
  let pending = 0;
  for (const next of actions.slice(index + 1)) {
    if (next.type === 'PLAY' || next.type === 'ATTACK' || next.type === 'EXPIRED') {
      break;
    }
    pending += next.durationMs;
    if ((next.type === 'EFFECT' || next.type === 'ABILITY') && effectLook(next) !== null) {
      hold += pending;
      pending = 0;
    }
  }
  return hold;
}

/** An effect or ability of the card played at `actions[index]` lands (they follow its PLAY). */
function cardLandsLater(actions: Action[], index: number): boolean {
  for (const next of actions.slice(index + 1)) {
    if (next.type === 'PLAY' || next.type === 'ATTACK' || next.type === 'EXPIRED') {
      return false;
    }
    if ((next.type === 'EFFECT' || next.type === 'ABILITY') && effectLook(next) !== null) {
      return true;
    }
  }
  return false;
}

/** A Hit's number above its target, or `null` when nothing changed (a full-HP heal, a trap). */
function hitFloat(key: string, hit: Hit, rect: Box): DamageFloat | null {
  if (hit.delta === 0) {
    return null;
  }
  return {
    key,
    x: centre(rect).x,
    y: rect.top,
    amount: Math.abs(hit.delta),
    variant: hit.delta > 0 ? 'heal' : 'damage',
  };
}

/** A box grown by `margin` on every side. */
function grow(box: Box, margin: number): Box {
  return {
    left: box.left - margin,
    top: box.top - margin,
    width: box.width + 2 * margin,
    height: box.height + 2 * margin,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * How long, from `applyAt`, the characters leaving with the applied state wait: until the impact
 * of the action before their defeat (else their defeat's own slot), the latest of them.
 */
function leaveDelay(slots: Slot[], applyAt: number): number {
  let lastImpact: number | null = null;
  let delay = 0;
  for (const slot of slots) {
    if (slot.impact !== null) {
      lastImpact = slot.impact;
    }
    if (slot.action.type === 'DEFEATED') {
      delay = Math.max(delay, (lastImpact ?? slot.start) - applyAt);
    }
  }
  return delay;
}
