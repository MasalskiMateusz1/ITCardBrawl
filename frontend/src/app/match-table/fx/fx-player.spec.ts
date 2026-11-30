import { CUSTOM_ELEMENTS_SCHEMA, Component, ElementRef, inject } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Action, Side } from '../../game/match';
import { DamageFloats, FxDirective } from './attack-fx';
import { FxPlayer, fxKey } from './fx-player';

/** A board with one character per side and both status panels, driven by its own FxPlayer. */
@Component({
  imports: [DamageFloats, FxDirective],
  providers: [FxPlayer],
  // The status panel is only a lookup target here.
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <section class="zone player">
      <div class="character" data-instance-id="1" [appFx]="fx.cue('PLAYER', 1)"></div>
      <div class="character" data-instance-id="3" [appFx]="fx.cue('PLAYER', 3)"></div>
    </section>
    <section class="zone opponent">
      <div class="character" data-instance-id="2" [appFx]="fx.cue('OPPONENT', 2)"></div>
      <div class="character" data-instance-id="4" [appFx]="fx.cue('OPPONENT', 4)"></div>
    </section>
    <app-status-panel class="status opponent" [appFx]="fx.cue('OPPONENT', null)" />
    <app-damage-floats [floats]="fx.floats()" />
  `,
})
class Board {
  readonly fx = inject(FxPlayer);

  constructor() {
    this.fx.attach(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement, () => 2);
  }
}

function attack(
  side: Side,
  attackerId: number,
  targetId: number | null,
  damageDealt: number,
  durationMs = 900,
  damageTaken = 0,
): Action {
  return { type: 'ATTACK', side, attackerId, targetId, damageDealt, damageTaken, durationMs };
}

describe('FxPlayer', () => {
  let animate: ReturnType<typeof vi.fn>;
  let fixture: ComponentFixture<Board>;
  let fx: FxPlayer;

  beforeEach(() => {
    animate = vi.fn(() => ({ cancel: vi.fn(), finished: Promise.resolve() }));
    Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: animate });
    // Each element sits at x = 100 × its id (the panel at 500), 50 px wide and tall.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const x = 100 * Number(this.dataset['instanceId'] ?? 5);
      return new DOMRect(x, 200, 50, 50);
    });
    vi.useFakeTimers();
    fixture = TestBed.createComponent(Board);
    fx = fixture.componentInstance.fx;
    fixture.detectChanges();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Reflect.deleteProperty(HTMLElement.prototype, 'animate');
    Reflect.deleteProperty(window, 'matchMedia');
  });

  function advance(ms: number): void {
    vi.advanceTimersByTime(ms);
    fixture.detectChanges();
  }

  function roles(): Record<string, string> {
    return Object.fromEntries([...fx.cues()].map(([key, cue]) => [key, cue.role]));
  }

  function floats(): string[] {
    return Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('app-damage-floats .float'),
    ).map((f) => f.textContent?.trim() ?? '');
  }

  it('plays the actions back-to-back, each in its durationMs slot', () => {
    fx.play([attack('PLAYER', 1, 2, 1, 900), attack('OPPONENT', 4, 3, 2, 600)], {
      before: null,
      apply: () => undefined,
    });
    fixture.detectChanges();

    expect(roles()).toEqual({ 'PLAYER:1': 'lunge', 'OPPONENT:2': 'hit' });
    // The lunge vector is in board px: the screen distance divided by the zoom (2).
    expect(fx.cue('PLAYER', 1)?.vector).toEqual({ x: 50, y: 0 });
    advance(899);
    expect(roles()).toEqual({ 'PLAYER:1': 'lunge', 'OPPONENT:2': 'hit' });
    advance(1);
    expect(roles()).toEqual({ 'OPPONENT:4': 'lunge', 'PLAYER:3': 'hit' });
    expect(fx.playing()).toBe(true);
    advance(600);
    expect(roles()).toEqual({});
    expect(fx.playing()).toBe(false);
  });

  it('applies the next state at the first impact', () => {
    const apply = vi.fn();
    fx.play(
      [
        // No impact: the budget did not rise.
        { type: 'BUDGET', side: 'PLAYER', current: 3, max: 3, previous: 3, durationMs: 600 },
        attack('PLAYER', 1, 2, 3),
      ],
      {
        before: null,
        apply,
      },
    );

    advance(600 + 179);
    expect(apply).not.toHaveBeenCalled();
    expect(floats()).toEqual([]);
    advance(1);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(floats()).toEqual(['−3']);
    advance(2000);
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('applies at once when no action has an impact', () => {
    const apply = vi.fn();
    fx.play(
      [{ type: 'BUDGET', side: 'PLAYER', current: 3, max: 3, previous: 3, durationMs: 500 }],
      {
        before: null,
        apply,
      },
    );

    expect(apply).toHaveBeenCalledTimes(1);
    expect(fx.playing()).toBe(true);
  });

  it('calls done after the sum of the durations', () => {
    const done = vi.fn();
    fx.play(
      [
        attack('PLAYER', 1, 2, 1, 900),
        { type: 'DEFEATED', side: 'OPPONENT', instanceId: 2, durationMs: 0 },
        attack('PLAYER', 3, null, 1, 600),
      ],
      {
        before: null,
        apply: () => undefined,
        done,
      },
    );

    advance(1499);
    expect(done).not.toHaveBeenCalled();
    advance(1);
    expect(done).toHaveBeenCalledTimes(1);
    expect(fx.playing()).toBe(false);
  });

  it('delays a defeated character leaving with the state until its impact', () => {
    const bolt = (instanceId: number): Action => ({
      type: 'EFFECT',
      side: 'PLAYER',
      sourceInstanceId: 9,
      kind: 'DAMAGE',
      scope: 'TARGET',
      amount: 3,
      targets: [{ instanceId, side: 'OPPONENT', delta: -3 }],
      durationMs: 750,
    });
    let delay = -1;
    fx.play(
      [bolt(2), bolt(4), { type: 'DEFEATED', side: 'OPPONENT', instanceId: 4, durationMs: 0 }],
      { before: null, apply: () => (delay = fx.impactMs()) },
    );
    // The first bolt lands at 420 ms and applies the state; the second one lands 750 ms later.
    expect(delay).toBe(-1);
    advance(420);
    expect(delay).toBe(750);

    delay = -1;
    fx.play(
      [
        attack('PLAYER', 1, 2, 3),
        { type: 'DEFEATED', side: 'OPPONENT', instanceId: 2, durationMs: 0 },
      ],
      {
        before: null,
        apply: () => (delay = fx.impactMs()),
      },
    );
    advance(180);
    expect(delay).toBe(0);
  });

  it('applies a play at its hand-off, or when the effect of the card lands', () => {
    const apply = vi.fn();
    const play: Action = {
      type: 'PLAY',
      side: 'OPPONENT',
      instanceId: 30,
      card: {
        cardId: 'neu-deadline',
        faction: 'neutral',
        type: 'EVENT',
        name: 'Deadline',
        cost: 3,
        ability: null,
        attack: null,
        health: null,
        text: '',
        effects: [],
        duration: 0,
      },
      durationMs: 1150,
    };
    const done = vi.fn();
    fx.play(
      [{ type: 'BUDGET', side: 'PLAYER', current: 3, max: 3, previous: 3, durationMs: 600 }, play],
      {
        before: null,
        apply,
        done,
      },
    );
    advance(600 + 1149);
    expect(apply).not.toHaveBeenCalled();
    advance(1);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledTimes(1);

    apply.mockClear();
    fx.play(
      [
        play,
        {
          type: 'EFFECT',
          side: 'OPPONENT',
          sourceInstanceId: 30,
          kind: 'PLAYER_DAMAGE',
          scope: 'OPPONENT',
          amount: 3,
          targets: [{ instanceId: null, side: 'PLAYER', delta: -3 }],
          durationMs: 750,
        },
      ],
      { before: null, apply },
    );
    advance(1150);
    expect(apply).not.toHaveBeenCalled();
    advance(420);
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('cues an expired trap to break free and applies the state after it', () => {
    const apply = vi.fn();
    fx.play(
      [
        {
          type: 'EXPIRED',
          side: 'PLAYER',
          instanceId: 40,
          targetId: 2,
          trap: true,
          durationMs: 500,
        },
      ],
      { before: null, apply },
    );
    fixture.detectChanges();

    expect(roles()).toEqual({ 'OPPONENT:2': 'break-free' });
    expect(apply).not.toHaveBeenCalled();
    advance(500);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(roles()).toEqual({});
  });

  it('uses the rects captured before the request over the board', () => {
    fx.play([attack('PLAYER', 1, null, 2)], {
      before: null,
      apply: () => undefined,
      rects: new Map([[fxKey('PLAYER', 1), new DOMRect(0, 400, 50, 50)]]),
    });

    // From (25, 425) to the panel's centre (525, 225), halved by the zoom.
    expect(fx.cue('PLAYER', 1)?.vector).toEqual({ x: 250, y: -100 });
    expect(roles()).toEqual({ 'PLAYER:1': 'lunge', 'OPPONENT:panel': 'hit' });
  });

  it('cancel stops the timers, the cues and the floats', () => {
    const apply = vi.fn();
    const done = vi.fn();
    fx.play([attack('PLAYER', 1, 2, 2), attack('PLAYER', 3, 4, 2)], { before: null, apply, done });
    advance(180);
    expect(floats()).toEqual(['−2']);

    fx.cancel();
    fixture.detectChanges();
    expect(roles()).toEqual({});
    expect(floats()).toEqual([]);
    expect(fx.playing()).toBe(false);
    advance(5000);
    expect(roles()).toEqual({});
    expect(apply).toHaveBeenCalledTimes(1);
    expect(done).not.toHaveBeenCalled();
  });

  it('animates the cues', () => {
    fx.play([attack('PLAYER', 1, 2, 2)], { before: null, apply: () => undefined });
    fixture.detectChanges();

    expect(animate).toHaveBeenCalledTimes(2);
  });

  it('under reduced motion moves nothing but keeps the cues, the floats and the timing', () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({ matches: query.includes('reduce') }),
    });
    const apply = vi.fn();
    const done = vi.fn();
    fx.play([attack('PLAYER', 1, 2, 2, 900, 1)], { before: null, apply, done });
    fixture.detectChanges();

    expect(roles()).toEqual({ 'PLAYER:1': 'lunge', 'OPPONENT:2': 'hit' });
    advance(180);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(floats()).toEqual(['−2', '−1']);
    advance(719);
    expect(done).not.toHaveBeenCalled();
    advance(1);
    expect(done).toHaveBeenCalledTimes(1);
    expect(animate).not.toHaveBeenCalled();
  });

  it('lets the floats of a finished sequence rise out while the next one plays', () => {
    fx.play([attack('PLAYER', 1, 2, 2, 300)], { before: null, apply: () => undefined });
    advance(300);
    fx.play([attack('PLAYER', 3, 4, 1, 900)], { before: null, apply: () => undefined });
    fixture.detectChanges();
    expect(floats()).toEqual(['−2']);

    advance(180);
    expect(floats()).toEqual(['−2', '−1']);
    advance(900);
    expect(floats()).toEqual([]);
  });
});
