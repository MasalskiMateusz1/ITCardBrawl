import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { GameService } from '../game/game.service';
import { AbilityKeyword, KeywordRule, RulesView } from '../game/match';
import { LanguageSwitch } from '../i18n/language-switch';
import { LanguageService } from '../i18n/language.service';
import { Card } from '../ui/card/card';
import { Notice } from '../ui/notice/notice';

/**
 * The order the keywords are listed in (Rules.dc.html); the API sends them in enum order. A keyword
 * missing here keeps its API order after these.
 */
const KEYWORD_ORDER: readonly AbilityKeyword[] = [
  'GUARD',
  'RUSH',
  'OVERTIME',
  'ON_PLAY_DAMAGE',
  'HEAL',
];

/**
 * The example card's parts, in legend order (1 = cost … 7 = flavour text): the legend number, the
 * selector inside `app-card` and where on that part its numbered badge sits. Attack and HP share
 * number 4, one badge on the outer side of each stat, so neither badge lands on the flavour line;
 * the flavour badge sits on the line's top corner, clear of the HP badge.
 */
const CARD_PARTS: readonly {
  number: number;
  selector: string;
  anchor: 'top-left' | 'top-right' | 'left' | 'right';
}[] = [
  { number: 1, selector: '.cost', anchor: 'top-left' },
  { number: 2, selector: '.name', anchor: 'right' },
  { number: 3, selector: '.art', anchor: 'right' },
  { number: 4, selector: '.stat.attack', anchor: 'left' },
  { number: 4, selector: '.stat.hp', anchor: 'right' },
  { number: 5, selector: '.type-line', anchor: 'right' },
  { number: 6, selector: '.body', anchor: 'right' },
  { number: 7, selector: '.text', anchor: 'top-right' },
];

/** A numbered badge on the example card, positioned relative to the card's wrapper. */
export type PartMarker = { number: number; x: number; y: number };

/** Where each legend part sits on the rendered card; a part the card doesn't render gets no badge. */
export function measureParts(figure: HTMLElement): PartMarker[] {
  const box = figure.getBoundingClientRect();
  const markers: PartMarker[] = [];
  for (const { number, selector, anchor } of CARD_PARTS) {
    const part = figure.querySelector(selector);
    if (part === null) {
      continue;
    }
    const rect = part.getBoundingClientRect();
    const x = anchor === 'top-left' || anchor === 'left' ? rect.left : rect.right;
    const y = anchor === 'left' || anchor === 'right' ? rect.top + rect.height / 2 : rect.top;
    markers.push({ number, x: x - box.left, y: y - box.top });
  }
  return markers;
}

function sameMarkers(a: PartMarker[], b: PartMarker[]): boolean {
  return (
    a.length === b.length &&
    a.every((m, i) => m.number === b[i].number && m.x === b[i].x && m.y === b[i].y)
  );
}

function keywordRank(keyword: AbilityKeyword): number {
  const index = KEYWORD_ORDER.indexOf(keyword);
  return index === -1 ? KEYWORD_ORDER.length : index;
}

/**
 * The rules screen (Rules.dc.html). Every rule number, keyword definition and the example card come
 * from GET /api/rules, fetched again on each language change.
 */
@Component({
  imports: [RouterLink, Card, LanguageSwitch, Notice],
  selector: 'app-rules',
  styleUrl: './rules.css',
  templateUrl: './rules.html',
  // An unknown faction id gets the neutral set, so --faction-bg is the neutral background.
  host: { 'data-faction': 'neutral' },
})
export class Rules {
  private readonly gameService = inject(GameService);
  private readonly languageService = inject(LanguageService);

  protected readonly texts = this.languageService.texts;
  protected readonly rules = signal<RulesView | null>(null);
  protected readonly failed = signal(false);

  /** The legend numbers, 1-7, in the card's top-to-bottom order. */
  protected readonly legendNumbers = [1, 2, 3, 4, 5, 6, 7] as const;
  /** The numbered badges drawn on the example card, measured from its rendered parts. */
  protected readonly markers = signal<PartMarker[]>([]);
  /** The legend entry / badge pair under the pointer, highlighted together. */
  protected readonly activePart = signal<number | null>(null);
  private readonly figure = viewChild<ElementRef<HTMLElement>>('figure');

  protected readonly keywords = computed<KeywordRule[]>(() =>
    [...(this.rules()?.keywords ?? [])].sort(
      (a, b) => keywordRank(a.keyword) - keywordRank(b.keyword),
    ),
  );

  /** The example card's keyword label, from the same response as the definitions. */
  protected readonly exampleKeyword = computed(() => {
    const rules = this.rules();
    const keyword = rules?.exampleCard?.ability?.keyword;
    return rules?.keywords.find((rule) => rule.keyword === keyword)?.name ?? null;
  });

  protected readonly exampleEffects = computed(
    () => this.rules()?.exampleCard?.effects.map((effect) => effect.text) ?? [],
  );

  constructor() {
    // The first run is the entry request; each later run follows a language change.
    // Cleanup cancels a request still in flight, so a stale response cannot overwrite a newer one.
    effect((onCleanup) => {
      this.languageService.language();
      const request = untracked(() => this.load());
      onCleanup(() => request.unsubscribe());
    });

    // Re-measure after every render that may move the card's parts (new rules, a language change),
    // and when the card's box resizes (fonts and art loading, window size).
    afterRenderEffect((onCleanup) => {
      this.rules();
      const figure = this.figure()?.nativeElement;
      if (figure === undefined) {
        return;
      }
      const measure = () => {
        const next = measureParts(figure);
        if (!sameMarkers(untracked(this.markers), next)) {
          this.markers.set(next);
        }
      };
      measure();
      if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(measure);
        observer.observe(figure);
        onCleanup(() => observer.disconnect());
      }
    });
  }

  private load(): Subscription {
    return this.gameService.rules().subscribe({
      next: (rules) => {
        this.rules.set(rules);
        this.failed.set(false);
      },
      error: (error: unknown) => {
        // A 401 is handled by authInterceptor, which redirects to /sign-in.
        if (!(error instanceof HttpErrorResponse && error.status === 401)) {
          // Drop rules from an earlier load so they aren't shown in the old language next to the error.
          this.rules.set(null);
          this.failed.set(true);
        }
      },
    });
  }
}
