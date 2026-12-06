import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LANGUAGE_STORAGE_KEY, LanguageService } from '../../i18n/language.service';
import { provideTestDialog } from '../../testing/dialog-test-helper';
import { TutorialProgress } from '../../tutorial/tutorial-progress';
import { TutorialPrompt } from './tutorial-prompt';

describe('TutorialPrompt', () => {
  provideTestDialog();

  let fixture: ComponentFixture<TutorialPrompt>;

  beforeEach(async () => {
    // Polish before LanguageService is created (jsdom reports navigator.language = en-US).
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'pl');
    fixture = TestBed.createComponent(TutorialPrompt);
    await fixture.whenStable();
  });

  afterEach(() => {
    localStorage.clear();
  });

  function dialog(): HTMLDialogElement {
    return (fixture.nativeElement as HTMLElement).querySelector('dialog')!;
  }

  function button(selector: '.play' | '.skip'): HTMLButtonElement {
    return dialog().querySelector<HTMLButtonElement>(`button${selector}`)!;
  }

  it('opens as a modal with the mentor, the offer and both choices, in Polish', () => {
    expect(dialog().open).toBe(true);
    expect(dialog().getAttribute('aria-label')).toBe('Pierwszy raz? Pokażę Ci, jak grać');
    expect(dialog().querySelector('app-talking-head')?.classList).toContain('dialog');
    expect(dialog().querySelector('h2')?.textContent?.trim()).toBe(
      'Pierwszy raz? Pokażę Ci, jak grać',
    );
    expect(dialog().textContent).toContain('Krótka partia z przewodnikiem');
    expect(button('.play').textContent?.trim()).toBe('Zagraj w samouczek');
    expect(button('.play').classList).toContain('btn-primary');
    expect(button('.skip').textContent?.trim()).toBe('Pomiń');
    expect(button('.skip').classList).toContain('btn-ghost');
  });

  it('marks the tutorial done and closes on Skip', () => {
    const played = vi.fn();
    fixture.componentInstance.play.subscribe(played);

    button('.skip').click();

    expect(TestBed.inject(TutorialProgress).done()).toBe(true);
    expect(dialog().open).toBe(false);
    expect(played).not.toHaveBeenCalled();
  });

  it('marks the tutorial done on Escape (the cancel event)', () => {
    dialog().dispatchEvent(new Event('cancel'));

    expect(TestBed.inject(TutorialProgress).done()).toBe(true);
  });

  it('closes and emits play on Play, without marking the tutorial done', () => {
    const played = vi.fn();
    fixture.componentInstance.play.subscribe(played);

    button('.play').click();

    expect(played).toHaveBeenCalledTimes(1);
    expect(dialog().open).toBe(false);
    expect(TestBed.inject(TutorialProgress).done()).toBe(false);
  });

  it('switches its texts live to English', async () => {
    TestBed.inject(LanguageService).setLanguage('en');
    await fixture.whenStable();

    expect(dialog().getAttribute('aria-label')).toBe('New here? Let me show you around');
    expect(button('.play').textContent?.trim()).toBe('Play the tutorial');
    expect(button('.skip').textContent?.trim()).toBe('Skip');
  });
});
