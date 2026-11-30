import { CUSTOM_ELEMENTS_SCHEMA, Component, ElementRef, inject, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Action, CardFace, EffectKind, EffectScope, Hit, Side } from '../../game/match';
import { DamageFloats, FxDirective } from './attack-fx';
import { FxLayer, FxSprite } from './fx-layer';
import { FxPlayer, fxHandKey } from './fx-player';
import { arcPath, centre } from './geometry';

@Component({
  imports: [FxLayer],
  template: `<app-fx-layer [sprites]="sprites()" />`,
})
class Host {
  readonly sprites = signal<FxSprite[]>([]);
}

/**
 * A board with two characters per side, both status panels and the turn bar, played by its own
 * FxPlayer into the overlay and the floating numbers.
 */
@Component({
  imports: [DamageFloats, FxDirective, FxLayer],
  providers: [FxPlayer],
  // The status panel is only a lookup target here.
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <section class="zone opponent">
      <ul class="board">
        <li class="character" data-instance-id="2" [appFx]="fx.cue('OPPONENT', 2)"></li>
        <li class="character" data-instance-id="4" [appFx]="fx.cue('OPPONENT', 4)"></li>
      </ul>
    </section>
    <div class="turn-bar"></div>
    <section class="zone player">
      <ul class="board">
        <li class="character" data-instance-id="1" [appFx]="fx.cue('PLAYER', 1)"></li>
        <li class="character" data-instance-id="3" [appFx]="fx.cue('PLAYER', 3)"></li>
      </ul>
    </section>
    <app-status-panel class="status opponent" [appFx]="fx.cue('OPPONENT', null)" />
    <app-status-panel class="status player" [appFx]="fx.cue('PLAYER', null)" />
    <app-fx-layer [sprites]="fx.overlay()" />
    <app-damage-floats [floats]="fx.floats()" />
  `,
})
class Board {
  readonly fx = inject(FxPlayer);

  constructor() {
    this.fx.attach(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement, () => 1);
  }
}

/** Where each element sits: characters at x = 100 × id, the rest at x = 1000 (50 px boxes). */
function rectOf(element: HTMLElement): DOMRect {
  const id = element.dataset['instanceId'];
  return new DOMRect(id === undefined ? 1000 : 100 * Number(id), 200, 50, 50);
}

const FACE: CardFace = {
  cardId: 'dev-force-push',
  faction: 'developers',
  type: 'EVENT',
  name: 'Force push',
  cost: 2,
  attack: null,
  health: null,
  ability: null,
  text: 'Nadpisuje historię.',
  effects: ['Zadaj 3 obrażenia wybranej postaci'],
  duration: 0,
};

function effect(
  kind: EffectKind,
  scope: EffectScope,
  targets: Hit[],
  durationMs: number,
  side: Side = 'PLAYER',
): Action {
  return { type: 'EFFECT', side, sourceInstanceId: 9, kind, scope, amount: 3, targets, durationMs };
}

describe('FxLayer', () => {
  async function render(sprites: FxSprite[]): Promise<ComponentFixture<Host>> {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.sprites.set(sprites);
    await fixture.whenStable();
    return fixture;
  }

  function layer(fixture: ComponentFixture<Host>): HTMLElement {
    return (fixture.nativeElement as HTMLElement).querySelector('app-fx-layer')!;
  }

  it('is hidden from assistive tech and draws nothing without sprites', async () => {
    const fixture = await render([]);

    expect(layer(fixture).getAttribute('aria-hidden')).toBe('true');
    expect(layer(fixture).querySelectorAll('.sprite').length).toBe(0);
  });

  it('draws a bolt along the arc between its ends, with a head on the same path', async () => {
    const from = { x: 10, y: 300 };
    const to = { x: 410, y: 100 };
    const fixture = await render([{ key: 'a', kind: 'bolt', from, to, ms: 400 }]);

    const paths = layer(fixture).querySelectorAll('path.bolt');
    expect(paths.length).toBe(1);
    expect(paths[0].getAttribute('d')).toBe(arcPath(from, to));
    expect(layer(fixture).querySelectorAll('.head.bolt').length).toBe(1);
  });

  describe('playing actions', () => {
    let fixture: ComponentFixture<Board>;
    let fx: FxPlayer;
    let element: HTMLElement;

    beforeEach(() => {
      Object.defineProperty(HTMLElement.prototype, 'animate', {
        configurable: true,
        value: vi.fn(() => ({ cancel: vi.fn(), finished: Promise.resolve() })),
      });
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement,
      ) {
        return rectOf(this);
      });
      vi.useFakeTimers();
      fixture = TestBed.createComponent(Board);
      fx = fixture.componentInstance.fx;
      element = fixture.nativeElement as HTMLElement;
      fixture.detectChanges();
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
      Reflect.deleteProperty(HTMLElement.prototype, 'animate');
    });

    function play(actions: Action[], rects?: Map<string, DOMRect>): void {
      fx.play(actions, { before: null, apply: () => undefined, rects });
      fixture.detectChanges();
    }

    function advance(ms: number): void {
      vi.advanceTimersByTime(ms);
      fixture.detectChanges();
    }

    function overlay(): HTMLElement {
      return element.querySelector('app-fx-layer')!;
    }

    function floats(): string[] {
      return Array.from(element.querySelectorAll('app-damage-floats .float')).map(
        (f) => `${f.classList.contains('heal') ? 'heal' : 'damage'} ${f.textContent?.trim()}`,
      );
    }

    /** The board centre: the turn bar's centre. */
    const CENTRE = { x: 1025, y: 225 };

    it('reveals a played card face-up with its face data, flying from the captured hand slot', () => {
      play(
        [{ type: 'PLAY', side: 'PLAYER', instanceId: 7, card: FACE, durationMs: 1150 }],
        new Map([[fxHandKey(7), new DOMRect(300, 600, 100, 140)]]),
      );

      const card = overlay().querySelector('.reveal app-card');
      expect(card).not.toBeNull();
      expect(card?.getAttribute('data-faction')).toBe('developers');
      expect(card?.textContent).toContain('Force push');
      expect(card?.textContent).toContain('Zadaj 3 obrażenia wybranej postaci');
      const reveal = overlay().querySelector<HTMLElement>('.reveal')!;
      expect(reveal.style.left).toBe(`${CENTRE.x}px`);
      expect(reveal.style.getPropertyValue('--from-x')).toBe(`${350 - CENTRE.x}px`);
      expect(fx.revealing('PLAYER', 7)).toBe(true);

      advance(1150);
      expect(overlay().querySelector('.reveal')).toBeNull();
      expect(fx.revealing('PLAYER', 7)).toBe(false);
    });

    it("shows a revealed character's ability, so it can be read without zooming", () => {
      play([
        {
          type: 'PLAY',
          side: 'OPPONENT',
          instanceId: 8,
          card: {
            ...FACE,
            cardId: 'dev-junior',
            type: 'CHARACTER',
            name: 'Junior Dev',
            attack: 2,
            health: 1,
            ability: { keyword: 'RUSH', text: 'Może atakować w turze zagrania' },
            effects: [],
            duration: null,
          },
          durationMs: 1150,
        },
      ]);

      const card = overlay().querySelector('.reveal app-card');
      expect(card?.textContent).toContain('Może atakować w turze zagrania');
    });

    it('keeps the revealed card at the centre while its effect flies from it', () => {
      play([
        { type: 'PLAY', side: 'PLAYER', instanceId: 7, card: FACE, durationMs: 1150 },
        effect('DAMAGE', 'TARGET', [{ instanceId: 2, side: 'OPPONENT', delta: -3 }], 750),
      ]);

      advance(1150);
      const bolt = overlay().querySelector('path.bolt')!;
      expect(bolt).not.toBeNull();
      expect(overlay().querySelector('.reveal')).not.toBeNull();
      // Painted after the card, so the bolt flies over it rather than hidden behind it.
      expect(
        overlay().querySelector('.reveal')!.compareDocumentPosition(bolt) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(overlay().querySelector<HTMLElement>('.reveal')!.style.getPropertyValue('--ms')).toBe(
        '1900ms',
      );

      advance(420);
      expect(floats()).toEqual(['damage −3']);
      expect(overlay().querySelector('.reveal')).not.toBeNull();

      advance(330);
      expect(overlay().querySelector('.reveal')).toBeNull();
    });

    it('flies a damage bolt to the Hit, then hits it and shows the damage', () => {
      play([effect('DAMAGE', 'TARGET', [{ instanceId: 2, side: 'OPPONENT', delta: -3 }], 750)]);

      const bolt = overlay().querySelector('path.bolt');
      const target = centre(rectOf(element.querySelector('[data-instance-id="2"]')!));
      expect(bolt?.getAttribute('d')).toBe(arcPath(CENTRE, target));
      expect(floats()).toEqual([]);

      advance(420);
      expect(floats()).toEqual(['damage −3']);
      expect(fx.cue('OPPONENT', 2)?.role).toBe('hit');
    });

    it('flies a bolt to the hero panel for player damage', () => {
      play([
        effect(
          'PLAYER_DAMAGE',
          'OPPONENT',
          [{ instanceId: null, side: 'OPPONENT', delta: -4 }],
          750,
        ),
      ]);

      expect(overlay().querySelector('path.bolt')?.getAttribute('d')).toBe(
        arcPath(CENTRE, { x: 1025, y: 225 }),
      );
      advance(420);
      expect(fx.cue('OPPONENT', null)?.role).toBe('hit');
      expect(floats()).toEqual(['damage −4']);
    });

    it('flies a trap orb that bursts into a chain ring around the target, without a number', () => {
      play([effect('TRAP', 'TARGET', [{ instanceId: 4, side: 'OPPONENT', delta: 0 }], 850)]);

      expect(overlay().querySelectorAll('.head.orb').length).toBe(1);
      expect(overlay().querySelector('path.orb')).not.toBeNull();
      expect(overlay().querySelector('.ring')).toBeNull();

      advance(480);
      expect(overlay().querySelectorAll('.ring').length).toBe(1);
      expect(floats()).toEqual([]);
    });

    it('casts a heal beam to the target, then sparkles, a heal glow and a heal number', () => {
      play([effect('HEAL', 'TARGET', [{ instanceId: 1, side: 'PLAYER', delta: 4 }], 1000)]);

      const beam = overlay().querySelector('line.beam');
      expect(beam).not.toBeNull();
      expect(beam?.getAttribute('x2')).toBe('125');
      expect(overlay().querySelector('.sparkles')).toBeNull();

      advance(320);
      expect(overlay().querySelector('.sparkles')).not.toBeNull();
      expect(fx.cue('PLAYER', 1)?.role).toBe('heal');
      expect(floats()).toEqual(['heal +4']);
    });

    it('shows no number for a heal that changed nothing', () => {
      play([effect('HEAL', 'TARGET', [{ instanceId: 1, side: 'PLAYER', delta: 0 }], 1000)]);
      advance(1000);

      expect(floats()).toEqual([]);
    });

    it('sweeps each zone an area effect affects', () => {
      play([
        effect(
          'DAMAGE',
          'ALL_BOARDS',
          [
            { instanceId: 2, side: 'OPPONENT', delta: -1 },
            { instanceId: 1, side: 'PLAYER', delta: -1 },
          ],
          700,
        ),
      ]);
      expect(overlay().querySelectorAll('.sweep.damage').length).toBe(2);
      advance(700);

      play([effect('DAMAGE', 'ENEMY_BOARD', [], 700)]);
      expect(overlay().querySelectorAll('.sweep').length).toBe(1);
      advance(700);

      play([effect('HEAL', 'OWN_ALL', [{ instanceId: null, side: 'PLAYER', delta: 2 }], 700)]);
      expect(overlay().querySelectorAll('.sweep.heal').length).toBe(2);
    });

    it('hits each target of a sweep with its number as the band passes it', () => {
      play([
        effect(
          'DAMAGE',
          'ENEMY_ALL',
          [
            { instanceId: 2, side: 'OPPONENT', delta: -1 },
            { instanceId: null, side: 'OPPONENT', delta: -1 },
          ],
          700,
        ),
      ]);
      expect(overlay().querySelectorAll('.sweep').length).toBe(2);

      advance(490);
      expect(floats()).toEqual(['damage −1', 'damage −1']);
      expect(fx.cue('OPPONENT', 2)?.role).toBe('hit');
      expect(fx.cue('OPPONENT', null)?.role).toBe('hit');
    });

    it('fires an ability from its character: a bolt to the enemy hero', () => {
      play([
        {
          type: 'ABILITY',
          side: 'PLAYER',
          sourceInstanceId: 3,
          keyword: 'ON_PLAY_DAMAGE',
          targets: [{ instanceId: null, side: 'OPPONENT', delta: -2 }],
          durationMs: 750,
        },
      ]);

      expect(overlay().querySelector('path.bolt')?.getAttribute('d')).toBe(
        arcPath({ x: 325, y: 225 }, { x: 1025, y: 225 }),
      );
    });

    it('still beams a heal ability to its own hero when nothing changed (no Hit, no number)', () => {
      play([
        {
          type: 'ABILITY',
          side: 'PLAYER',
          sourceInstanceId: 3,
          keyword: 'HEAL',
          targets: [],
          durationMs: 750,
        },
      ]);

      expect(overlay().querySelector('.beam')).not.toBeNull();
      advance(750);
      expect(floats()).toEqual([]);
    });

    it('draws nothing for a modifier effect', () => {
      play([effect('ATTACK', 'TARGET', [], 0)]);

      expect(overlay().querySelectorAll('.sprite').length).toBe(0);
    });
  });
});
