import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LANGUAGE_STORAGE_KEY } from '../../i18n/language.service';
import { BrandMark } from './brand-mark';

describe('BrandMark', () => {
  let fixture: ComponentFixture<BrandMark>;

  beforeEach(async () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'pl');
    await TestBed.configureTestingModule({ imports: [BrandMark] }).compileComponents();
    fixture = TestBed.createComponent(BrandMark);
  });

  afterEach(() => {
    localStorage.clear();
  });

  function host(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  it('renders the decorative tile and the wordmark with its accented part, no heading or link', async () => {
    await fixture.whenStable();

    const tile = host().querySelector('.tile');
    expect(tile?.textContent?.trim()).toBe('</>');
    expect(tile?.getAttribute('aria-hidden')).toBe('true');
    expect(host().querySelector('.wordmark')?.textContent?.trim()).toBe('ITCardBrawl');
    expect(host().querySelector('.wordmark .accent')?.textContent?.trim()).toBe('Brawl');
    expect(host().querySelector('h1, h2, h3, a')).toBeNull();
  });

  it('is md by default and lg on request', async () => {
    await fixture.whenStable();
    expect(host().classList).toContain('md');

    fixture.componentRef.setInput('size', 'lg');
    await fixture.whenStable();
    expect(host().classList).toContain('lg');
    expect(host().classList).not.toContain('md');
  });
});
