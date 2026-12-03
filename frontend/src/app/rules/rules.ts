import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { GameService } from '../game/game.service';
import { AbilityKeyword, KeywordRule, RulesView } from '../game/match';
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

function keywordRank(keyword: AbilityKeyword): number {
  const index = KEYWORD_ORDER.indexOf(keyword);
  return index === -1 ? KEYWORD_ORDER.length : index;
}

/**
 * The rules screen (Rules.dc.html). Every rule number, keyword definition and the example card come
 * from GET /api/rules, fetched again on each language change.
 */
@Component({
  imports: [RouterLink, Card, Notice],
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
