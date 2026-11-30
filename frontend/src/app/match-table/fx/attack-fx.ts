import { Component, Directive, ElementRef, effect, inject, input } from '@angular/core';
import { Point } from './geometry';

/** A point or offset on screen (px). */
export type FxPoint = Point;

/**
 * What an element does in an animation: an attacker lunges and back (`lunge`), a target shakes and
 * flashes (`hit`), a healed target glows green (`heal`), a character breaks out of an expired trap
 * (`break-free`), a status panel glows for a budget gain (`budget`; the panel lights its budget
 * figure itself, status-panel/).
 */
export type FxRole = 'lunge' | 'hit' | 'heal' | 'break-free' | 'budget';

/**
 * One element's part in an animation: a lunge travels along `vector` (board px). `delay` (ms) holds
 * the animation back from the moment the cue is set, e.g. an attack's hit until the lunge lands.
 * `key` tells two cues apart.
 */
export type FxCue = { key: number; role: FxRole; vector: FxPoint; delay?: number };

/** What a floating number reports: damage (−N), a heal (+N) or a budget gain (+N). */
export type FloatVariant = 'damage' | 'heal' | 'budget';

/** A number rising above a card or panel (`x`/`y`: its top centre, screen px). */
export type DamageFloat = {
  key: string;
  x: number;
  y: number;
  amount: number;
  variant: FloatVariant;
};

/** The lunge out (ease-in) and back (ease-out), and when the impact lands within it (ms). */
const LUNGE_OUT_MS = 180;
const LUNGE_BACK_MS = 220;
/** How far the lunge travels towards the target, and how much the attacker grows. */
const LUNGE_SHARE = 0.7;
const LUNGE_SCALE = 1.08;
const HIT_MS = 320;
const HEAL_MS = 600;
const BREAK_FREE_MS = 450;
const BUDGET_MS = 500;
const LEAVE_MS = 320;

/** The player asked for less motion (no matchMedia, e.g. jsdom: no). */
export function prefersReducedMotion(element: Element): boolean {
  const view = element.ownerDocument.defaultView;
  return view?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/**
 * Plays a cue on its host (a board character or a status panel) with the Web Animations
 * API, so the board needs no extra CSS. A new cue, or none, cuts the running one; reduced motion
 * plays nothing (the damage numbers still show).
 */
@Directive({
  selector: '[appFx]',
  host: { '[attr.data-fx]': 'appFx()?.role ?? null' },
})
export class FxDirective {
  readonly appFx = input<FxCue | null>(null);

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    effect((onCleanup) => {
      const cue = this.appFx();
      if (cue === null || typeof host.animate !== 'function' || prefersReducedMotion(host)) {
        return;
      }
      const animation = play(host, cue);
      onCleanup(() => animation.cancel());
    });
  }
}

function play(host: HTMLElement, cue: FxCue): Animation {
  switch (cue.role) {
    case 'lunge':
      return lunge(host, cue.vector);
    case 'hit':
      return hit(host, cue.delay ?? 0);
    case 'heal':
      return heal(host, cue.delay ?? 0);
    case 'break-free':
      return breakFree(host, cue.delay ?? 0);
    case 'budget':
      return budget(host, cue.delay ?? 0);
  }
}

function lunge(host: HTMLElement, vector: FxPoint): Animation {
  const x = vector.x * LUNGE_SHARE;
  const y = vector.y * LUNGE_SHARE;
  const duration = LUNGE_OUT_MS + LUNGE_BACK_MS;
  return host.animate(
    [
      { transform: 'none', zIndex: 5, easing: 'ease-in' },
      {
        offset: LUNGE_OUT_MS / duration,
        transform: `translate(${x}px, ${y}px) scale(${LUNGE_SCALE})`,
        zIndex: 5,
        easing: 'ease-out',
      },
      { transform: 'none', zIndex: 5 },
    ],
    { duration },
  );
}

function hit(host: HTMLElement, delay: number): Animation {
  const flash = 'drop-shadow(0 0 12px var(--color-danger)) brightness(1.35)';
  return host.animate(
    [
      { transform: 'none', filter: 'none' },
      { offset: 0.15, transform: 'translateX(-6px) rotate(-1.5deg)', filter: flash },
      { offset: 0.35, transform: 'translateX(5px) rotate(1deg)', filter: flash },
      { offset: 0.55, transform: 'translateX(-3px)' },
      { offset: 0.75, transform: 'translateX(2px)' },
      { transform: 'none', filter: 'none' },
    ],
    { duration: HIT_MS, delay, easing: 'ease-out' },
  );
}

function heal(host: HTMLElement, delay: number): Animation {
  const glow = 'drop-shadow(0 0 16px var(--color-heal)) brightness(1.2)';
  return host.animate(
    [
      { transform: 'none', filter: 'none' },
      { offset: 0.35, transform: 'scale(1.04)', filter: glow },
      { transform: 'none', filter: 'none' },
    ],
    { duration: HEAL_MS, delay, easing: 'ease-out' },
  );
}

function breakFree(host: HTMLElement, delay: number): Animation {
  const glow = 'drop-shadow(0 0 14px var(--color-trap)) brightness(1.3)';
  return host.animate(
    [
      { transform: 'none', filter: 'none' },
      { offset: 0.2, transform: 'scale(0.96)', filter: glow },
      { offset: 0.45, transform: 'scale(1.06) rotate(-1.5deg)', filter: glow },
      { offset: 0.7, transform: 'scale(1.02) rotate(1deg)' },
      { transform: 'none', filter: 'none' },
    ],
    { duration: BREAK_FREE_MS, delay, easing: 'ease-out' },
  );
}

function budget(host: HTMLElement, delay: number): Animation {
  const glow = 'drop-shadow(0 0 14px var(--color-budget)) brightness(1.15)';
  return host.animate([{ filter: 'none' }, { offset: 0.3, filter: glow }, { filter: 'none' }], {
    duration: BUDGET_MS,
    delay,
    easing: 'ease-out',
  });
}

/**
 * A character leaving the board (killed, as a rule) fades and shrinks out before it is removed;
 * `delay` lets an attack's impact land first. Without animation support or with reduced motion it
 * is removed at once.
 */
export function leaveBoard(target: Element, done: () => void, delay: number): void {
  if (!(target instanceof HTMLElement) || typeof target.animate !== 'function') {
    done();
    return;
  }
  if (prefersReducedMotion(target)) {
    done();
    return;
  }
  const animation = target.animate(
    [
      { opacity: 1, transform: 'none', filter: 'none' },
      { opacity: 0, transform: 'scale(0.6) rotate(-4deg)', filter: 'grayscale(1)' },
    ],
    { duration: LEAVE_MS, delay, easing: 'ease-in', fill: 'forwards' },
  );
  animation.finished.then(done, done);
}

/** When an attack's hit lands after the attack starts (ms): the end of the lunge out. */
export const ATTACK_IMPACT_MS = LUNGE_OUT_MS;
/** How long a floating number shows, from its impact (ms; the `rise` animation). */
export const FLOAT_MS = 900;

/**
 * The floating numbers ("−N" damage, "+N" heals and budget gains), rising and fading above the hit
 * cards and panels from their impact. Click-through and hidden from assistive tech: the battle log
 * reports them.
 */
@Component({
  selector: 'app-damage-floats',
  styleUrl: './damage-floats.css',
  template: `
    @for (f of floats(); track f.key) {
      <span class="float {{ f.variant }}" [style.left.px]="f.x" [style.top.px]="f.y">
        {{ f.variant === 'damage' ? '−' : '+' }}{{ f.amount }}
      </span>
    }
  `,
  host: { 'aria-hidden': 'true' },
})
export class DamageFloats {
  readonly floats = input<DamageFloat[]>([]);
}
