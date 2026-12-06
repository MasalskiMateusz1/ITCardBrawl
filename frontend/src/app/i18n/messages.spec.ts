import { TUTORIAL_STEPS, TutorialParams } from '../game/match';
import { en } from './en';
import { Messages } from './messages';
import { pl } from './pl';

/** Every param a step can carry, as the server would send them. */
const PARAMS: TutorialParams = {
  round: 1,
  card: 'Junior Developer',
  target: 'Tester manualny',
  budget: 4,
  amount: 2,
  turns: 2,
  onPlayCard: 'Stażysta QA',
  overtimeCard: 'Tester automatyczny',
  trapped: 'Full-stack Developer',
  draw: 1,
  budgetGrowth: 1,
};

describe('Messages', () => {
  describe.each<[string, Messages]>([
    ['pl', pl],
    ['en', en],
  ])('tutorial steps in %s', (_, messages) => {
    it('has a text for exactly the backend TutorialStep ids', () => {
      expect(Object.keys(messages.tutorial.steps).sort()).toEqual([...TUTORIAL_STEPS].sort());
    });

    it.each(TUTORIAL_STEPS)('renders %s with its params, and without any', (step) => {
      const line = messages.tutorial.steps[step];

      for (const params of [PARAMS, {}]) {
        const text = line(params);
        expect(text.trim().length).toBeGreaterThan(0);
        expect(text).not.toContain('undefined');
      }
    });
  });

  it('takes card names and rule numbers from the params, never from literals', () => {
    expect(en.tutorial.steps.END_TURN({ draw: 2, budgetGrowth: 3 })).toContain(
      'you draw 2 cards and your budget grows by 3',
    );
    expect(pl.tutorial.steps.END_TURN({ draw: 2, budgetGrowth: 3 })).toContain(
      'dobierzesz 2 karty, a Twój budżet urośnie o 3',
    );
    expect(en.tutorial.steps.BUDGET_AND_RUSH({ card: 'Junior Developer', budget: 4 })).toContain(
      'You have 4 to spend this turn. Play Junior Developer',
    );
    expect(pl.tutorial.steps.TARGETED_EVENT({ card: 'git push --force', amount: 3 })).toContain(
      '„git push --force”',
    );
    expect(pl.tutorial.steps.TARGETED_EVENT({ amount: 5 })).toContain('zadać 5 obrażeń');
  });
});
