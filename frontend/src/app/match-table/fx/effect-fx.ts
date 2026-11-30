import { Action, EffectScope, Hit, Side } from '../../game/match';

/**
 * How an effect or ability travels: a bolt along an arc (damage), an orb along an arc (a trap), a
 * straight beam (a single heal) or a band sweeping across each affected zone (area scopes).
 */
export type EffectLook = 'bolt' | 'orb' | 'beam' | 'sweep';

/** The colour family of an effect: damage (red), heal (green) or trap (violet). */
export type EffectTone = 'damage' | 'heal' | 'trap';

/** A zone an area effect sweeps over: a side's board, or its hero panel (`hero`). */
export type SweepZone = { side: Side; hero: boolean };

/** How long a drawn card flies from the deck into the hand (ms): the player's draw (hand-slot/). */
const DRAW_TRAVEL_MS = 600;

/** How long a reveal flies from its origin to the board centre, at most (ms); then it holds. */
const REVEAL_TRAVEL_MS = 350;
/** Share of the slot the reveal's flight may take when the slot is short. */
const REVEAL_TRAVEL_SHARE = 0.3;

/** Travel time of each look within its slot, at most (ms), and the share of a short slot. */
const TRAVEL: Record<EffectLook, { ms: number; share: number }> = {
  bolt: { ms: 420, share: 0.6 },
  orb: { ms: 480, share: 0.6 },
  beam: { ms: 320, share: 0.4 },
  sweep: { ms: 500, share: 0.7 },
};

const AREA_SCOPES: ReadonlySet<EffectScope> = new Set([
  'OWN_BOARD',
  'ENEMY_BOARD',
  'OWN_ALL',
  'ENEMY_ALL',
  'ALL_BOARDS',
]);

/**
 * The look of an `EFFECT` or `ABILITY` action, or `null` for those shown by the reveal only
 * (modifiers, draws, budget, and any action the server gives no time).
 */
export function effectLook(action: Action): EffectLook | null {
  if (action.durationMs <= 0) {
    return null;
  }
  if (action.type === 'ABILITY') {
    switch (action.keyword) {
      case 'ON_PLAY_DAMAGE':
      case 'OVERTIME':
        return 'bolt';
      case 'HEAL':
        return 'beam';
      default:
        return null;
    }
  }
  if (action.type !== 'EFFECT') {
    return null;
  }
  switch (action.kind) {
    case 'TRAP':
      return 'orb';
    case 'PLAYER_DAMAGE':
      return 'bolt';
    case 'DAMAGE':
      return AREA_SCOPES.has(action.scope) ? 'sweep' : 'bolt';
    case 'HEAL':
      return AREA_SCOPES.has(action.scope) ? 'sweep' : 'beam';
    default:
      return null;
  }
}

/**
 * The Hits an effect or ability is drawn to. An ability always aims at a hero (ON_PLAY_DAMAGE and
 * OVERTIME at the enemy's, HEAL at its own), but the server sends no Hit when nothing changed (a
 * heal at full HP): it still flies there, without a number.
 */
export function effectTargets(action: Action): Hit[] {
  if (action.type === 'EFFECT') {
    return action.targets;
  }
  if (action.type !== 'ABILITY') {
    return [];
  }
  if (action.targets.length > 0) {
    return action.targets;
  }
  const enemy: Side = action.side === 'PLAYER' ? 'OPPONENT' : 'PLAYER';
  return [{ instanceId: null, side: action.keyword === 'HEAL' ? action.side : enemy, delta: 0 }];
}

/** The colour family of an action with a look (see `effectLook`). */
export function effectTone(action: Action): EffectTone {
  if (action.type === 'EFFECT') {
    return action.kind === 'TRAP' ? 'trap' : action.kind === 'HEAL' ? 'heal' : 'damage';
  }
  return action.type === 'ABILITY' && action.keyword === 'HEAL' ? 'heal' : 'damage';
}

/** When a look lands within a slot of `durationMs`: the end of its travel (ms). */
export function travelMs(look: EffectLook, durationMs: number): number {
  const { ms, share } = TRAVEL[look];
  return Math.round(Math.min(ms, durationMs * share));
}

/** How long the opponent's draw of a slot of `durationMs` flies into its hand (ms). */
export function drawTravelMs(durationMs: number): number {
  return Math.min(DRAW_TRAVEL_MS, durationMs);
}

/** How long a reveal of a slot of `durationMs` flies to the board centre (ms). */
export function revealTravelMs(durationMs: number): number {
  return Math.round(Math.min(REVEAL_TRAVEL_MS, durationMs * REVEAL_TRAVEL_SHARE));
}

/**
 * The zones an area effect cast by `side` sweeps over: ENEMY_BOARD the enemy board, ALL_BOARDS
 * both boards, ENEMY_ALL the enemy board and hero, OWN_* the own board (and hero for OWN_ALL).
 */
export function sweepZones(side: Side, scope: EffectScope): SweepZone[] {
  const enemy: Side = side === 'PLAYER' ? 'OPPONENT' : 'PLAYER';
  switch (scope) {
    case 'ENEMY_BOARD':
      return [{ side: enemy, hero: false }];
    case 'ALL_BOARDS':
      return [
        { side: enemy, hero: false },
        { side, hero: false },
      ];
    case 'ENEMY_ALL':
      return [
        { side: enemy, hero: false },
        { side: enemy, hero: true },
      ];
    case 'OWN_BOARD':
      return [{ side, hero: false }];
    case 'OWN_ALL':
      return [
        { side, hero: false },
        { side, hero: true },
      ];
    default:
      return [];
  }
}
