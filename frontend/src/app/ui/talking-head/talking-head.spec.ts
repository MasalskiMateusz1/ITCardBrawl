import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TalkingHead, TalkingHeadPlacement } from './talking-head';

@Component({
  imports: [TalkingHead],
  template: `
    <app-talking-head [heading]="heading()" [placement]="placement()">
      Budget pays for cards.
      <button type="button" talkingHeadActions>Got it</button>
    </app-talking-head>
  `,
})
class Host {
  readonly heading = signal<string | undefined>('Hello');
  readonly placement = signal<TalkingHeadPlacement>('dialog');
}

describe('TalkingHead', () => {
  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const head = (fixture.nativeElement as HTMLElement).querySelector('app-talking-head')!;
    return { fixture, head };
  }

  it('renders the portrait, the heading, the projected text and the actions', async () => {
    const { head } = await render();

    expect(head.querySelector('.portrait')?.getAttribute('aria-hidden')).toBe('true');
    expect(head.querySelector('h2.heading')?.textContent?.trim()).toBe('Hello');
    expect(head.querySelector('.text .body')?.textContent?.trim()).toBe('Budget pays for cards.');
    expect(head.querySelector('.actions button')?.textContent?.trim()).toBe('Got it');
    expect(head.querySelector('.body button')).toBeNull();
  });

  it('carries the placement as a class and announces the text only on the board', async () => {
    const { fixture, head } = await render();
    expect(head.classList).toContain('dialog');
    expect(head.querySelector('.text')?.hasAttribute('role')).toBe(false);

    fixture.componentInstance.placement.set('board');
    await fixture.whenStable();

    expect(head.classList).toContain('board');
    expect(head.classList).not.toContain('dialog');
    expect(head.querySelector('.text')?.getAttribute('role')).toBe('status');
  });

  it('renders no heading without one', async () => {
    const { fixture, head } = await render();

    fixture.componentInstance.heading.set(undefined);
    await fixture.whenStable();

    expect(head.querySelector('.heading')).toBeNull();
  });
});
