import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';

@Component({ selector: 'app-stub', template: '<p>screen</p>' })
class Stub {}

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([
          { path: '', component: Stub },
          { path: 'match', component: Stub },
        ]),
      ],
    }).compileComponents();
  });

  it('renders only the router outlet: no shell header on / or /match', async () => {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    const compiled = fixture.nativeElement as HTMLElement;

    for (const url of ['/', '/match']) {
      await router.navigateByUrl(url);
      await fixture.whenStable();
      expect(compiled.querySelector('router-outlet')).not.toBeNull();
      expect(compiled.querySelector('app-stub')?.textContent).toBe('screen');
      expect(compiled.querySelector('header')).toBeNull();
      expect(compiled.querySelector('h1')).toBeNull();
      expect(compiled.querySelector('app-language-switch')).toBeNull();
    }
  });

  it('no route asks for a fullscreen flag: every screen owns the full viewport', () => {
    expect(routes.every((route) => route.data === undefined)).toBe(true);
  });
});
