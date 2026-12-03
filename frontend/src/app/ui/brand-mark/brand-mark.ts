import { Component, inject, input } from '@angular/core';
import { LanguageService } from '../../i18n/language.service';

export type BrandMarkSize = 'md' | 'lg';

/**
 * The game's brand: the "</>" tile in the developers accent and the "ITCard" + "Brawl" wordmark,
 * "Brawl" in the testers accent (Login.dc.html:49-52, Main.dc.html:26-29). `md` sits in a screen
 * header, `lg` on the sign-in screen. Not a heading and not a link: the screen owns its h1.
 */
@Component({
  selector: 'app-brand-mark',
  styleUrl: './brand-mark.css',
  templateUrl: './brand-mark.html',
  host: { '[class]': 'size()' },
})
export class BrandMark {
  protected readonly texts = inject(LanguageService).texts;

  readonly size = input<BrandMarkSize>('md');
}
