import { Component, computed, inject, input } from '@angular/core';
import { CardFace, Side } from '../../game/match';
import { LanguageService } from '../../i18n/language.service';
import { Card } from '../../ui/card/card';
import { CardBack } from '../../ui/card-back/card-back';
import { Box, Point, arcPath } from './geometry';

/**
 * A played card shown face-up: it flies from `from` (an offset from `at`, screen px) to `at` (the
 * board centre) in `travelMs`, holds, and hands off after `ms` (its slot, or while its effects fly from it).
 */
export type RevealSprite = {
  key: string;
  kind: 'reveal';
  side: Side;
  instanceId: number;
  card: CardFace;
  at: Point;
  from: Point;
  travelMs: number;
  ms: number;
};

/**
 * A projectile from `from` to `to` (screen px) arriving after `ms`: a damage bolt or a trap orb
 * along the arc, or a heal beam along the straight line.
 */
export type ProjectileSprite = {
  key: string;
  kind: 'bolt' | 'orb' | 'beam';
  from: Point;
  to: Point;
  ms: number;
};

/** A band sweeping across a zone (`box`, screen px) in `ms`, in the damage or heal colour. */
export type SweepSprite = {
  key: string;
  kind: 'sweep';
  box: Box;
  tone: 'damage' | 'heal';
  ms: number;
};

/** An impact around a target (`box`, screen px): a trap's chain ring, or a heal's sparkles. */
export type ImpactSprite = { key: string; kind: 'ring' | 'sparkles'; box: Box };

/**
 * A card back drawn by the opponent: it flies from `from` (an offset from the centre of `box`, its
 * deck pile) into `box`, its slot in the opponent's hand (screen px), in `ms`.
 */
export type DrawSprite = { key: string; kind: 'draw'; box: Box; from: Point; ms: number };

/** One transient element the FX overlay draws, in screen px. `key` tells two sprites apart. */
export type FxSprite = RevealSprite | ProjectileSprite | SweepSprite | ImpactSprite | DrawSprite;

/** How many sparkles rise from a healed target. */
const SPARKLES = [0, 1, 2, 3, 4, 5];

/**
 * The table's FX overlay: what `FxPlayer.overlay` holds, drawn above the aim arrow and below the
 * floating numbers. Fixed to the viewport, click-through and hidden from assistive tech: the
 * battle log is the accessible record of the moves. Under reduced motion nothing travels: the
 * reveal shows at the centre, projectiles, drawn cards and the sweep's band are not drawn, impacts
 * show in place.
 */
@Component({
  imports: [Card, CardBack],
  selector: 'app-fx-layer',
  styleUrl: './fx-layer.css',
  templateUrl: './fx-layer.html',
  host: { 'aria-hidden': 'true' },
})
export class FxLayer {
  readonly sprites = input<FxSprite[]>([]);

  protected readonly sparkles = SPARKLES;
  protected readonly texts = inject(LanguageService).texts;
  protected readonly reveals = computed(() => this.sprites().filter(isReveal));
  protected readonly projectiles = computed(() => this.sprites().filter(isProjectile));
  protected readonly sweeps = computed(() => this.sprites().filter(isSweep));
  protected readonly impacts = computed(() => this.sprites().filter(isImpact));
  protected readonly draws = computed(() => this.sprites().filter(isDraw));

  protected arc(sprite: ProjectileSprite): string {
    return arcPath(sprite.from, sprite.to);
  }

  /** The CSS motion path of a projectile's head: the same arc as its trail. */
  protected motionPath(sprite: ProjectileSprite): string {
    return `path('${this.arc(sprite)}')`;
  }
}

function isReveal(sprite: FxSprite): sprite is RevealSprite {
  return sprite.kind === 'reveal';
}

function isProjectile(sprite: FxSprite): sprite is ProjectileSprite {
  return sprite.kind === 'bolt' || sprite.kind === 'orb' || sprite.kind === 'beam';
}

function isSweep(sprite: FxSprite): sprite is SweepSprite {
  return sprite.kind === 'sweep';
}

function isImpact(sprite: FxSprite): sprite is ImpactSprite {
  return sprite.kind === 'ring' || sprite.kind === 'sparkles';
}

function isDraw(sprite: FxSprite): sprite is DrawSprite {
  return sprite.kind === 'draw';
}
