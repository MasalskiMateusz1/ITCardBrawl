import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { LANGUAGE_STORAGE_KEY } from '../../i18n/language.service';
import { Rematch } from './rematch';

describe('Rematch', () => {
  beforeEach(() => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'pl');
    TestBed.configureTestingModule({
      imports: [Rematch],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
  });

  afterEach(() => {
    localStorage.clear();
    TestBed.inject(HttpTestingController).verify();
  });

  it('goes back to the lobby even when withdrawing the live offer fails', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(Rematch);
    fixture.componentRef.setInput('match', {
      matchId: 'old',
      mode: 'PVP',
      rematch: { state: 'OFFERED', byMe: true, reason: null, factionId: 'testers' },
    });
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const leave = Array.from(root.querySelectorAll('button')).find(
      button => button.textContent.trim() === 'Wróć do lobby',
    )!;
    leave.click();
    expect(navigate).not.toHaveBeenCalled();
    const request = TestBed.inject(HttpTestingController).expectOne('/api/matches/old/rematch?leaving=true');
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { status: 404, statusText: 'Not Found' });
    expect(navigate).toHaveBeenCalledWith('/');
  });
});
