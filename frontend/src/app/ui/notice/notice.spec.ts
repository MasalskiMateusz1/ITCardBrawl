import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Notice, NoticeKind } from './notice';

@Component({
  imports: [Notice],
  template: `<app-notice [kind]="kind()">Wylogowano.</app-notice>`,
})
class Host {
  readonly kind = signal<NoticeKind>('info');
}

describe('Notice', () => {
  let fixture: ComponentFixture<Host>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [Host] }).compileComponents();
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
  });

  function notice(): HTMLElement {
    return (fixture.nativeElement as HTMLElement).querySelector('app-notice') as HTMLElement;
  }

  it('renders the projected text after a decorative icon', () => {
    expect(notice().textContent?.trim()).toBe('Wylogowano.');
    expect(notice().querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it.each<[NoticeKind, string]>([
    ['danger', 'alert'],
    ['warning', 'alert'],
    ['info', 'status'],
  ])('a %s notice has role %s and its kind class', async (kind, role) => {
    fixture.componentInstance.kind.set(kind);
    await fixture.whenStable();

    expect(notice().getAttribute('role')).toBe(role);
    expect(notice().classList).toContain(kind);
  });
});
