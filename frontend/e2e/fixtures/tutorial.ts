import type { MatchView, TutorialView } from '../../src/app/game/match';
import { midGame } from './mid-game';

/**
 * The mid-game board as a tutorial at `step`: the server offers only the step's moves, so every
 * hand card but `playable` is greyed out and no character can attack. The scripted turns have no
 * turn limit, so there is no countdown.
 */
function tutorialBoard(playable: number | null, tutorial: TutorialView): MatchView {
  return {
    ...midGame,
    matchId: 'e2e-tutorial',
    mode: 'TUTORIAL',
    turn: { ...midGame.turn, timeLimitSeconds: null },
    player: {
      ...midGame.player,
      hand: midGame.player.hand.map((card) => ({
        ...card,
        playable: card.instanceId === playable,
        targets: [],
      })),
      board: midGame.player.board.map((c) => ({ ...c, canAttack: false, attackTargets: [] })),
    },
    tutorial,
  };
}

/**
 * Round 1, first step: play the Junior Developer (Rush). The mentor explains the budget, which is
 * highlighted with the card; End turn is disabled until the round's end-turn step.
 */
export const tutorialBudgetStep: MatchView = tutorialBoard(101, {
  step: 'BUDGET_AND_RUSH',
  highlights: [
    { kind: 'BUDGET', instanceId: null },
    { kind: 'HAND_CARD', instanceId: 101 },
  ],
  endTurnAllowed: false,
  params: { round: 1, card: 'Junior Developer', budget: 5 },
});

/**
 * Round 1, last step: nothing left to play; End turn is enabled and highlighted, with the active
 * events column whose countdown the end of the turn moves on.
 */
export const tutorialEndTurnStep: MatchView = tutorialBoard(null, {
  step: 'END_TURN',
  highlights: [
    { kind: 'END_TURN', instanceId: null },
    { kind: 'EVENTS', instanceId: null },
  ],
  endTurnAllowed: true,
  params: { round: 1, draw: 1, budgetGrowth: 1 },
});
