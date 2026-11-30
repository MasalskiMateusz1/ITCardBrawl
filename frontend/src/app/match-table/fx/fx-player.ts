import { Injectable, signal } from '@angular/core';
import { Action, AttackAction, MatchView, Side } from '../../game/match';
import { ATTACK_IMPACT_MS, DamageFloat, FLOAT_MS, FxCue } from './attack-fx';
import { FxSprite } from './fx-layer';
import { centre } from './geometry';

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

/** An action placed in the sequence: when its slot starts and when its impact lands (ms). */
type Slot = { action: Action; start: number; impact: number | null };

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

  /**
   * Plays `actions` back-to-back, each in its `durationMs` slot; a running sequence is stopped
   * first (its floats keep rising). `apply` runs at the first impact (at once without one), `done`
   * after the last slot.
   */
  play(actions: Action[], options: FxPlayOptions): void {
    this.stop();
    const slots = schedule(actions);
    const total = slots.reduce((sum, slot) => sum + slot.action.durationMs, 0);
    const impactSlot = slots.find((slot) => slot.impact !== null) ?? null;
    const applyAt = impactSlot?.impact ?? 0;
    this.playing.set(true);
    const apply = () => {
      this.impactMs.set(leaveDelay(slots, applyAt));
      options.apply();
    };
    if (impactSlot === null) {
      apply();
    }
    for (const slot of slots) {
      this.at(slot.start, () => this.begin(slot, options, slot === impactSlot ? apply : null));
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

  /** Starts an action's slot; `apply` is set when its impact is the sequence's first. */
  private begin(slot: Slot, options: FxPlayOptions, apply: (() => void) | null): void {
    const { action } = slot;
    const impact = slot.impact === null ? 0 : slot.impact - slot.start;
    switch (action.type) {
      case 'ATTACK':
        this.attack(action, options.rects, impact);
        break;
      default:
        // No visuals of their own yet; they keep their slot.
        break;
    }
    if (apply !== null) {
      this.at(impact, apply);
    }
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
        [targetKey, { key, role: 'hit', vector }],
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

/** Places the actions back-to-back and finds their impacts. */
function schedule(actions: Action[]): Slot[] {
  let start = 0;
  return actions.map((action) => {
    const offset = impactOffset(action);
    const slot = { action, start, impact: offset === null ? null : start + offset };
    start += action.durationMs;
    return slot;
  });
}

/** When an action's impact lands within its slot (ms), or `null` for actions without one. */
function impactOffset(action: Action): number | null {
  switch (action.type) {
    case 'ATTACK':
      return Math.min(ATTACK_IMPACT_MS, action.durationMs);
    default:
      return null;
  }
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
