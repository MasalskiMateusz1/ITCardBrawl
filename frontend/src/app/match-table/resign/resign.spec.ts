import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LANGUAGE_STORAGE_KEY, LanguageService } from '../../i18n/language.service';
import { Resign } from './resign';

@Component({
  imports: [Resign],
  template: `<app-resign [disabled]="disabled()" (resigned)="resigned = resigned + 1" />`,
})
class Host {
  readonly disabled = signal(false);
  resigned = 0;
}

describe('Resign', () => {
  beforeEach(async () => {
    // Polish before LanguageService is created (jsdom reports navigator.language = en-US).
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'pl');
    await TestBed.configureTestingModule({ imports: [Host] }).compileComponents();
  });

  afterEach(() => {
    localStorage.clear();
  });

  async function render(): Promise<ComponentFixture<Host>> {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    return fixture;
  }

  function element(fixture: ComponentFixture<Host>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function text(found: Element | null): string {
    return found?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  function opener(fixture: ComponentFixture<Host>): HTMLButtonElement {
    return element(fixture).querySelector<HTMLButtonElement>('button.resign')!;
  }

  async function ask(fixture: ComponentFixture<Host>): Promise<HTMLElement> {
    opener(fixture).click();
    await fixture.whenStable();
    return element(fixture).querySelector<HTMLElement>('.resign-overlay')!;
  }

  it('asks before resigning: the button only opens the confirm step', async () => {
    const fixture = await render();
    expect(text(opener(fixture))).toBe('Poddaj partię');
    expect(element(fixture).querySelector('.resign-overlay')).toBeNull();

    const overlay = await ask(fixture);

    expect(overlay.getAttribute('role')).toBe('dialog');
    expect(text(overlay.querySelector('h2'))).toBe('Poddać partię?');
    expect(text(overlay.querySelector('.resign-text'))).toBe('Przeciwnik wygra tę partię.');
    expect(text(overlay.querySelector('.resign-confirm'))).toBe('Tak, poddaję');
    expect(text(overlay.querySelector('.resign-cancel'))).toBe('Graj dalej');
    expect(fixture.componentInstance.resigned).toBe(0);
  });

  it('emits once on confirm and closes the confirm step', async () => {
    const fixture = await render();
    const overlay = await ask(fixture);

    overlay.querySelector<HTMLButtonElement>('.resign-confirm')!.click();
    await fixture.whenStable();

    expect(fixture.componentInstance.resigned).toBe(1);
    expect(element(fixture).querySelector('.resign-overlay')).toBeNull();
  });

  it('has no close button of its own: Graj dalej already keeps playing', async () => {
    const fixture = await render();
    const overlay = await ask(fixture);

    expect(overlay.querySelector('.overlay-close')).toBeNull();
    expect(overlay.querySelectorAll('button')).toHaveLength(2);
  });

  it('keeps playing with its button or Escape, focusing the resign button', async () => {
    const fixture = await render();
    const close = [
      (overlay: HTMLElement) => overlay.querySelector<HTMLButtonElement>('.resign-cancel')!.click(),
      (overlay: HTMLElement) =>
        overlay.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    ];

    for (const closeWith of close) {
      closeWith(await ask(fixture));
      await fixture.whenStable();

      expect(element(fixture).querySelector('.resign-overlay')).toBeNull();
      expect(document.activeElement).toBe(opener(fixture));
    }
    expect(fixture.componentInstance.resigned).toBe(0);
  });

  it('cannot resign while a move is in flight', async () => {
    const fixture = await render();
    const overlay = await ask(fixture);

    fixture.componentInstance.disabled.set(true);
    await fixture.whenStable();

    expect(opener(fixture).disabled).toBe(true);
    expect(overlay.querySelector<HTMLButtonElement>('.resign-confirm')!.disabled).toBe(true);
  });

  it('renders in English when English is chosen', async () => {
    TestBed.inject(LanguageService).setLanguage('en');
    const fixture = await render();

    const overlay = await ask(fixture);

    expect(text(opener(fixture))).toBe('Surrender');
    expect(text(overlay.querySelector('h2'))).toBe('Surrender this match?');
    expect(text(overlay.querySelector('.resign-confirm'))).toBe('Yes, surrender');
    expect(text(overlay.querySelector('.resign-cancel'))).toBe('Keep playing');
  });
});
